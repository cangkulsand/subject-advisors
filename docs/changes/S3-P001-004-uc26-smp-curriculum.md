# S3-P001-004 — Import results from the SMP curriculum report

- **Status:** READY_FOR_REVIEW
- **Date:** 2026-12-20
- **Sprint:** 3 follow-up
- **Owner:** P001
- **Related UC:** UC26
- **Branch:** feature/p001-uc26-smp-curriculum
- **Reviewer:** Pending

> Integration note (2026-12-30) — This record describes the original P001 submission. [S4-INT-001](S4-INT-001-uc26-curriculum-merge.md) records the merged behaviour. UC26 requires a matching matric number for both formats. Use manual entry for a curriculum report without one.

## 1. Plan

Support the SMP curriculum report in the existing upload and review flow. The supplied report contains course codes, credit hours, a passing-grade threshold, and selected actual results. It has no labelled matric number or actual academic sessions. Treat the confirmed rows as self-reported, undated records, consistent with manual entry. Require the student to choose the rows and attest they are their results. Keep existing matric checks for the Keputusan Keseluruhan flow and reject any supplied mismatching identity.

- Extend the parser, shared preview and confirmation contracts, API service and existing dialog. Add an optional confirmation flag for the curriculum path. Reuse programme grade rules, assigned courses, credit checks, record conflict checks, and atomic save.
- Accept only recognisable curriculum reports and rows with explicit grades and results. Skip ungraded curriculum rows. Treat contradictory duplicate rows as conflicts because there is no chronological ordering.
- Verify the supplied PDF locally against its extracted tables, run the project checks, and exercise the confirmation step. Keep the original student PDF out of the code and handoff.
- No database migration or environment change. Roll back by reverting the change. Cloudflare access for live acceptance and peer review are outside local verification.

## 2. Implementation

- Added a dedicated curriculum layout path to the UC26 parser. It expects the curriculum summary and results columns and reads the actual grade separately from the passing-grade threshold. Ungraded subjects are excluded. Both Markdown table rows and extracted text are supported.
- Curriculum records carry no academic year or semester. The preview requires the student to select results and confirm ownership. The confirmation endpoint checks this against the signed preview. The existing authenticated account binding, programme and credit validation, conflict checks, and transaction still apply.
- Updated the Records dialog, the shared UC26 import contract and the parser/service/browser tests. There are no schema, secret, or environment changes.

## 3. Review

- Exact supplied PDF checked locally using two independent text extraction engines and Markdown tables built directly from the printed table cells. All three inputs produced the same eight graded results, with subject codes, credits and grades matching the table. All 47 ungraded rows were omitted. The PDF and extracted data stayed local.
- The 20 targeted parser and service tests passed. The full Vitest suite passed 2,350 tests with 67 database-backed tests skipped due to unset test database connections.
- Three UC26 Edge integration checks passed with mocked Clerk and API, including the curriculum confirmation and 375 px readability. TypeScript, lint and the Wrangler build dry run passed.
- Existing dated results are protected. A recognized report with an explicit different matric number is rejected. Incomplete curriculum layouts and subject-level conflicts are covered by tests.
- PASS — SELF-REVIEW. A live Workers AI test of this export and peer approval are pending.

## 4. Changelog

- Fixed UC26 rejection of the SMP curriculum report by accepting its graded rows as student-confirmed, undated records.
- Affected routes are the existing UC26 preview and confirm endpoints. No database or deployment configuration changes.
- Verified against main at 624c955. Production acceptance should repeat the upload on a preview Worker with an approved sample.
