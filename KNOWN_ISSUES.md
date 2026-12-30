# Known Issues

## Browser speech recognition

- Web Speech recognition may return `network` depending on browser/vendor/network.
- Typed-command fallback remains available.
- Real microphone recognition requires manual browser verification.

## Desktop automation

- No Windows desktop companion or actual desktop automation process exists.
- Do not claim Windows control, WhatsApp calls, or application automation works.

## Frontend bundle

- Vite reports a main bundle above 500 KB.
- Build succeeds.
- Optimization is a performance follow-up.

## Production deployment

- Production database, managed secrets, HTTPS origins, and external provider credentials require manual configuration.
- No production deployment was verified.

## Error boundary

- Agent Mode has a scoped error boundary.
- Other routes do not have equivalent route-level boundaries.

## Database startup

- API retries PostgreSQL initialization for a bounded period.
- If PostgreSQL remains unavailable, API startup exits with an error.
- Docker/PostgreSQL must be running for local development.
