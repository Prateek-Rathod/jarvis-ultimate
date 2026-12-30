# Engineering Audit

## Baseline

The baseline repository passed:

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build`
- `git diff --check`

Web tests: 90 passed. API tests: 116 passed, 1 skipped.

The production build succeeds with a non-fatal large-chunk warning for the main frontend bundle.

## P0/P1 issues found and fixed

### Agent session routes registered only after capabilities request

- Severity: P0
- Location: `apps/api/src/modules/agent/routes.ts`
- Root cause: session routes were declared inside the `/capabilities` request callback. They existed only after `/capabilities` had executed.
- Impact: session creation could return 404 if a client called it before capabilities, and route registration depended on request timing.
- Fix: moved session routes to router top-level registration.
- Regression test: `routes.test.ts` now requests `/sessions` before `/capabilities`.

### API startup failed immediately when PostgreSQL was unavailable

- Severity: P1
- Location: `apps/api/src/server-lifecycle.ts`
- Root cause: database initialization was attempted once with no bounded retry.
- Impact: Docker/PostgreSQL startup timing caused API `ECONNREFUSED` startup failure.
- Fix: bounded database initialization retry with 10 attempts and 1-second delay by default.
- Regression test: `server-lifecycle.test.ts` verifies retry then listener startup.

### Concurrent registration could return 500

- Severity: P1
- Location: `apps/api/src/modules/auth/routes.ts`
- Root cause: concurrent email/password registration could hit Prisma `P2002`, but the route forwarded it to the generic 500 handler.
- Impact: valid concurrent registration returned an internal error instead of account conflict.
- Fix: map `P2002` to `409 ACCOUNT_EXISTS`.
- Regression test: auth route test verifies concurrent conflict response.

## Current P1/P2 risks requiring follow-up

### Browser speech-recognition network dependency

- Browser Web Speech recognition is vendor/network dependent.
- A `network` error is handled with a typed-command fallback.
- Real microphone recognition cannot be verified in automated tests.
- Status: browser-dependent, not a server bug.

### Desktop agent not implemented

- The repository has no Windows desktop companion or actual desktop automation process.
- Current Agent Mode task registry is limited to task creation and validated website confirmation.
- Status: intentionally not implemented; do not claim desktop control.

### Large frontend bundle

- Vite reports the main bundle above 500 KB.
- Build succeeds.
- Status: performance follow-up, not correctness failure.

### Error boundary only covers Agent Mode

- Agent Mode now has a scoped error boundary with reload/dashboard fallback.
- Other frontend routes have no equivalent boundary.
- Status: P2 reliability follow-up.

### API startup retry behavior

- Retry is bounded and defaults to 10 attempts.
- Production startup may still fail after retry.
- Status: improve observability/health checks if deployment requires longer startup windows.

## Security observations

- Authentication is session-cookie based with CSRF protection.
- Agent routes use authentication globally.
- Task routes enforce user ownership.
- OAuth state cookie is HTTP-only, short-lived, and SameSite=Lax.
- Google ID token audience/issuer/email verification is implemented.
- API CORS is exact-origin.
- Request origin checks protect mutating requests.
- No secrets are printed by the audit.

## Remaining audit scope

The complete codebase audit is broader than a single pass. Remaining review areas:

- Conversation route streaming cancellation and persistence consistency.
- Agent task cancellation propagation to actual automation processes.
- Frontend oversized components and effect cleanup.
- CSS duplicate/conflicting selectors.
- Database migration compatibility and disposable database verification.
- External AI provider timeout/retry behavior.
- Production deployment configuration and secret rotation.

This audit is accurate for the current baseline and P0/P1 fixes. It does not claim that every possible production scenario was manually tested.

## Production readiness classification

**DEVELOPMENT READY / NOT PRODUCTION READY**

The application builds and tests, and P0/P1 startup/route/auth fixes are verified. Production readiness requires a full security/deployment audit, production database verification, external provider/account verification, and full end-to-end desktop/voice testing.
