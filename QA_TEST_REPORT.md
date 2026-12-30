# QA Test Report

## Current UI redesign

- Reworked the shared shell and Dashboard to follow the supplied reference: compact deep-indigo sidebar, lavender workspace, centered command search, four real-stat cards, open-task rows, Quick Access microphone card, and assistant status footer.
- Updated the shared application shell and redesigned the Dashboard, Tasks, Memory, Settings, Voice, and Agent Mode views while retaining their existing routes and API-backed behavior.
- Replaced the Agent Mode robot visual with a procedural Canvas 2D electric-energy field. Listening visuals react to the existing Web Audio microphone analyser; speaking motion is explicitly identified as state-based because browser speech synthesis does not expose its output stream for amplitude analysis. The animation respects reduced-motion preferences and cleans up its observers and animation frame.
- Centralized light/dark theme tokens and applied the saved preference across routes, including Agent Mode. Theme selection persists locally and through the existing preferences API, follows the operating-system theme when set to System, and a pre-paint bootstrap avoids an initial theme flash.
- Normalized Dashboard and feature-page content widths, aligned the Overview status card with the page content, and removed outdated chat gutters that could shift the conversation layout. The Voice chat now has a fixed-height workspace with a non-shrinking composer while the message history takes the remaining scrollable space. Responsive wrapping/alignment covers the top bar, task controls, memory forms/lists, and Agent Mode controls.
- Task actions use the existing task API for completion, reopening, editing title/description/priority/due date, and deletion. Deletion now asks for confirmation.
- Task search, status filters, and priority filters apply to currently loaded task pages; the page explains this when more pages are available.
- The Memory page supports local search across saved memory text and category without changing the memory API.
- Task statistics use the existing dashboard summary endpoint. “In progress” is shown as unavailable because the task model does not track that state.
- The integrated browser remained signed out, so only the public sign-in page was available for visual checks. Tested its horizontal overflow at viewport widths from 360px to 1440px; none was observed. The session endpoint returned HTTP 401, with intermittent HTTP 429/502 responses also seen. Authenticated routes and their live behavior could not be visually verified or screenshotted without an authenticated session. No mock values or fabricated screenshots were used.
- The dashboard API provides current counts but no week-over-week history, so trend numbers/arrows from the reference were not invented.
- Overview greeting uses the browser's local hour, with nighttime hours from 9 PM through 4:59 AM labeled “Good night.”

## Voice conversation actions and sharing

- Added the conversation menu actions for private email-approved sharing, link copying, deletion, pinning, and archiving; archived conversations can be restored from the archive list.
- Sharing is restricted to owner-approved addresses. The read-only shared route requires the invitee to sign in with the approved Google-verified account, and the API returns no shared content to other accounts.
- API tests cover pin/archive updates, normalized approved-email access, and rejection of unapproved or unverified viewers. The shared UI and authenticated flows were not visually verified because the available browser session is signed out.

## Automated checks

- `npm run typecheck`: passed
- `npm run lint`: passed
- `npm test`: passed
  - Web: 99 tests passed
  - API: 121 tests passed, 1 skipped
- `npm run build`: passed
- `npm run format:check`: passed
- `git diff --check`: passed
- No separate Three.js chunk is emitted after removing the robot components, model asset, and unused Three.js dependencies.

The production web build reports the Vite warning that the main JavaScript chunk exceeds 500 kB after minification (604.69 kB). Dependency removal reported 4 npm audit findings (1 moderate, 2 high, 1 critical); no automatic audit fixes were applied.

## Voice and device verification limitations

- Earlier browser checks observed a text response and browser text-to-speech `speak -> start -> end` events. These checks do not prove that a person heard audio.
- The available browser session was signed out, so authenticated Agent Mode and microphone-permission behavior could not be verified.
- Physical microphone recognition, audible speaker output, wake-word activation, and the five-consecutive-command interaction have not been verified.
- Browser speech recognition remains browser/vendor/network dependent.
- Real WhatsApp calls, Windows desktop automation, external production deployment, and full destructive migration rollback have not been verified.

Automated checks and browser speech events do not prove physical microphone input or audible output.
