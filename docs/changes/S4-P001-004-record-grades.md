# S4-P001-004 — Show grades beside Taken and label the edit action

Sprint 4 | P001 | UC04 / FR-A4 | 2027-01-01 | READY_FOR_REVIEW
Branch feature/p001-s4-record-grades | Peer review pending

## 1. Plan

Students currently open an eye button to see their grade. Display the saved grade between Taken and Exempted in each subject category. Use a labelled pencil to open the existing editor for eligible rows. In RecordsPage.tsx and SubjectRecordsTable.tsx, reuse the same academic outcome as Status so retakes stay consistent and conflicting records never show an arbitrary grade. Use a dash for missing values. Preserve read-only rows, validation, keyboard access and saved remarks. Keep editing inside the dialog. Scope covers the student records UI and tools/p001/test-ui.mjs. No changes to storage, services, grading policy, permissions or dependencies.

Verify the column order, populated and empty grades, successful and failed edits, and mobile scrolling with the mocked student browser suite and readability guard. The first readability check identified a 12px status label in the same table. Apply the existing 14px table token to the status and its notice in subject-records-table.css. Run typecheck, lint, local build and diff checks. Revert this change to restore the original table.

## 2. Implementation

RecordsPage.tsx passes the saved outcome grade to SubjectRecordsTable.tsx. A centred Grade cell shows the value or an accessible dash. The Edit column uses a pencil with a subject-specific label. Updated the P001 UI tests to check grade visibility, editing and read-only behaviour.

## 3. Review

PASS — SELF-REVIEW. Human review pending.

- Reviewed the diff against main and the P001 Sprint 4 branch. The table uses the same saved outcome as Status. Ambiguous rows use a dash and preserve the reconciliation list. The edit action retains its focus return, save flow, disabled states and read-only protections. No API, schema, permission, cache or dependency changes.
- The browser fixture needed a mock response for the import status request. Corrected the duplicate fixture to use a conflicting semester and covered valid retakes separately. Applied the shared table type size to status and notice text after the readability guard flagged the status pill. Aligned the column labels and controls after checking the desktop preview.
- node tools/p001/test-ui.mjs passed 64 checks including the readability guard, saved grades, failure handling, keyboard navigation and mobile layout. npm run test:ui:integration passed 116 checks. Repeated the three UC26 checks after final alignment. Browser checks use mock accounts and APIs.
- 45 tests passed with Vitest for the records feature and shared profile logic. npm run typecheck, npm run lint, npm run build:local and git diff --check passed. Inspected a local screenshot with synthetic grades.

## 4. Changelog

2027-01-01 | S4-P001-004 | P001 | UC04 | Changed, Tests | READY_FOR_REVIEW

Student records now show grades after Taken and open the details dialog with a pencil. The table shows a dash for missing or conflicting grades. Local tests passed as recorded above. No migration or configuration required. Peer review and deployment pending.
