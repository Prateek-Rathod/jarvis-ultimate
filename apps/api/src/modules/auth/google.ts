import { OAuth2Client } from "google-auth-library";
import { env } from "../../config/env.js";

export interface GoogleProfile {
  accountId: string;
  email: string;
  displayName: string;
  picture?: string;
}

export class GoogleOAuthUnavailableError extends Error {
  constructor() {
    super("Google OAuth is not configured.");
    this.name = "GoogleOAuthUnavailableError";
  }
}

export class GoogleOAuthVerificationError extends Error {
  constructor() {
    super("Google OAuth verification failed.");
    this.name = "GoogleOAuthVerificationError";
  }
}

function getOAuthClient(): OAuth2Client | null {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_CALLBACK_URL) {
    return null;
  }
  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_CALLBACK_URL,
  });
}

export function getGoogleAuthorizationUrl(state: string): string | null {
  const client = getOAuthClient();
  if (!client) return null;
  return client.generateAuthUrl({
    access_type: "online",
    scope: ["openid", "email", "profile"],
    state,
    prompt: "select_account",
  });
}

export async function exchangeGoogleAuthorizationCode(code: string): Promise<GoogleProfile> {
  const client = getOAuthClient();
  if (!client) throw new GoogleOAuthUnavailableError();

  try {
    const { tokens } = await client.getToken(code);
    if (!tokens.id_token) throw new GoogleOAuthVerificationError();

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (
      !payload ||
      payload.aud !== env.GOOGLE_CLIENT_ID ||
      (payload.iss !== "accounts.google.com" && payload.iss !== "https://accounts.google.com") ||
      payload.email_verified !== true ||
      !payload.sub ||
      !payload.email
    ) {
      throw new GoogleOAuthVerificationError();
    }

    return {
      accountId: payload.sub,
      email: payload.email.trim().toLowerCase(),
      displayName: payload.name?.trim() || payload.email.split("@")[0],
      ...(payload.picture ? { picture: payload.picture } : {}),
    };
  } catch (error) {
    if (error instanceof GoogleOAuthVerificationError) throw error;
    throw new GoogleOAuthVerificationError();
  }
}
