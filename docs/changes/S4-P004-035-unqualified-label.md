# S4-P004-035 — Unqualified forecast label
2026-12-29 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
Use the owner’s chosen label “Unqualified” for the existing uncertain forecast count. Define it as pending verification in this forecast and keep confirmed unmet prerequisites separate. Update the advice panel, staff rules, student breakdown and comparison copy. Keep counts, thresholds, decisions, API fields and student-facing flows unchanged. No deployment or database work.

Verify the copy, R5 and W2, roster status distinction, comparison data, responsive staff pages and calculation parity. Run unit and browser checks, typecheck, lint, build and independent review. Revert these display changes for rollback. Codex substitutes for unavailable workflow models.

## 2. Implementation
Changed forecast explanations, student breakdown status, R5, W2, rule reference and manual comparison headings to Unqualified. The forecast tooltip, student details, terms and export explain that verification is pending. Students with confirmed unmet prerequisites retain their separate status. No stored fields, filters, thresholds or student pages changed.

Compared the evaluator with 140e0b8 on 1,056 cases across all decision branches. Every result matched. Before the related subject-scope adjustment, all 100 coordinator browser checks and the admin reference check passed.

## 3. Review
PASS — SELF-REVIEW. Independent Codex review found no material issue with the label change. Verified the mobile explanation and the separation of pending verification from unmet prerequisites using fictional records. All 100 coordinator browser checks and the focused admin check passed. The unit suite passed 2,404 tests with 67 skipped. Typecheck, lint and Cloudflare build passed with the existing bundle size warning. Human review remains pending.

## 4. Changelog
2026-12-29 | S4-P004-035 | P004 | UC20, UC23 | Changed, Tests, Docs | READY_FOR_REVIEW

Staff see Unqualified with a verification explanation in the forecast. Existing API fields and eligibility calculations remain unchanged. No migration or deployment.
