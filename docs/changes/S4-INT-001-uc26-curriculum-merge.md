# S4-INT-001 — Review and integrate P001 curriculum imports
2026-12-30 | Integration and P001 | UC26, FR-A6–FR-A10 | READY_FOR_REVIEW

## 1. Plan
Compare a169a94 with 803e3a7 before merging. The December 7 transcript fix handles Keputusan Keseluruhan and historical attempts. A synthetic curriculum table returns UNSUPPORTED_LAYOUT on main and two undated grades on the handoff. The handoff also accepts a conflicting matric number later in a table row. Keep the existing results parser and fix identity handling for both layouts. Preserve the project README and omit the duplicate patch. Integrate the actual source, tests and author record via Git.

Use the v2.9 UC26 matric check for both reports unless the owner explicitly changes the curriculum rule. Reject missing, ambiguous and mismatched identity. Curriculum previews have null academicYear and semesterNo, require explicit selection and confirmation, and keep programme and credit checks. The signed preview determines whether the existing confirm route requires ownCurriculumResults. No changes to transcript payloads, database, deployment, grade policy, PDF storage or roles. The shared TypeScript types and route tests define the contract. Postman workspace search and Context Graph are unavailable in this environment.

Review adjustment — Keep transcript separator layouts and detect inconsistent printed pass/fail outcomes even for matching grades and credits. Carry the printed outcome in the signed snapshot for conflict checks.

Verify both formats, bad identities, duplicate and protected records, student confirmation, mobile readability, typecheck, lint, unit suite and Cloudflare dry run. Use synthetic fixtures without sending student data to external services. Independent Codex review substitutes for the unavailable configured reviewers. Rollback by reverting the merge relative to its first parent.

## 2. Implementation
Prepared a two-parent Git merge. The only Git conflict was the handoff replacing the project README. Kept the project documentation and updated its UC26 row. Omitted the redundant root patch after comparing its file IDs. Kept the supplied author record with an integration note.

Retained the existing transcript parser and added the curriculum reader, undated preview, explicit selection and server-enforced confirmation. Required a matching matric number even if the document contains no identity fields. Check table cells and inline labels for additional or conflicting identity values. Existing authorization, programme validation, atomic inserts, retake logic and storage stay unchanged. Curriculum reports without a matric number require manual entry under UC26. The signed preview retains the normalized printed outcome to block conflicting duplicates during preview and confirmation.

## 3. Review
PASS — SELF-REVIEW. Independent Codex review found two issues. Separate cells for the matric separator broke some transcripts, and repeated grades with opposite Lulus/Gagal outcomes could be saved. Added failing test cases, fixed both issues, and obtained independent confirmation of the fixes. Also covered split labels and inline and multi-column mismatches. Human review remains pending.

Ran npm test -- apps/api/src/modules/records/smp-import (16 passing on main, 30 after integration), npm test (2,418 passed, 67 skipped), npm run typecheck, npm run lint, node tools/integration/test-ui.mjs (107 passed with mocked Clerk and API) and repeated the three UC26 browser checks after the parser corrections. All passed. npm run check:cloudflare passed with the existing bundle size warning. Repeated the dry run with a workspace log path after Wrangler could not write its default log. Used synthetic layouts and mocked conversion. No live student PDF or external API verification.

## 4. Changelog
2026-12-30 | S4-INT-001 | P001 and integration | UC26 | Changed, Fixed, Tests, Docs | READY_FOR_REVIEW

Integrated a169a94 with the existing matric requirement, handled undated curriculum grades, and blocked contradictory records. The shared preview allows null dates and an ownership prompt. Confirm requires ownCurriculumResults for these rows. Existing transcript requests remain compatible. No schema changes or deployment.
