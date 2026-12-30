import type { NextFunction, Request, Response } from "express";
import express from "express";
import cookieParser from "cookie-parser";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const transaction = {
    user: { create: vi.fn() },
    oAuthAccount: { create: vi.fn() },
  };
  return {
    transaction,
    transactionRun: vi.fn(async (callback: (tx: typeof transaction) => unknown) =>
      callback(transaction),
    ),
    userFindUnique: vi.fn(),
    userCreate: vi.fn(),
    oauthFindUnique: vi.fn(),
    oauthCreate: vi.fn(),
    createSession: vi.fn(),
    clearSessionCookie: vi.fn(),
    getGoogleAuthorizationUrl: vi.fn(),
    exchangeGoogleAuthorizationCode: vi.fn(),
  };
});

vi.mock("../../database/client.js", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique, create: mocks.userCreate },
    oAuthAccount: {
      findUnique: mocks.oauthFindUnique,
      create: mocks.oauthCreate,
    },
    $transaction: mocks.transactionRun,
  },
}));
vi.mock("../../config/env.js", () => ({
  env: {
    NODE_ENV: "test",
    WEB_ORIGIN: "http://localhost:5173",
    COOKIE_SECURE: false,
    SESSION_COOKIE_NAME: "jarvis_session",
  },
}));
vi.mock("./session.js", () => ({
  createSession: mocks.createSession,
  clearSessionCookie: mocks.clearSessionCookie,
  hashToken: (token: string) => token,
}));
vi.mock("./google.js", () => ({
  getGoogleAuthorizationUrl: mocks.getGoogleAuthorizationUrl,
  exchangeGoogleAuthorizationCode: mocks.exchangeGoogleAuthorizationCode,
}));

import { authRouter } from "./routes.js";

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use("/auth", authRouter);
app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  void _next;
  response.status(500).json({ error: error instanceof Error ? error.message : "unknown" });
});

const taskUser = {
  id: "3d6ee282-a108-4b6f-a72d-613927674461",
  email: "google@example.test",
  displayName: "Google User",
  timezone: "UTC",
};
const googleProfile = {
  accountId: "google-account-id",
  email: "google@example.test",
  displayName: "Google User",
};

describe("Google OAuth routes", () => {
  let server: ReturnType<typeof app.listen>;
  let origin: string;

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind.");
    origin = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    mocks.userFindUnique.mockReset();
    mocks.userCreate.mockReset();
    mocks.oauthFindUnique.mockReset();
    mocks.oauthCreate.mockReset();
    mocks.createSession.mockReset();
    mocks.clearSessionCookie.mockReset();
    mocks.getGoogleAuthorizationUrl.mockReset();
    mocks.exchangeGoogleAuthorizationCode.mockReset();
    mocks.transactionRun.mockReset();
    mocks.transactionRun.mockImplementation(
      async (callback: (tx: typeof mocks.transaction) => unknown) => callback(mocks.transaction),
    );
    mocks.transaction.user.create.mockReset();
    mocks.transaction.oAuthAccount.create.mockReset();
    mocks.createSession.mockResolvedValue({
      id: "session-id",
      csrfToken: "csrf-token",
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  async function startOAuth() {
    mocks.getGoogleAuthorizationUrl.mockReturnValue(
      "https://accounts.google.com/o/oauth2/auth?state=test",
    );
    const response = await fetch(`${origin}/auth/google`, { redirect: "manual" });
    expect(response.status).toBe(302);
    const setCookie = response.headers.get("set-cookie");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Max-Age=600");
    const cookie = setCookie?.split(";")[0];
    expect(cookie).toContain("jarvis_google_oauth_state=");
    return cookie!;
  }

  it("starts Google OAuth with a secure short-lived state cookie", async () => {
    const cookie = await startOAuth();
    expect(cookie).toContain("jarvis_google_oauth_state=");
    expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith(expect.any(String));
  });

  it("returns account conflict for concurrent email/password registration", async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.userCreate.mockRejectedValue({ code: "P2002" });

    const response = await fetch(`${origin}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "concurrent@example.test",
        password: "password123456",
        displayName: "Concurrent User",
      }),
    });

    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("ACCOUNT_EXISTS");
  });

  it("redirects to a generic frontend error when Google credentials are missing", async () => {
    mocks.getGoogleAuthorizationUrl.mockReturnValue(null);
    const response = await fetch(`${origin}/auth/google`, { redirect: "manual" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:5173/?google_error=unavailable",
    );
  });

  it("preserves existing email/password login", async () => {
    mocks.userFindUnique.mockResolvedValue({
      ...taskUser,
      passwordHash: await bcrypt.hash("password123456", 12),
    });

    const response = await fetch(`${origin}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: taskUser.email, password: "password123456" }),
    });

    expect(response.status).toBe(200);
    expect(mocks.createSession).toHaveBeenCalledWith(taskUser.id, expect.any(Object));
  });

  it("rejects an invalid OAuth state and clears the temporary cookie", async () => {
    const response = await fetch(`${origin}/auth/google/callback?state=wrong&code=code`, {
      headers: { Cookie: "jarvis_google_oauth_state=stored" },
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "http://localhost:5173/?google_error=invalid_state",
    );
    expect(response.headers.get("set-cookie")).toContain("Expires=Thu, 01 Jan 1970");
  });

  it("handles Google cancellation without exchanging a code", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    const response = await fetch(
      `${origin}/auth/google/callback?state=${state}&error=access_denied`,
      {
        headers: { Cookie: cookie },
        redirect: "manual",
      },
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost:5173/?google_error=cancelled");
    expect(mocks.exchangeGoogleAuthorizationCode).not.toHaveBeenCalled();
  });

  it("creates a new Google user, OAuth account, preferences, and session", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockResolvedValue(googleProfile);
    mocks.oauthFindUnique.mockResolvedValue(null);
    mocks.userFindUnique.mockResolvedValue(null);
    mocks.transaction.user.create.mockResolvedValue(taskUser);
    mocks.transaction.oAuthAccount.create.mockResolvedValue({});

    const response = await fetch(`${origin}/auth/google/callback?state=${state}&code=code`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost:5173/");
    expect(mocks.transaction.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: googleProfile.email,
          passwordHash: null,
          preferences: { create: {} },
        }),
      }),
    );
    expect(mocks.transaction.oAuthAccount.create).toHaveBeenCalled();
    expect(mocks.createSession).toHaveBeenCalledWith(taskUser.id, expect.any(Object));
  });

  it("links Google to an existing verified email account", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockResolvedValue(googleProfile);
    mocks.oauthFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: taskUser });
    mocks.userFindUnique.mockResolvedValue(taskUser);
    mocks.oauthCreate.mockResolvedValue({});

    const response = await fetch(`${origin}/auth/google/callback?state=${state}&code=code`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(mocks.oauthCreate).toHaveBeenCalledWith({
      data: {
        provider: "google",
        providerAccountId: googleProfile.accountId,
        userId: taskUser.id,
      },
    });
    expect(mocks.createSession).toHaveBeenCalledWith(taskUser.id, expect.any(Object));
  });

  it("logs in an existing Google account", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockResolvedValue(googleProfile);
    mocks.oauthFindUnique.mockResolvedValue({ user: taskUser });

    const response = await fetch(`${origin}/auth/google/callback?state=${state}&code=code`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
    expect(mocks.createSession).toHaveBeenCalledWith(taskUser.id, expect.any(Object));
  });

  it("handles a duplicate OAuth account conflict safely", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockResolvedValue(googleProfile);
    mocks.oauthFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: taskUser });
    mocks.userFindUnique.mockResolvedValue(taskUser);
    mocks.oauthCreate.mockRejectedValue({ code: "P2002" });

    const response = await fetch(`${origin}/auth/google/callback?state=${state}&code=code`, {
      headers: { Cookie: cookie },
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(mocks.createSession).toHaveBeenCalledWith(taskUser.id, expect.any(Object));
  });

  it("returns a generic frontend error for invalid tokens or session failure", async () => {
    const cookie = await startOAuth();
    const state = cookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockRejectedValue(new Error("invalid token"));

    const invalidTokenResponse = await fetch(
      `${origin}/auth/google/callback?state=${state}&code=bad`,
      {
        headers: { Cookie: cookie },
        redirect: "manual",
      },
    );
    expect(invalidTokenResponse.headers.get("location")).toBe(
      "http://localhost:5173/?google_error=failed",
    );

    const secondCookie = await startOAuth();
    const secondState = secondCookie.split("=")[1];
    mocks.exchangeGoogleAuthorizationCode.mockResolvedValue(googleProfile);
    mocks.oauthFindUnique.mockResolvedValue({ user: taskUser });
    mocks.createSession.mockRejectedValue(new Error("session failure"));
    const sessionResponse = await fetch(
      `${origin}/auth/google/callback?state=${secondState}&code=code`,
      {
        headers: { Cookie: secondCookie },
        redirect: "manual",
      },
    );
    expect(sessionResponse.headers.get("location")).toBe(
      "http://localhost:5173/?google_error=failed",
    );
  });
});
