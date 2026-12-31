# S4-INT-003 — Merge P001 grade choices and repeat selection
2026-12-31 | Integration and P001 | Sprint 4 | UC29 | READY_FOR_REVIEW

## 1. Plan
Merge P001---Sprint-4---Update at 7461de4 into 82d4eb5. Preserve P001’s editable 13-grade scale, separate repeat picker, saved offering filters, budget and coordinator changes. Limit scope to the four calculator files, integration browser checks and change records. Keep unrelated local files out of the release. No API, schema, registration or academic record writes. The example grade scale remains configurable.

Run calculator and integration checks, full unit suite, typecheck, lint, browser readability and Cloudflare build. Independently review the diff, verify the shared development branch, then sync the verified merge to the production repository and check live assets. Roll back to the preceding Worker if necessary. Codex substitutes for unavailable stage models.

Review refinement before release. If filtering leaves only repeat subjects, give the disabled new-subject picker a clear empty state and verify that Retake / Retarget still opens. Keep the budget picker unchanged.

## 2. Implementation
Merged 7461de4 cleanly into main. Preserved P001’s calculations and record filtering. Clarified the new-subject picker when there are only repeats or exemptions and added a 320px regression check. The new wording is confined to CGPA impact.

npm.cmd test -- --maxWorkers=2 passed 2,427 tests with 67 skipped. npm.cmd run test:integration passed 11 checks. node tools/integration/test-ui.mjs --installed passed 120 browser checks with mocked accounts and APIs. After the wording change, all seven P001 calculator browser checks, the unit suite, typecheck, lint and Cloudflare dry run passed. The build retains its bundle size warning. The shared Neon development branch passed db:migrate and db:verify over WebSocket with no pending migrations.

## 3. Review
PASS. Independent Codex review verified the incoming diff and found the misleading disabled picker wording. Re-review confirmed the fix and its test. git diff --cached --check passed. No institutional grading policy or live student account validation was performed.

## 4. Changelog
2026-12-31 | S4-INT-003 | Integration and P001 | UC29 | Merged, Tests, Docs | READY_FOR_REVIEW

Integrated the 13-grade CGPA simulator and explicit Retake / Retarget picker. No schema migration or server change.
