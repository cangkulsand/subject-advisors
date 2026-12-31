# S4-P004-039 — One blue header for Subjects Offered
2026-12-31 | P004 | Sprint 4 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
The initial programme picker uses an older white setup card. Choosing a scope then adds a separate advice card above the fields. Use a single blue header in both states. Put programme, centre and semester first, followed by the decision summary when available and the System advice controls. Keep Rules and the information dialog accessible. Disable Advise me until a usable forecast is ready. Clear previous results on scope change. Preserve animation, saved decisions and the existing demand table.

Limit work to the coordinator forecast, advice presentation, styles and browser tests. No API, database, student or group assignment changes. Test initial, partial, populated and empty states, mobile layout, contrast, dialogs and requests using the coordinator browser suite. Run typecheck, lint and Cloudflare dry run. Revert these presentation changes together if necessary. Codex substitutes for unavailable workflow models.

## 2. Implementation
ForecastsPage now uses OfferingHeader for the initial and selected states. AdvicePanel accepts an unavailable state so Rules and How the advice works remain usable. Removed the standalone rules shortcut, duplicate background and redundant setup instructions. Kept the existing decision progress and improved its contrast. Scope changes discard results. No changes to advice calculations, data or deployment.

npm.cmd test passed 2,425 tests with 67 skipped. npm.cmd run typecheck, npm.cmd run lint and npm.cmd run check:cloudflare passed with the existing bundle size warning. node tools/coordinator/test-ui.mjs passed 102 checks with the readability guard.

## 3. Review
PASS. An independent Codex reviewer checked the diff, assertions and screenshots. Inspected initial and ready desktop headers, mobile selection and expanded results. The browser test verifies the gradient, disabled action, Rules access, scope reset and on-demand request. git diff --check passed. Human review pending.

## 4. Changelog
2026-12-31 | S4-P004-039 | P004 | UC20, UC23 | Changed, Tests | READY_FOR_REVIEW

Subjects Offered opens with one blue header. Coordinators select a programme and learning centre before requesting advice within the same header.
