import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { AuthScreen, GoogleAuthButton } from "./AuthScreen";

describe("Google authentication UI", () => {
  it("renders the Google button and preserves the email/password form", () => {
    const markup = renderToStaticMarkup(createElement(AuthScreen, { onAuthenticated: vi.fn() }));
    expect(markup).toContain("Continue with Google");
    expect(markup).toContain("Email address");
    expect(markup).toContain("Sign in");
  });

  it("shows a loading state and disables repeated Google clicks", () => {
    const markup = renderToStaticMarkup(
      createElement(GoogleAuthButton, { submitting: true, onClick: vi.fn() }),
    );
    expect(markup).toContain("Connecting to Google");
    expect(markup).toContain('disabled=""');
  });
});
