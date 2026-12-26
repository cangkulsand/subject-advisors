# S4-P004-030 — Advice explanations and compact student results
2026-12-26 | Sprint 4 | Coordinator UC20 and student offerings | Local main | Codex substitution for unavailable workflow models

## 1. Plan
Explain coordinator advice in an accessible information dialog. Use the existing ranking, demand and capacity rules as the source of truth. Credit the actual model and provider only for generated content. Preserve existing approvals and role boundaries. Share the model formatter. Fix student hover and loading contrast and reduce the advice panel height without removing warnings, group information or actions. Move the request link to a button in Available subjects, visible during selection and subject to the existing feature switch.

Check keyboard interaction, responsive layouts, light and dark contrast, attribution and fallback, request navigation, previous advice, and selection workflows through both browser suites and their readability checks. Run lint, typecheck, unit tests and integrated build. Roll back by reverting the scoped UI change. No schema, API or deployment work.

## 2. Implementation
Added a coordinator information button and read-only dialog with the three priorities, tie rules and expandable eligibility and class-size explanations. Used the shared near-graduation policy constant. Shared the model credit formatter and display the returned model only when the advice contains AI wording.

Student results now have a single header and a flat summary beside the list, stacked on narrow screens. Kept group labels, delay warnings, apply and Undo. Made the loader white on navy and matched the information hover to the advice action. The request button is a link in Available subjects during selection. The saved and review views omit it.

## 3. Review
Independent Stage 3 review found no blocking issues. Verified eligibility, ranking and class rules against the forecasting engine. Reviewed the desktop and phone screenshots with fictional data, including dark mode and the loading state. The 320px coordinator dialog supports keyboard dismissal, returns focus and fits the viewport.

Passed typecheck, targeted ESLint, git diff --check, 2,378 unit tests (67 skipped), 96 coordinator and 85 student browser checks including readability, and the Cloudflare build. After tightening the final model-credit spacing, reran all six focused student AI advice checks and the build. Vite still reports a large main bundle. No database or production changes.

## 4. Changelog
2026-12-26 — Planned the update.
2026-12-26 — Implemented and verified both advice panels and request navigation locally.
