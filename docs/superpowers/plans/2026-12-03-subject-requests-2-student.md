# Subject Requests, Plan 2: Student Page (FR-C7)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students send, see and withdraw requests for subjects missing from the coordinator's next regular semester, on a new Subject requests page.

**Architecture:** The offering context reader gains a `target: 'coordinator'` option. `/api/subject-requests` (GET, POST, DELETE `/:id`) lives in the offerings module, uses Plan 1's shared rules and tables, and the web adds the Subject requests page with a link from Semester offerings.

**Tech Stack:** TypeScript, Cloudflare Worker, React, Neon Postgres. Vitest (`node node_modules/vitest/vitest.mjs run <paths> --config vitest.auth.config.ts`), Playwright suites with `PLAYWRIGHT_CHANNEL=chrome`.

**Spec:** `docs/superpowers/specs/2026-12-03-subject-requests-design.md`. This is one of two plans: Plan 1 `2026-12-03-subject-requests-1-coordinator.md` (shared rules, migration, coordinator side; FR-H18) and Plan 2 `2026-12-03-subject-requests-2-student.md` (student side; FR-C7). Plan 2 starts after Plan 1 is merged.

## Global Constraints

- **Requirement IDs:** the student part is FR-C7 (P002 Idham) and the coordinator part is FR-H18 (P004). Change record: **S4-P004-005** (this plan); Plan 1 is S4-P004-004 and must be merged first.
- **Target semester:** requests always target `coordinatorTargetSemester(currentSemesterId, semesters)`, never `nextSemesterAfter`. Send and withdraw are allowed only when that semester's `selectionPhase` is `OPEN`.
- **Reason codes, in priority order:** `GRADUATION`, `REPEATING`, `PREREQUISITE`, `TIMETABLE`, `INTEREST`. The labels, verbatim:
  - "Required for graduation this semester", tag "Highest priority"
  - "Failed / repeating subject", tag "High priority"
  - "Prerequisite for next semester's subjects"
  - "Timetable clash with current available sections"
  - "Elective / personal interest"
- **Lengths:** notes up to 500 characters, optional. A decline remark is 1 to 300 characters after trimming.
- **Statuses:**
  - `ACCEPTED` when the decision is APPROVED; this wins over a decline.
  - otherwise `DECLINED` when a reply exists;
  - otherwise `NOT_OFFERED` when the phase is CLOSED;
  - otherwise `WAITING`.

  Display labels: Waiting, Accepted, Declined, Not offered.
- **Please note box, verbatim:** "Submitting a request records your demand but does not guarantee the subject will be offered. Your coordinator decides based on demand and lecturer availability. Their answer appears in My Subject Requests below."
- **Privacy:** students never receive another student's name, reason or notes. They see only `otherRequests` counts.
- **View as Student:** the student POST and DELETE stay blocked by the existing `authorize` write check. Do not pass `changesNothing`.
- **Styling:** the app's existing CSS only, no Tailwind. Phone width must work with no horizontal page scroll.
- **Repository rules:**
  - No Co-Authored-By trailer on commits.
  - Never stage `docs/System Documents/`.
  - Never touch the shared Neon database. Database tests run only with the explicit database test environment, as today.

## Review Focus

1. **Student scope:** a student whose learning centre is null (`NO_LEARNING_CENTRE`). GET must return the window status with no requestable subjects. POST must return 409 `PICKS_NOT_OPEN`, not 500.
2. **Duplicates:** a double-submitted POST creates one row. The second returns 409 `ALREADY_REQUESTED`, from the UNIQUE violation and not only from a pre-check.
3. **Withdrawing:** withdrawing an Accepted or Declined request, or anyone else's, must fail (409 `REQUEST_NOT_WAITING` / 404 `REQUEST_NOT_FOUND`) and leave the row in place.
4. The existing Semester offerings behaviour (student target via `nextSemesterAfter`) is unchanged when `target` is omitted.
5. Excluded subjects (`includeInOfferingForecast` false) are never requestable, and the POST refuses them with 400.

---

### Task 1: Context reader for the coordinator's semester

**Files:**
- Modify: `apps/api/src/modules/offerings/context.ts`
- Modify: `apps/api/src/modules/offerings/contracts.ts`
- Test: `apps/api/src/modules/offerings/context.test.ts`

**Interfaces:**
- **Produces:**
  - `contextFor(clerkUserId, { includePrerequisites?: boolean; target?: 'student' | 'coordinator' })`. The default is `'student'`, and that behaviour is unchanged.
  - With `'coordinator'`, the reader:
    - reads `semester_type` and picks the target with `coordinatorTargetSemester`, mapping rows to `{ semesterId: number, academicYear, semesterNumber, semesterType }`;
    - computes the window for that semester;
    - always loads the full curriculum when the target exists and a learning centre is set, whatever the phase;
    - returns `curriculumSubjects?: Array<OfferingSubject & { includeInOfferingForecast: boolean }>`, every curriculum subject with prerequisites (`s.include_in_offering_forecast` is added to the subjects query);
    - returns `approvedSubjectIds?: string[]` for that target.
- `StudentOfferingContext` gains those two optional fields.

- [ ] **Step 1:** Add failing tests:
  - `coordinator target skips a short semester and uses the next regular one`
  - `coordinator target returns the whole curriculum with includeInOfferingForecast and approved ids, in PLANNING too`
  - `student target unchanged`. The existing tests stay green.
- [ ] **Step 2:** Run `context.test.ts`. **Expected:** the new tests FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `apps/api/src/modules/offerings/`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(offerings): context for the coordinator's semester (S4-P004-005)`

### Task 2: Student API

**Files:**
- Create: `apps/api/src/modules/offerings/subject-requests-repository.ts`. It holds the interface and the SQL implementation over `OfferingSql['query']`.
- Create: `apps/api/src/modules/offerings/subject-requests-routes.ts`
- Test: `apps/api/src/modules/offerings/subject-requests-routes.test.ts` and `subject-requests-repository.test.ts`, the latter a fake query recorder in the style of `repository.test.ts`.
- Modify:
  - `contracts.ts`: `requests?: SubjectRequestsRepository` on `OfferingDependencies`.
  - `routes.ts`: delegate `SUBJECT_REQUESTS_PATH` and its `/:id` path first.
  - `integration.ts`: the path check, and wiring the repository with the same `sql.query`.
  - `apps/api/src/integration/router.ts`: `offeringRoute` also matches `/api/subject-requests` and `/api/subject-requests/<digits>`.

**Interfaces:**
- **Consumes:** Plan 1's `packages/shared/src/offerings/subject-requests.ts` (rules, validation, types) and the `offering_request` / `offering_request_reply` tables from `db/migrations/0019_subject_requests.sql`; Task 1 of this plan (`contextFor(..., { includePrerequisites: true, target: 'coordinator' })`).
- **Produces:**
  - `SUBJECT_REQUESTS_PATH = '/api/subject-requests'`
  - ```
    interface SubjectRequestsRepository {
      forStudent(studentId: string, semesterId: string): Promise<StoredSubjectRequest[]>;
      otherCounts(scope: { programmeId: string; learningCentreId: string; semesterId: string }, studentId: string): Promise<Map<string, number>>;
      create(row: { studentId; programmeId; learningCentreId; semesterId; subjectId; reason; notes }): Promise<{ requestId: string; createdAt: string } | 'DUPLICATE'>;
      remove(studentId: string, requestId: string): Promise<boolean>;
    }
    ```
  - `StoredSubjectRequest` is `{ requestId, subjectId, code, name, semesterId, reason, notes, createdAt, decision: 'PENDING' | 'APPROVED' | 'REMOVED', remark: string | null }`. The decision and remark are joined from `offering_decision` and `offering_request_reply` on the request's stored scope. `create` maps a unique violation (23505) to `'DUPLICATE'`.
- **Behaviour:**
  - `GET` (STUDENT, `requireProfile`) returns `SubjectRequestsPageData`. `requestable` is `[]` unless the window is OPEN.
  - `POST` `{ subjectId, reason, notes? }` returns 201 with `StudentSubjectRequest`. Errors:
    - 409 `PICKS_CLOSED` / `PICKS_NOT_OPEN`, with the existing messages;
    - 400 `SUBJECT_NOT_REQUESTABLE` "This subject can't be requested.";
    - 400 `INVALID_REQUEST` from validation;
    - 409 `ALREADY_REQUESTED` "You have already requested this subject.".
  - `DELETE /api/subject-requests/:id` returns 204. Errors:
    - 404 `REQUEST_NOT_FOUND` when it isn't the student's own, or is for another semester;
    - 409 `REQUEST_NOT_WAITING` when the status isn't WAITING or the window isn't OPEN.
  - Other methods return 405 with `Allow`.
  - Unexpected errors return 503 `SUBJECT_REQUESTS_UNAVAILABLE` "Subject requests could not be loaded or saved. Please retry."

- [ ] **Step 1:** Write failing route tests:
  - GET OPEN lists requestable subjects with counts, and the student's requests with statuses
  - GET NOT_OPEN gives `requestable: []`
  - GET with `NO_LEARNING_CENTRE` returns 200 (Review Focus 1)
  - POST creates
  - POST refuses an approved subject, an excluded one and a taken one with 400
  - a duplicate returns 409 (the repository returns 'DUPLICATE'; Review Focus 2)
  - POST while CLOSED returns 409
  - DELETE: own Waiting returns 204; another student's returns 404; Declined returns 409 (Review Focus 3)
  - a View as Student write returns 403 through `authorize`
  - the response never contains another student's id or name

  Add repository tests that the SQL is parameterized and that `create` maps 23505.
- [ ] **Step 2:** Run. **Expected:** FAIL.
- [ ] **Step 3:** Implement the repository, the routes and the wiring.
- [ ] **Step 4:** Run `apps/api/src/modules/offerings/ apps/api/src/integration/`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(api): student subject requests (FR-C7, S4-P004-005)`

### Task 3: Student page

**Files:**
- Create in `apps/web/src/features/subject-requests/`:
  - `client.ts`: `createSubjectRequestsClient(getToken, apiBase)` with `load(signal)`, `create(input)`, `withdraw(requestId)`. Errors become the app's existing API error type, following `features/offerings/client.ts`.
  - `SubjectRequestsPage.tsx`
  - `subject-requests.css`
  - `testing/ui-harness.tsx`, with scenarios `open`, `closed`, `not-open`, `warning`, `statuses` and `view-as`, plus `window.__subjectRequestBodies`.
- Modify:
  - `apps/web/src/app/StudentRoutes.tsx`: area `'requests'`, title "Subject requests", rendered like Graduation with its own client, with `requireProfile`.
  - `AppRoutes.tsx`: `/student/subject-requests`.
  - `StudentShell.tsx`: a link after Semester offerings, icon `records`.
  - `features/offerings/OfferingsPage.tsx`: the line "Need a subject that isn't listed?" with a link "Request it" to `/student/subject-requests`.
  - `tools/offerings/test-ui.mjs`: a `requests` esbuild entry and its checks.

**Interfaces:**
- **Consumes:** Plan 1's shared types and labels (`subject-requests.ts`), and the Task 2 API shapes.

**Page behaviour, from the design §4 and the owner's mockup:**
- **New Offering Request card:**
  1. A searchable list over `requestable` by code or name, as a combobox with listbox semantics and keyboard support.
     - **Demand line:** "*N* other students have already requested this subject for *semester*." It is hidden at 0, and the singular is "1 other student has".
     - **Prerequisite notice:** the heading "Prerequisite notice" followed by the `prerequisiteNotice` messages.
  2. "For *semester label*" as text.
  3. Five radio cards with their tags.
  4. A notes textarea with a 500 maximum.
- The Please note box shows the verbatim text.
- **Buttons:** Clear and Submit request.
- **Validation messages:** "Please select a subject from the list." and "Please select a reason for your request."
- **Window not OPEN:** the card is replaced by a status message reusing the offerings wording for NOT_SCHEDULED, NOT_OPEN (with the opening time), CLOSED, NO_LEARNING_CENTRE and NO_NEXT_SEMESTER.
- **My Subject Requests card:**
  - a badge "*N* requests" ("1 request");
  - a table with Subject, Target semester, Date requested, Status, Coordinator remark, and the action;
  - Withdraw only on WAITING rows while OPEN;
  - the Accepted remark is "Now on your Semester offerings list.";
  - empty state: "You have not requested any subjects."
- **View as Student:** Submit and Withdraw are disabled with the existing view-as hint.
- **After a send or withdraw:** reload, keep the success message in a polite live region, and reset the form.

- [ ] **Step 1:** Add failing UI checks in `tools/offerings/test-ui.mjs`:
  - open: choose a subject by search, see the demand line, pick a reason, submit; the body is `{subjectId, reason, notes}` and the row appears as Waiting
  - a missing subject or reason shows the two messages and nothing is sent
  - warning: the prerequisite notice shows and submit is still allowed
  - statuses: all four labels and the Declined remark; Withdraw only on Waiting
  - closed: no form; the table is still shown
  - view-as: the buttons are disabled
  - a 390 px phone has no horizontal scroll and passes the readability guard
  - the Offerings page has the "Request it" link
- [ ] **Step 2:** Run `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:offerings`. **Expected:** the new checks FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `test:ui:offerings`, `test:ui:integration`, `npm run typecheck:offerings`, `lint:offerings` and `npm test`. **Expected:** PASS. Only the 2 known `eligibility.test.ts` lint errors remain in `lint:offerings`.
- [ ] **Step 5: Commit:** `feat(web): Subject requests page (FR-C7, S4-P004-005)`

### Task 4: Records (S4-P004-005)

**Files:**
- Create: `docs/changes/S4-P004-005-subject-requests-student.md`. It covers: status; requirement owner P002 (Idham), FR-C7; built by P004 for handover; the design and plan links; what changed; the rulings; and a dependency on S4-P004-004 (migration 0019).
- Modify: `docs/requirements/srs-amendment-2026-12-03-subject-requests.md`, changing the FR-C7 status to "Built in Sprint 4, S4-P004-005".
- Modify: `README.md`, adding a change table row after S4-P004-004.

- [ ] **Step 1:** Write the documents.
- [ ] **Step 2:** Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run check:cloudflare`. **Expected:** PASS.
- [ ] **Step 3: Commit:** `docs: S4-P004-005 subject requests (student) records`
