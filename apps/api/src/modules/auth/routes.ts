import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type CookieOptions, type Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../../database/client.js";
import { authenticate, requireCsrf } from "../../middleware/authentication.js";
import { clearSessionCookie, createSession, hashToken } from "./session.js";
import { env } from "../../config/env.js";
import {
  exchangeGoogleAuthorizationCode,
  getGoogleAuthorizationUrl,
  type GoogleProfile,
} from "./google.js";

export const authRouter = Router();

const credentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(80).optional(),
});

const oauthStateCookieName = "jarvis_google_oauth_state";
const oauthStateCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE || env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/api/v1/auth/google",
  maxAge: 10 * 60 * 1000,
};
const authUserSelect = {
  id: true,
  email: true,
  displayName: true,
  timezone: true,
} as const;

function hashOAuthState(state: string): Buffer {
  return createHash("sha256").update(state).digest();
}

function oauthStateMatches(supplied: string, stored: string): boolean {
  const suppliedHash = hashOAuthState(supplied);
  const storedHash = hashOAuthState(stored);
  return timingSafeEqual(suppliedHash, storedHash);
}

function redirectGoogleError(response: Response, code: string): void {
  response.redirect(`${env.WEB_ORIGIN}/?google_error=${encodeURIComponent(code)}`);
}

function clearOAuthStateCookie(response: Response): void {
  response.clearCookie(oauthStateCookieName, oauthStateCookieOptions);
}

function isUniqueConflict(error: unknown): boolean {
  return error !== null && typeof error === "object" && "code" in error && error.code === "P2002";
}

async function findGoogleAccount(accountId: string) {
  return prisma.oAuthAccount.findUnique({
    where: {
      provider_providerAccountId: {
        provider: "google",
        providerAccountId: accountId,
      },
    },
    include: { user: { select: authUserSelect } },
  });
}

async function linkGoogleAccount(userId: string, accountId: string) {
  try {
    await prisma.oAuthAccount.create({
      data: { provider: "google", providerAccountId: accountId, userId },
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
  }
}

async function findOrCreateGoogleUser(profile: GoogleProfile) {
  const existingAccount = await findGoogleAccount(profile.accountId);
  if (existingAccount) return existingAccount.user;

  const existingUser = await prisma.user.findUnique({
    where: { email: profile.email },
    select: authUserSelect,
  });
  if (existingUser) {
    await linkGoogleAccount(existingUser.id, profile.accountId);
    const linkedAccount = await findGoogleAccount(profile.accountId);
    return linkedAccount?.user ?? existingUser;
  }

  try {
    return await prisma.$transaction(async (transaction) => {
      const user = await transaction.user.create({
        data: {
          email: profile.email,
          passwordHash: null,
          displayName: profile.displayName.slice(0, 80),
          preferences: { create: {} },
        },
        select: authUserSelect,
      });
      await transaction.oAuthAccount.create({
        data: {
          provider: "google",
          providerAccountId: profile.accountId,
          userId: user.id,
        },
      });
      return user;
    });
  } catch (error) {
    if (!isUniqueConflict(error)) throw error;
    const conflictingAccount = await findGoogleAccount(profile.accountId);
    if (conflictingAccount) return conflictingAccount.user;

    const conflictingUser = await prisma.user.findUnique({
      where: { email: profile.email },
      select: authUserSelect,
    });
    if (!conflictingUser) throw error;
    await linkGoogleAccount(conflictingUser.id, profile.accountId);
    const linkedAccount = await findGoogleAccount(profile.accountId);
    return linkedAccount?.user ?? conflictingUser;
  }
}

authRouter.post("/register", async (request, response, next) => {
  try {
    const input = credentialsSchema.parse(request.body);
    const existing = await prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });
    if (existing) {
      response.status(409).json({
        success: false,
        error: { code: "ACCOUNT_EXISTS", message: "An account with that email already exists." },
        requestId: request.requestId,
      });
      return;
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        displayName: input.displayName ?? input.email.split("@")[0],
        preferences: { create: {} },
      },
      select: { id: true, email: true, displayName: true, timezone: true },
    });
    const session = await createSession(user.id, response);

    response.status(201).json({
      success: true,
      data: { user, csrfToken: session.csrfToken, expiresAt: session.expiresAt },
    });
  } catch (error) {
    if (isUniqueConflict(error)) {
      response.status(409).json({
        success: false,
        error: { code: "ACCOUNT_EXISTS", message: "An account with that email already exists." },
        requestId: request.requestId,
      });
      return;
    }
    next(error);
  }
});

authRouter.post("/login", async (request, response, next) => {
  try {
    const input = credentialsSchema.pick({ email: true, password: true }).parse(request.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });
    const passwordMatches = user?.passwordHash
      ? await bcrypt.compare(input.password, user.passwordHash)
      : false;
    if (!user || !passwordMatches) {
      response.status(401).json({
        success: false,
        error: { code: "INVALID_CREDENTIALS", message: "Email or password is incorrect." },
        requestId: request.requestId,
      });

      return;
    }

    const session = await createSession(user.id, response);
    response.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          displayName: user.displayName,
          timezone: user.timezone,
        },
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

authRouter.get("/google", (_request, response) => {
  const state = randomBytes(32).toString("base64url");
  const authorizationUrl = getGoogleAuthorizationUrl(state);
  if (!authorizationUrl) {
    redirectGoogleError(response, "unavailable");
    return;
  }
  response.cookie(oauthStateCookieName, state, oauthStateCookieOptions);
  response.redirect(authorizationUrl);
});

authRouter.get("/google/callback", async (request, response) => {
  const storedState = request.cookies?.[oauthStateCookieName] as string | undefined;
  const suppliedState = typeof request.query.state === "string" ? request.query.state : undefined;
  clearOAuthStateCookie(response);

  if (!storedState || !suppliedState || !oauthStateMatches(suppliedState, storedState)) {
    redirectGoogleError(response, "invalid_state");
    return;
  }

  if (typeof request.query.error === "string") {
    redirectGoogleError(response, request.query.error === "access_denied" ? "cancelled" : "failed");
    return;
  }

  const code = z.string().trim().min(1).max(4_096).safeParse(request.query.code);
  if (!code.success) {
    redirectGoogleError(response, "failed");
    return;
  }

  try {
    const profile = await exchangeGoogleAuthorizationCode(code.data);
    const user = await findOrCreateGoogleUser(profile);
    await createSession(user.id, response);
    response.redirect(`${env.WEB_ORIGIN}/`);
  } catch {
    redirectGoogleError(response, "failed");
  }
});

authRouter.get("/session", authenticate, async (request, response, next) => {
  try {
    const session = await prisma.session.findUnique({
      where: { id: request.auth!.sessionId },
      select: { expiresAt: true },
    });
    if (!session) {
      response.status(401).json({
        success: false,
        error: {
          code: "SESSION_EXPIRED",
          message: "Your session has expired. Please sign in again.",
        },
        requestId: request.requestId,
      });
      return;
    }
    response.json({
      success: true,
      data: {
        user: request.auth!.user,
        csrfToken: request.auth!.csrfToken,
        expiresAt: session.expiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", authenticate, requireCsrf, async (request, response, next) => {
  try {
    const token = request.cookies?.[env.SESSION_COOKIE_NAME] as string | undefined;
    if (token) await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    clearSessionCookie(response);
    response.json({ success: true, data: { signedOut: true } });
  } catch (error) {
    next(error);
  }
});
