import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: {
    GOOGLE_CLIENT_ID: "google-client-id",
    GOOGLE_CLIENT_SECRET: "google-client-secret",
    GOOGLE_CALLBACK_URL: "http://localhost:3001/api/v1/auth/google/callback",
  },
  generateAuthUrl: vi.fn(),
  getToken: vi.fn(),
  verifyIdToken: vi.fn(),
}));

vi.mock("../../config/env.js", () => ({ env: mocks.env }));
vi.mock("google-auth-library", () => ({
  OAuth2Client: class {
    generateAuthUrl = mocks.generateAuthUrl;
    getToken = mocks.getToken;
    verifyIdToken = mocks.verifyIdToken;
  },
}));

import {
  exchangeGoogleAuthorizationCode,
  getGoogleAuthorizationUrl,
  GoogleOAuthVerificationError,
} from "./google.js";

describe("Google OAuth client", () => {
  beforeEach(() => {
    mocks.env.GOOGLE_CLIENT_ID = "google-client-id";
    mocks.env.GOOGLE_CLIENT_SECRET = "google-client-secret";
    mocks.env.GOOGLE_CALLBACK_URL = "http://localhost:3001/api/v1/auth/google/callback";
    mocks.generateAuthUrl.mockReset();
    mocks.getToken.mockReset();
    mocks.verifyIdToken.mockReset();
  });

  it("returns no authorization URL when credentials are missing", () => {
    mocks.env.GOOGLE_CLIENT_ID = "";
    expect(getGoogleAuthorizationUrl("state")).toBeNull();
  });

  it("requests only OpenID, email, and profile scopes", () => {
    mocks.generateAuthUrl.mockReturnValue("https://accounts.google.com/auth");
    expect(getGoogleAuthorizationUrl("state")).toBe("https://accounts.google.com/auth");
    expect(mocks.generateAuthUrl).toHaveBeenCalledWith({
      access_type: "online",
      scope: ["openid", "email", "profile"],
      state: "state",
      prompt: "select_account",
    });
  });

  it("rejects invalid Google ID tokens", async () => {
    mocks.getToken.mockResolvedValue({ tokens: { id_token: "invalid" } });
    mocks.verifyIdToken.mockRejectedValue(new Error("invalid"));
    await expect(exchangeGoogleAuthorizationCode("code")).rejects.toBeInstanceOf(
      GoogleOAuthVerificationError,
    );
  });

  it("rejects unverified email addresses", async () => {
    mocks.getToken.mockResolvedValue({ tokens: { id_token: "id-token" } });
    mocks.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "google-id",
        email: "google@example.test",
        email_verified: false,
        aud: "google-client-id",
        iss: "accounts.google.com",
      }),
    });

    await expect(exchangeGoogleAuthorizationCode("code")).rejects.toBeInstanceOf(
      GoogleOAuthVerificationError,
    );
  });

  it("rejects a token with a different audience", async () => {
    mocks.getToken.mockResolvedValue({ tokens: { id_token: "id-token" } });
    mocks.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "google-id",
        email: "google@example.test",
        email_verified: true,
        aud: "another-client-id",
        iss: "accounts.google.com",
      }),
    });
    await expect(exchangeGoogleAuthorizationCode("code")).rejects.toBeInstanceOf(
      GoogleOAuthVerificationError,
    );
  });

  it("returns a normalized verified Google profile", async () => {
    mocks.getToken.mockResolvedValue({ tokens: { id_token: "id-token" } });
    mocks.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        sub: "google-id",
        email: "Google@Example.Test",
        email_verified: true,
        aud: "google-client-id",
        iss: "accounts.google.com",
        name: " Google User ",
      }),
    });
    await expect(exchangeGoogleAuthorizationCode("code")).resolves.toEqual({
      accountId: "google-id",
      email: "google@example.test",
      displayName: "Google User",
    });
  });
});
