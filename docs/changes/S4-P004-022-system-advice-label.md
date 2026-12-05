# S4-P004-022: "AI advice" renamed to "System advice" (hotfix)

- **Status:** MERGED to `main` and deployed to prod on 2026-12-05.
- **Owner request (2026-12-05):** "hotfix..ai advice..change to system advice..or advice me icon raise hand or something". Asked while the OpenRouter workspace budget was used up and students saw "AI is offline. Showing standard advice."

## What changed (student Semester offerings and coordinator Offering Forecast)

- **Title:** "AI advice" is now "System advice"; the mark is a raised hand instead of the AI sparkle.
- **Button:** "Get advice" (student) and "Get AI advice" (coordinator) are now "Advise me", with the hand icon; a spinner shows while it loads.
- **Toggle:** "Hide/Show AI advice" is now "Hide/Show advice".
- **Offline notices removed:** "AI is offline. Showing standard advice." and "AI advice is unavailable right now; this is the rules-based advice." no longer show. The rules always choose the subjects, so the advice is complete without the AI.
- **Kept:** "Powered by … via OpenRouter" when AI wrote the reasons, the coordinator's small "AI" tag on AI-written lines, and step 5 of "How the advice works".
- **Narrow cards:** at a card width of 300px or less the title is 16px so the header stays on one row.

## Tests

- Offerings: new check for the title, hand mark, "Advise me" and the toggle labels; the offline scenario now asserts no offline notice. 72 pass.
- Coordinator: labels updated; the rules-only result shows no notice and the hand mark. 90 pass.
- Integration 85, `npm test` 2302; lint, typecheck and `check:cloudflare` pass.
