# S4-P004-004: Subject requests, foundation and coordinator side

- **Status:** MERGED to `main` locally on 2026-12-03 (merge 4e83bb1), not pushed or deployed. Migration 0019 must be applied to the shared database before deploy.
- **Requirement owner:** P004, FR-H18, Sprint 4. The student side (FR-C7, P002 Idham) follows in S4-P004-005.
- **Design:** `docs/superpowers/specs/2026-12-03-subject-requests-design.md`.
- **Plan:** `docs/superpowers/plans/2026-12-03-subject-requests-1-coordinator.md`.
- **Requirements:** `docs/requirements/srs-amendment-2026-12-03-subject-requests.md`.

## Owner decisions (2026-12-03)

- **What it is:** students ask their coordinator to offer a curriculum subject that isn't approved for the next semester. Coordinators reply.
- **Which semester:** requests are for the coordinator's target semester, the next regular one. Short semesters are skipped.
- **Removed subjects:** they can still be requested, and their requests stay Waiting.
- **Accepting:** approving the subject with the existing Action menu is the accept. A decline is one message per subject, and every requester sees it.
- **UI:** modern and simple, with short plain labels, no explanation labels and no system-style labels.

## What changed

- **Shared rules:** `packages/shared/src/offerings/subject-requests.ts`.
  - The five reasons, with their labels and priority tags.
  - Statuses: Waiting, Accepted, Declined, Not offered. Approval always wins.
  - The requestable filter: not taken, shown in the semester type, can be offered, not approved, not already asked for.
  - Request validation and the priority order.
  - `shownAsTakenOrExempted` moved to `offerings/display.ts`. The student AI advice uses it unchanged.
- **Database:** migration `0019_subject_requests.sql`, which is additive.
  - `offering_request`: one row per student, semester and subject.
  - `offering_request_reply`: one decline per scope and subject.
  - Both are registered in `db/engineering-extensions.json` and tested in `tools/db/migrations.test.mjs`.
- **API:**
  - The decision set now has `requestCounts`.
  - `GET offering-decisions/:subjectId/requests` lists requests, highest priority first, with names and matric numbers (`no-store`).
  - `PUT` / `DELETE offering-decisions/:subjectId/request-reply` declines, edits or undoes.
  - All three are scope-checked. Writes are locked like decisions (`SEMESTER_READ_ONLY`, `SELECTION_CLOSED`).
- **Forecasts page:**
  - A **Requests** column in the Subjects table and the Removed list. The count opens the dialog; 0 shows "—".
  - A requested subject missing from the forecast still gets a row.
  - **Requests · CODE** dialog: request cards (name, matric, reason, priority tag, notes, date), a student count with **Decline**, and the decline message with **Edit** and **Undo**. It is read-only once decisions are locked.
- **Tests:**
  - 14 shared rule tests, 8 API and repository tests, 1 migration test, 1 client test.
  - 3 coordinator browser checks: the column and dialog with decline and undo, read-only after closing, and phone width.
  - `tools/coordinator/test-ui.mjs` gained a `COORDINATOR_CHECK` filter.

## Migration

`0019_subject_requests.sql` was applied to the Neon **development** branch (`br-shy-cherry-azuzy9v5`) on 2026-12-03 at the owner's request. This is the only database the app uses; there is no separate production database. It ran over `--websocket`; status shows 0000–0019 applied, and verify passed 79 checks with 0 failures.

- The table inventory check (`db/checks/005_multi_role_access.sql`) now expects 43 tables.
- A new structural check, `db/checks/025_subject_requests.sql`, is registered in `tools/db/cli.mjs`, `tools/db/review.mjs` and `tools/admin/test-academic-database.mjs`.

## Rulings

- **Please note text:** shortened to "A request doesn't guarantee the subject will be offered." (owner's simple-UI instruction).
- **Migration test:** written in `tools/db/migrations.test.mjs` instead of a database test. That is how this repository tests migrations without a database.
- **Locked writes:** request-reply writes reuse `SEMESTER_READ_ONLY` / `SELECTION_CLOSED`. The request list looks the subject up in the programme catalogue, because requests usually concern Pending subjects without a stored decision.
- **Dialog copy:** the title is "Requests · CODE", matching "Picked · CODE". The decline field is labelled "Message to students". There's no help tip.

## Final review (opus, 2026-12-03)

**Fixed:**
- **(Important) Declining an approved subject.** The dialog showed "Declined" while students saw "Accepted".
  - Now an approved subject's dialog shows **Approved** with no Decline.
  - The API refuses the decline with 409 `REQUEST_SUBJECT_APPROVED`.
  - Tests: a route test and the browser check, each run failing first and then passing.
- **(Important, re-graded from Minor) Keyboard focus.** After Save, Undo or Cancel, focus now moves to Edit or Decline instead of falling to the page. The browser check asserts this.
- **Stale docs.** `docs/api/forecasting-uc20.openapi.json` now has `requestCounts`, `/requests` and `/request-reply`. `docs/database/data-contracts.md` now has a 0019 note.
- **Test correction.** The request-only row check now uses a subject that truly has no decision. The seed had approved subject 107.

**Deferred minors:**
- **Excluded subject coming back as a row.** A subject turned off for offering after it was requested comes back as a Pending "not in the forecast" row. Approving it fails with `SUBJECT_EXCLUDED`; declining still works. It needs its own pill.
- **Subject removed from the curriculum.** Its requests still count, but its dialog returns 422 `DECISION_SUBJECT_NOT_FOUND`.
- **Live region and Escape.** The declined box uses `role="status"` around its buttons. Escape while typing a decline closes the whole dialog.
- **Deploy order.** The decision read now queries `offering_request`, so migration 0019 must be applied before this API ships, or Forecasts and Offering History fail.
