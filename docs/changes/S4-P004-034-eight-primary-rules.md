# S4-P004-034 — Eight primary offering rules
2026-12-29 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan
The owner approved an eight-rule presentation and four separate warnings. Present the existing engine steps in their original order. R1 covers steps 1–2, R2 covers 3–5, R3 covers 6, R4 covers 7, R5 covers 8, R6 covers 9–11, R7 covers 12–15 and R8 covers 16. Use one mapping in the coordinator modal, the admin reference, Why and Copy data with rules. Preserve old deep links and all decision, size, ordering and warning logic. No API, database or deployment change.

Verify the exact mapping, explanations, threshold examples, comparison exports and unchanged recommendations. Check the staff UI on desktop and mobile, including focus restoration, admin read-only access and old links. Run tests, typecheck, lint, build and independent review. Revert this presentation change alone for rollback. Codex substitutes for unavailable workflow models.

## 2. Implementation
Added a common presentation mapping in packages/shared/src/forecasting/rule-advice/presentation.ts. Each primary rule groups the matching original steps and derives its text from the shared catalogue. The coordinator modal lists eight expandable titles and a separate W1–W4 section. The admin reference contains the full text. Why shows evaluated groups, the deciding rule, class planning, priority and active warnings. All rules highlights the corresponding group. Old step links still resolve. The manual export includes the same eight primary rule numbers when rules are requested.

A side-by-side check compiled the rule engine from f0fd107 and the working copy and compared complete recommendations over 1,056 cases covering all 11 decision branches. Every result matched. Typecheck, lint, build, the focused admin reference check and 2,401 unit tests passed with 67 skipped. All 100 coordinator browser checks passed, including preserved bookmarks, deciding highlights, modal focus, mobile widths, dark mode and manual exports.

## 3. Review
PASS — SELF-REVIEW. Independent Codex review identified that the exported instructions could confuse a normal offer with an exception. Updated the reference and export to use the exact outcome labels, added assertions for R2, R4, R5 and R6 and repeated the 1,056-case comparison, unit suite, typecheck, lint, build, focused admin check and 10 coordinator advice browser checks. All passed. The build retains its existing bundle size warning. Reviewed desktop, mobile, admin and Why previews with fictional data. Human review remains pending.

## 4. Changelog
2026-12-29 | S4-P004-034 | P004 | UC20, UC23 | Changed, Tests, Docs | READY_FOR_REVIEW

The staff UI and manual comparison now present eight primary rules plus four warnings. The sixteen evaluation steps, API IDs, decision logic, permissions and student workflow are unchanged. No migrations or deployment. Verification is recorded above.
