# S4-P004-040 — Subject counts on the coordinator forecast
2026-12-31 | P004 | Sprint 4 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
Clarify the reviewed count on Subjects Offered. Give each numbered group and No class a prominent total, add a distinct Not offered card and label progress Subjects reviewed. Count subjects across the full selected programme, centre and semester. Reuse the table's closed-semester treatment of pending rows. Account for approvals without a valid group separately. Keep the decision workflow, eligibility, API, data, and student UI unchanged.

Change ForecastsPage.tsx, its coordinator CSS and browser tests. Check totals against progress before and after decisions and filtering, closed views, zero counts, group warnings and narrow screens. Run typecheck, lint, unit tests, coordinator browser tests including readability, and Cloudflare dry run. Revert the UI and assertions together if needed. Codex substitutes for unavailable stage models.

## 2. Implementation
Added a shared subject counter to each numbered group, No class and Not offered. Nonempty cards show Core and Elective counts. The full scope remains visible when filters change. The progress label is Subjects reviewed and its accessible value includes approved and not offered counts. The separate missing-group notice now covers closed views too.

npm.cmd test passed 2,425 tests with 67 skipped. npm.cmd run lint, npm.cmd run typecheck, npm.cmd run check:cloudflare and git diff --check passed. The existing build size warning remains. node tools/coordinator/test-ui.mjs passed all 102 browser checks.

## 3. Review
PASS. Independent Codex review checked totals, closed and filtered views, and the desktop and mobile screenshots. Browser coverage verifies removal and restoration, no-class approvals, missing assignments and category counts. Human review pending.

## 4. Changelog
2026-12-31 | S4-P004-040 | P004 | UC20, UC23 | Changed, Tests | READY_FOR_REVIEW

Subjects Offered displays subject totals by group, No class and Not offered, with clearer progress wording. No deployment or data changes.
