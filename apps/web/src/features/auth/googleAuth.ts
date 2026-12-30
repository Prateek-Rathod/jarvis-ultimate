import { buildApiUrl } from "../../lib/api";

export function getGoogleAuthUrl(): string {
  return buildApiUrl("/api/v1/auth/google");
}

export function startGoogleAuth(
  navigate: (url: string) => void = (url) => window.location.assign(url),
) {
  navigate(getGoogleAuthUrl());
}

export function getGoogleAuthErrorMessage(code: string): string {
  switch (code) {
    case "cancelled":
      return "Google sign-in was cancelled. You can try again or use email and password.";
    case "unavailable":
      return "Google sign-in is unavailable. Check the server configuration and try again.";
    case "invalid_state":
      return "Google sign-in could not be verified. Please try again.";
    default:
      return "Google sign-in could not be completed. Please try again.";
  }
}
