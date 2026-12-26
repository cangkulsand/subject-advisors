# S4-P004-031 — Coordinator advice on demand
2026-12-26 | Coordinator subject offerings | Local main | Codex used in place of unavailable workflow models

## 1. Plan
Record the owner's choice in the coordinator plan and UI design. Keep Advise me, the animated robot, loading bar and feedback. Use “Powered by Sharhan’s rule engine” for rule results. Keep the calculation and explanations independent of OpenRouter. Preserve group-aware approvals and student advice. Keep the larger numbered rule model as a separate implementation. Check plan and UI requirements for conflicting instructions and implementation impact. Roll back by reverting this change alone.

For the current screen, disconnect the coordinator writer at application setup using the existing optional dependency. Keep the authenticated POST and its existing rules-only response, student provider and settings unchanged. Keep the loading animation for a minimum of 1.5 seconds on success, with no added wait on reduced motion or errors. Test with a key present, check labels, repeat clicks, accessibility, both role flows and the Cloudflare build.

## 2. Implementation
Disconnected the OpenRouter writer in the production forecasting factory. The existing rule engine supplies ranking, summary and reasons. Kept the on-demand trigger, robot, bar, slow status and abort handling. Fast successful runs keep the animation visible for 1.5 seconds unless the user prefers reduced motion. Updated the credit, information dialog, fixtures, README and both December 9 planning documents. No student provider or advice changes.

## 3. Review
Independent Stage 3 review found no blockers. The legacy API still uses NO_KEY for an omitted writer. This describes the coordinator writer configuration and does not establish whether credentials exist in the Worker. The UI shows the rule credit. A new test verifies the production factory passes no writer even with credentials present.

Passed typecheck, targeted lint, diff checks, 2,379 unit tests (67 skipped), 96 coordinator and 85 student browser checks, and the integrated Cloudflare build with its existing chunk-size warning. Reviewed local robot and credit screenshots. No deployment or database actions.

## 4. Changelog
2026-12-26 — Updated the coordinator screen and future rule plan for on-demand, rules-only advice.
