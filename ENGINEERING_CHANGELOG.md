# Engineering Changelog

## Current changes

### Agent session route registration

- Moved Agent session routes out of the `/capabilities` callback.
- Session endpoints are registered at router startup.
- Added regression test for session request before capabilities.

### Database startup recovery

- Added bounded database initialization retries.
- Default: 10 retries, 1-second delay.
- Added retry test.

### Registration conflict handling

- Concurrent email/password registration now maps Prisma `P2002` to `409 ACCOUNT_EXISTS`.
- Added regression test.

### Agent error fallback

- Added scoped Agent Mode error boundary.
- React render crash now shows reload/dashboard fallback instead of blank page.

### Voice and text recovery

- Added typed-command fallback for speech-recognition network errors.
- Added voice-state transition for `requesting_permission -> speaking`.
- Added stale busy-state recovery for text commands.
- Added speech synthesis unlock and synchronous failure handling.

## Existing baseline

- Typecheck, lint, tests, and build passed before and after P0/P1 fixes.
- Build retains non-fatal large-chunk warning.
