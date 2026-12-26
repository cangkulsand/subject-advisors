# S4-P004-032 — Coordinator subject offering recommendations
2026-12-26 | Local main | READY_FOR_REVIEW | P004 | UC20, UC23 | Codex used for unavailable workflow models

## 1. Plan
Use the December 5 proposal and the December 9 plan with the December 26 owner revision. Implement a deterministic catalogue, decision trace, class split and priority ordering. Cover the proposal's examples and threshold cases. Keep Advise me, the 1.5s robot and reduced motion. Enable inspection of rules for both staff roles. Preserve the group picker, no-class lock, withdrawal checks and audit. Keep comparisons manual using aggregate facts. No automatic saves or external model. Student advice is unchanged.

Contract before code — add GET /api/coordinator/forecast-live/advice with the existing programmeId and learningCentreId query and coordinator scope checks. Return data with programmeId, learningCentreId, targetSemesterId, targetType, calculatedAt, settings, counts and ordered subjects with facts, decision, decidedBy, level, classSizes, shortBy, warnings and trace. W4 uses the current saved status in the browser. No student records in the response. Retain the existing POST response for existing callers. No schema or production changes.

Verify with engine, route and client tests, browser checks for both roles, student regression, typecheck, lint, integrated build, visual inspection and independent review. Roll back the new GET and UI together. The prior local rules-only work stays intact.

## 2. Implementation
Added R1–R16 and W1–W4, including direct mandatory unlocks within each version (use the highest count), short-only across all represented versions and the 50% exception threshold. A subject with no scheduled class is offered at one eligible student, has no class sizes and keeps the existing no-group restriction. These are working assumptions for the full model. The existing coordinator semester resolver still targets Normal semesters. R10 applies only to Short inputs. No changes to the database, target selection or admission permissions.

GET returns aggregate recommendations without model calls. POST retains its prior contract. The UI displays the first ten matching subjects, filters, rule trace, existing decision actions and read-only staff rules. On demand, staff can copy counts, counts with rules or results. The local comparison script reports agreement across matching codes. No external data transfer is built into the tool.

### Manual comparison

Open Subjects Offered and choose Advise me, then Compare results. Copy result into a local file named rules.md. Copy data gives the subject facts in code order without recommendations. Copy data with rules adds the decision, class and priority rules. No student identities or saved decisions are exported. Use fictional data or a dataset approved for sharing when comparing with another service. Save each independent answer in its own Markdown file. Use the same forecast for each run.

Run `node tools/coordinator/compare-advice.mjs rules.md run1.md run2.md run3.md --out report.md` from the repository root. Omit the output option to print the report. Pick a new output filename for each report. The tool matches codes, compares decisions and class sizes, lists missing and extra rows and checks agreement between runs. Shared rows form the denominator. A reviewer resolves differences. Agreement alone cannot establish accuracy.

## 3. Review
PASS — SELF-REVIEW. A separate Codex reviewer checked the actual changes and confirmed both corrections. Human review remains pending. Programme-wide catalogue reads could affect a different centre’s recommendations. The live forecast and advice now use only curricula represented in the centre’s snapshot. W3 also requires at least one blocked student, including for a zero minimum. Tests cover both cases.

- npm test passed 2,399 tests with 67 skipped. npm run typecheck, npm run lint, npm run build:cloudflare and git diff --check passed. Vite reported its existing large-chunk warning.
- npm run test:ui:coordinator passed 98 checks. npm run test:ui:offerings passed 85. npm run test:ui:integration passed 106 on a full rerun after intermittent signed-out navigation timing failures. Fixtures used mocked sign-in and APIs. Inspected the results and rule trace on desktop and the phone layout at 375px.
- The focused admin Advice Rules check passed. The full admin suite stops at a phone overflow check on Users and invitations. This reproduced separately on unchanged commit 8b38732. No edits to that table.
- Checked all 450 local references in docs/api/forecasting-uc20.openapi.json. Reviewed repository callers and tested the endpoint in process. Postman CLI and workspace discovery were unavailable, so external consumers could not be checked. No live credentials or real student data were used.
- Ran the offline comparison with fictional inputs. Identical rows scored 100%. A run with one disagreement across two shared subjects scored 50% and reported a missing and an extra subject separately.

## 4. Changelog
2026-12-26 — S4-P004-032 | P004 | UC20, UC23 | Added, Changed, Fixed, Tests, Docs | READY_FOR_REVIEW

Added the numbered rule catalogue, aggregate GET endpoint, ranked subject list, Why dialog, shared staff reference and manual comparison tool. Kept the on-demand robot, existing decision confirmation and audit flow, legacy POST response shape and rules-only coordinator setup. Fixed cross-centre curriculum handling and zero-demand prerequisite warnings. Student advice is unchanged. No migrations, credentials, deployment or database writes. Verification and the outstanding unrelated admin check are recorded above.
