import { describe, expect, it } from "vitest";
import { getGoogleAuthErrorMessage, getGoogleAuthUrl, startGoogleAuth } from "./googleAuth";

describe("Google authentication navigation", () => {
  it("uses the existing same-origin API URL convention", () => {
    expect(getGoogleAuthUrl()).toBe("/api/v1/auth/google");
  });

  it("starts the OAuth navigation once", () => {
    const destinations: string[] = [];
    startGoogleAuth((url) => destinations.push(url));
    expect(destinations).toEqual(["/api/v1/auth/google"]);
  });

  it("returns useful generic errors for OAuth failures", () => {
    expect(getGoogleAuthErrorMessage("cancelled")).toContain("cancelled");
    expect(getGoogleAuthErrorMessage("unavailable")).toContain("unavailable");
    expect(getGoogleAuthErrorMessage("invalid_state")).toContain("verified");
    expect(getGoogleAuthErrorMessage("failed")).toContain("could not be completed");
  });
});
