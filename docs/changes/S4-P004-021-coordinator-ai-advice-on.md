# S4-P004-021: Coordinator AI advice shown again

- **Status:** MERGED to `main` and deployed to prod on 2026-12-05.
- **Owner request (2026-12-05):** "enable ai advice for coordinator..sync merge deploy".

## What changed

- `COORDINATOR_AI_ADVICE_ENABLED = true` in `apps/web/src/features/coordinator/advice-visibility.ts`, undoing the hide from S4-P004-016. The AI advice panel is back on Offering Forecast while selection is open.
- No API, data or migration change.
- **Note:** on 2026-12-05 the OpenRouter workspace budget ($1,200) was used up, so every AI call returned 403. Until it is raised, both the coordinator and the student panels show the standard (rules) advice.

## Tests

- The coordinator "hidden" check now asserts the panel and "Get AI advice" show without the test switch.
- Results: coordinator 90, admin 88; lint, typecheck and `check:cloudflare` pass.
