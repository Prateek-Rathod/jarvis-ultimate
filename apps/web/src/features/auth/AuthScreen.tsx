import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, ShieldCheck, Sparkles } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api";
import type { User } from "../../types";
import { getGoogleAuthErrorMessage, startGoogleAuth } from "./googleAuth";

interface AuthSession {
  user: User;
  csrfToken: string;
}

function getInitialGoogleAuthError(): string {
  if (typeof window === "undefined") return "";
  const code = new URLSearchParams(window.location.search).get("google_error");
  return code ? getGoogleAuthErrorMessage(code) : "";
}

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (session: AuthSession) => void;
}) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(getInitialGoogleAuthError);
  const [readinessStatus, setReadinessStatus] = useState<
    "checking" | "ready" | "database-unavailable" | "api-unavailable"
  >("checking");
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [readinessAttempt, setReadinessAttempt] = useState(0);

  useEffect(() => {
    const googleError = new URLSearchParams(window.location.search).get("google_error");
    if (!googleError) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("google_error");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest("/health/ready")
      .then(() => {
        if (active) setReadinessStatus("ready");
      })
      .catch((cause) => {
        if (!active) return;
        setReadinessStatus(
          cause instanceof ApiError && cause.status === 503
            ? "database-unavailable"
            : "api-unavailable",
        );
      });
    return () => {
      active = false;
    };
  }, [readinessAttempt]);
  const setupNotice = {
    checking: "Checking API and database readiness…",
    ready: "",
    "database-unavailable":
      "Database is not ready. Start PostgreSQL and verify the server DATABASE_URL.",
    "api-unavailable": "The API is temporarily unavailable. Check that the server is running.",
  }[readinessStatus];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const session = await apiRequest<AuthSession>(`/api/v1/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify({ email, password, ...(mode === "register" ? { displayName } : {}) }),
      });
      onAuthenticated(session);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Unable to connect to the API. Check that the server is running.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function beginGoogleAuth() {
    setError("");
    setGoogleSubmitting(true);
    try {
      startGoogleAuth();
    } catch {
      setError("Google sign-in could not be started. Please try again.");
      setGoogleSubmitting(false);
    }
  }

  return (
    <main className="auth-screen">
      <div className="auth-decoration auth-decoration-one" />
      <div className="auth-decoration auth-decoration-two" />
      <section className="auth-card">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Sparkles size={21} strokeWidth={1.8} />
          </div>
          <span>
            JARVIS<span className="brand-light"> ULTIMATE</span>
          </span>
        </div>
        <div className="auth-intro">
          <span className="eyebrow">
            <span className="status-dot" /> PRIVATE WORKSPACE
          </span>
          <h1>{mode === "login" ? "Your day, in focus." : "Create your workspace."}</h1>
          <p>
            {mode === "login"
              ? "Sign in to pick up where you left off."
              : "A personal space for thoughtful work and clear priorities."}
          </p>
        </div>
        <GoogleAuthButton submitting={googleSubmitting} onClick={beginGoogleAuth} />
        <div className="auth-divider" aria-hidden="true">
          <span>OR</span>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {setupNotice && (
            <div className="setup-notice" role="status">
              <span>{setupNotice}</span>
              <button
                type="button"
                onClick={() => {
                  setReadinessStatus("checking");
                  setReadinessAttempt((attempt) => attempt + 1);
                }}
                disabled={readinessStatus === "checking"}
              >
                Retry
              </button>
            </div>
          )}
          {mode === "register" && (
            <label>
              <span>Your name</span>
              <input
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Alex Morgan"
                required
                maxLength={80}
              />
            </label>
          )}
          <label>
            <span>Email address</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
              maxLength={254}
            />
          </label>
          <label>
            <span>
              Password{" "}
              <span className="field-hint">{mode === "register" ? "12+ characters" : ""}</span>
            </span>
            <div className="password-input">
              <input
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••••••"
                required
                minLength={mode === "register" ? 12 : 1}
                maxLength={128}
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="primary-button auth-submit" type="submit" disabled={submitting}>
            {submitting ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            {!submitting && <ArrowRight size={17} />}
          </button>
        </form>
        <div className="auth-switch">
          <span>
            {mode === "login" ? "New to JARVIS?" : "Already have an account?"}
            <button
              type="button"
              onClick={() => {
                setMode(mode === "login" ? "register" : "login");
                setError("");
              }}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </button>
          </span>
        </div>
        <div className="auth-security">
          <ShieldCheck size={15} />
          <span>Private by design · Secure server-side sessions</span>
        </div>
      </section>
      <p className="auth-footnote">
        AI features require a server-side provider configuration. Your credentials are never sent to
        the browser model.
      </p>
    </main>
  );
}

export function GoogleAuthButton({
  submitting,
  onClick,
}: {
  submitting: boolean;
  onClick: () => void;
}) {
  return (
    <button className="google-auth-button" type="button" disabled={submitting} onClick={onClick}>
      <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M17.64 9.2c0-.64-.06-1.26-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.58 2.68-3.9 2.68-6.62Z"
        />
        <path
          fill="#34A853"
          d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.35 0-4.34-1.58-5.05-3.71H.96v2.33A9 9 0 0 0 9 18Z"
        />
        <path
          fill="#FBBC05"
          d="M3.95 10.71A5.4 5.4 0 0 1 3.67 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l2.99-2.33Z"
        />
        <path
          fill="#EA4335"
          d="M9 3.58c1.32 0 2.5.45 3.44 1.34l2.58-2.58A8.65 8.65 0 0 0 9 0 9 9 0 0 0 .96 4.96l2.99 2.33C4.66 5.16 6.65 3.58 9 3.58Z"
        />
      </svg>
      <span>{submitting ? "Connecting to Google…" : "Continue with Google"}</span>
    </button>
  );
}
