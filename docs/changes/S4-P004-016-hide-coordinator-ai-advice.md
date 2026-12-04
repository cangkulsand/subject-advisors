# S4-P004-016: Hide coordinator AI advice until Sprint 4

- **Status:** On branch `feat/coordinator-student-picks`, not merged yet.
- **Owner request (2026-12-04):** "hide the ai suggestion for coordinator..i want to present it in sprint 4..so for sprint 3 my work is this screen" (Student Picks, S4-P004-015).

## What changed
- The AI advice panel on Offering Forecast is switched off by `COORDINATOR_AI_ADVICE_ENABLED = false` in `apps/web/src/features/coordinator/advice-visibility.ts`. With the panel hidden, the page makes no advice request.
- The panel code, `POST /api/coordinator/forecast-live/advice` and the AI writer stay in place. Setting the constant to `true` brings the panel back for Sprint 4.
- The student offerings AI advice is unchanged.

## Tests
- A new coordinator check, with the switch off: no AI advice region, no "Get AI advice" button, no advice request.
- The existing AI advice checks turn the panel on per page with `window.__SA_COORDINATOR_AI_ADVICE__ = true`, the same way the hidden CSV import is tested.
