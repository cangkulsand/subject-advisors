# S4-P004-005: Subject requests, student side

- **Status:** on branch `feature/subject-requests-student`, not merged yet.
- **Requirement owner:** P002 (Idham), FR-C7, Sprint 4. **Built by:** P004, for handover to Idham.
- **Depends on:** S4-P004-004 (shared rules, migration 0019, coordinator side). It is merged to `main` locally. **Migration 0019 must be applied to the shared database before either is deployed.**
- **Design:** `docs/superpowers/specs/2026-12-03-subject-requests-design.md`.
- **Plan:** `docs/superpowers/plans/2026-12-03-subject-requests-2-student.md`.
- **Requirements:** `docs/requirements/srs-amendment-2026-12-03-subject-requests.md`.

## What it does

A new **Subject requests** page (`/student/subject-requests`) appears in the student menu after Semester offerings, and Semester offerings links to it with "Request a subject".

- **Which semester:** requests are for the coordinator's semester, the next regular one, shown under the title (for example "2027/2028 · Semester 1").
- **New request card:**
  - A searchable subject list by code or name, with keyboard support. It offers only subjects in the student's curriculum that aren't taken, are shown in that semester type, can be offered, aren't approved and haven't been asked for yet.
  - "N other students asked for this." when others did. Students see the count only, never names.
  - "Prerequisite not met" with the reasons. This is a warning; sending is still allowed.
  - Five reason cards: "Required for graduation" is tagged Highest priority and "Failed / repeating" High priority.
  - Optional notes, up to 500 characters.
  - The line "A request doesn't guarantee the subject will be offered."
- **My requests:**
  - One card per request with a status chip: Waiting, Accepted, Declined or Not offered.
  - An accepted request reads "Now on your Semester offerings list."; a declined one shows the coordinator's message.
  - **Withdraw** is offered only on a Waiting request while requests are open.
- **Outside the window:** the form is replaced by one sentence, for example "Requests are closed for this semester." or "Requests open on 1 Dec 2026."
- **View as Student:** Send and Withdraw are disabled. The API also refuses them, as for every student write.

## What changed

- **API:** `apps/api/src/modules/offerings/`.
  - `subject-requests-routes.ts`:
    - `GET /api/subject-requests` returns the window, semester, requestable subjects and the student's requests.
    - `POST` sends a request. Errors: 409 `PICKS_CLOSED` / `PICKS_NOT_OPEN` / `ALREADY_REQUESTED`; 400 `SUBJECT_NOT_REQUESTABLE` / `INVALID_REQUEST`.
    - `DELETE /api/subject-requests/{id}` withdraws. Errors: 404 `REQUEST_NOT_FOUND`; 409 `REQUEST_NOT_WAITING`.
    - Other failures return 503 `SUBJECT_REQUESTS_UNAVAILABLE`.
  - `subject-requests-repository.ts`: parameterized SQL. Duplicates are caught by the UNIQUE constraint (`ON CONFLICT ... DO NOTHING`).
  - `context.ts`: a `target: 'coordinator'` option reads the coordinator's semester and the whole curriculum, with the offering flag and the approved subjects. The default student target is unchanged.
  - The routes are wired in `routes.ts`, `integration.ts` and `apps/api/src/integration/router.ts`.
- **Web:** `apps/web/src/features/subject-requests/` (the page, client and CSS), the student routes, the menu, and the link on Semester offerings.
- **Docs:** `docs/integration-copy-paste.md` (routes), `docs/cachingguide.md` (rule 12: never cached).
- **Tests:**
  - 11 route tests, 4 repository tests, 4 context tests, 1 router test, 2 client tests.
  - 9 browser checks in `tools/offerings/test-ui.mjs`: sending, validation, the prerequisite warning and keyboard use, statuses and withdrawing, closed, not open yet, View as Student, phone width, and the offerings link.

## Rulings

- **Copy** (owner, 2026-12-03: modern UI, short plain labels):
  - The field labels are "New request", "Subject", "Reason" and "Notes".
  - The errors are "Choose a subject." and "Choose a reason."
  - Requests are shown as cards with chips instead of a table.
  - The offerings link reads "Request a subject".
- **Withdraw response:** `DELETE` returns 200 `{ data: { requestId } }` instead of 204. This keeps the same no-store headers as every offerings response.
- **View as Student test:** there's no separate route test. The route uses the standard `authorize` write check, which is already tested for POST and DELETE.
- **Offering flag:** `include_in_offering_forecast` is read only for the coordinator target. The student offerings query and its database acceptance fixture are unchanged.
