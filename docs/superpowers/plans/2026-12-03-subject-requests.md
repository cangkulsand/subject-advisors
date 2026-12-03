# Subject Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Students ask their coordinator to offer a curriculum subject that is not approved for the coordinator's next regular semester. Coordinators see the requests on Forecasts and can decline them with a remark. Approving the subject accepts the requests.

**Architecture:**
- A shared rules module decides which subjects can be requested, what status each request has, and the request priority order.
- One migration adds the `offering_request` and `offering_request_reply` tables.
- **Student side:** `/api/subject-requests` lives in the offerings module, reusing the offering context reader pointed at the coordinator's target semester.
- **Coordinator side:** `offering-decisions/:subjectId/requests` and `/request-reply` live in the forecasting decision routes. The decision set gains `requestCounts`.
- **Web:** a new student page, **Subject requests**, plus a Requests column and dialog on Forecasts.

**Tech Stack:**
- TypeScript, a Cloudflare Worker, React and Neon Postgres.
- Vitest: `node node_modules/vitest/vitest.mjs run <paths> --config vitest.auth.config.ts`.
- Playwright suites run with `PLAYWRIGHT_CHANNEL=chrome`.

**Spec:** `docs/superpowers/specs/2026-12-03-subject-requests-design.md`

## Global Constraints

- **Requirement IDs:** the student part is FR-C7 (P002 Idham) and the coordinator part is FR-H18 (P004). Change record: **S4-P004-004**.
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
2. **Coordinator scope:** a coordinator from a different scope asking for the requests or reply of another scope must get 403 `SCOPE_NOT_ASSIGNED`, through `requireScope` on every new route.
3. **Duplicates:** a double-submitted POST creates one row. The second returns 409 `ALREADY_REQUESTED`, from the UNIQUE violation and not only from a pre-check.
4. **Withdrawing:** withdrawing an Accepted or Declined request, or anyone else's, must fail (409 `REQUEST_NOT_WAITING` / 404 `REQUEST_NOT_FOUND`) and leave the row in place.
5. **Request-only rows on Forecasts:** a requested subject that is absent from the live forecast must appear as a Forecasts row with its count. An excluded subject must never be requestable.

---

### Task 1: Shared rules

**Files:**
- Create: `packages/shared/src/offerings/subject-requests.ts`
- Test: `packages/shared/src/offerings/subject-requests.test.ts`
- Modify: `packages/shared/src/offerings/display.ts`. Move `shownTaken` from `recommendations/offerings-advice.ts` here as an exported `shownAsTakenOrExempted(subject: OfferingSubject, history: EligibilityHistory): boolean`, and make `offeringsAdviceRules` use it with no behaviour change.

**Interfaces:**
- **Produces:**
  - `SUBJECT_REQUEST_REASONS` (a readonly tuple)
  - `type SubjectRequestReason`
  - `SUBJECT_REQUEST_REASON_LABELS: Record<SubjectRequestReason, { label: string; tag: 'Highest priority' | 'High priority' | null }>`
  - `SUBJECT_REQUEST_NOTES_MAX = 500`, `SUBJECT_REQUEST_REMARK_MAX = 300`
  - `type SubjectRequestStatus = 'WAITING' | 'ACCEPTED' | 'DECLINED' | 'NOT_OFFERED'`
  - `SUBJECT_REQUEST_STATUS_LABELS`
  - `SUBJECT_REQUEST_NOTICE` (the Please note text)
  - `interface RequestableSubject { subjectId: string; curriculumSubjectId: string; code: string; name: string; creditHours: number; prerequisiteNotice: string[]; otherRequests: number }`
  - `interface StudentSubjectRequest { requestId: string; subjectId: string; code: string; name: string; semesterId: string; reason: SubjectRequestReason; notes: string | null; createdAt: string; status: SubjectRequestStatus; remark: string | null }`
  - `interface SubjectRequestsPageData { window: OfferingWindow; semester: OfferingSemester | null; requestable: RequestableSubject[]; requests: StudentSubjectRequest[] }`
  - `interface CreateSubjectRequestInput { subjectId: string; reason: SubjectRequestReason; notes: string | null }`
  - `validateCreateSubjectRequest(body: unknown): { ok: true; value: CreateSubjectRequestInput } | { ok: false; error: string }`
  - `requestableSubjects(input: { curriculum: Array<OfferingSubject & { includeInOfferingForecast: boolean }>; catalogue: readonly OfferingSubject[]; history: EligibilityHistory; approvedSubjectIds: ReadonlySet<string>; requestedSubjectIds: ReadonlySet<string>; semesterNo: 1 | 2 | 3; otherCounts: ReadonlyMap<string, number> }): RequestableSubject[]`
  - `subjectRequestStatus(input: { decision: 'PENDING' | 'APPROVED' | 'REMOVED'; declined: boolean; phase: SelectionPhase }): SubjectRequestStatus`
  - `compareRequestPriority(a: { reason: SubjectRequestReason; createdAt: string }, b: same): number`

- [ ] **Step 1: Write the failing tests.**
  - `requestable excludes taken, approved, already-requested, excluded-from-offering and wrong-semester-type subjects; keeps Removed (not approved) ones`
  - `prerequisite notice lists the eligibility messages when the subject is not Eligible, and is [] when Eligible`. Uses `evaluateOfferingEligibility` with `pickedCurriculumSubjectIds: []`.
  - `otherRequests comes from otherCounts, 0 when absent`
  - `results sorted by code`
  - `status: APPROVED wins over a decline; decline gives DECLINED; CLOSED without decline gives NOT_OFFERED; otherwise WAITING (PENDING and REMOVED alike)`
  - `validate: unknown keys, a missing subjectId, a non-digit subjectId, an unknown reason and notes over 500 are refused; blank notes become null; notes are trimmed`
  - `priority: GRADUATION before REPEATING before the rest; ties oldest first`
  - `labels and notice text verbatim`. Assert the strings from Global Constraints.
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run packages/shared/src/offerings/subject-requests.test.ts --config vitest.auth.config.ts`. **Expected:** FAIL, the module is missing.
- [ ] **Step 3: Implement** the module. Do the `shownAsTakenOrExempted` move in `display.ts` and `offerings-advice.ts`.
- [ ] **Step 4: Run** the new test, then `packages/shared/src/recommendations/offerings-advice.test.ts`. **Expected:** PASS. The advice tests are unchanged.
- [ ] **Step 5: Commit:** `feat(shared): subject request rules (S4-P004-004)`

### Task 2: Migration

**Files:**
- Create: `db/migrations/0019_subject_requests.sql`
- Modify: `db/migrations/manifest.json`, adding version "0019" with a one-line description.
- Test: `apps/api/src/modules/offerings/subject-requests.database.test.ts`. Skipped without the database test environment; copy the guard from `apps/api/src/modules/offerings/database.test.ts`.

**Interfaces:**
- **Produces** the table `public.offering_request`:
  - `request_id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY`
  - `student_id` → `student_profile`
  - `programme_id` → `programme`
  - `learning_centre_id` → `learning_centre`
  - `semester_id` → `academic_semester`
  - `subject_id` → `subject`
  - all references are `ON DELETE RESTRICT`
  - `reason varchar(20) NOT NULL CHECK (reason IN (...five codes))`
  - `notes varchar(500) NULL CHECK (notes IS NULL OR length(btrim(notes)) > 0)`
  - `created_at timestamptz NOT NULL DEFAULT now()`
  - `UNIQUE (student_id, semester_id, subject_id)` named `offering_request_student_subject_unique`
  - index `offering_request_scope_idx (programme_id, learning_centre_id, semester_id, subject_id)`
- **Produces** the table `public.offering_request_reply`:
  - `reply_id`
  - the same four scope and subject foreign keys, `UNIQUE` together
  - `remark varchar(300) NOT NULL CHECK (length(btrim(remark)) > 0)`
  - `replied_by varchar(255) NOT NULL CHECK (length(btrim(replied_by)) > 0)`
  - `replied_at timestamptz NOT NULL DEFAULT now()`
- **Grants:** `REVOKE ALL ON public.offering_request, public.offering_request_reply FROM PUBLIC;`, as 0009 does.

- [ ] **Step 1:** Write the database test: a duplicate student, semester and subject is rejected; an unknown reason is rejected; a blank remark is rejected. It is skipped without the environment.
- [ ] **Step 2:** Run it. **Expected:** skipped locally. Note in the ledger that the constraints were checked only by review and the manifest test (`npm test` includes the manifest or migration-order check).
- [ ] **Step 3:** Write the SQL and the manifest entry.
- [ ] **Step 4:** Run `npm test`. **Expected:** PASS, including any migration manifest tests.
- [ ] **Step 5: Commit:** `feat(db): offering_request tables (S4-P004-004)`

### Task 3: Context reader for the coordinator's semester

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
- [ ] **Step 5: Commit:** `feat(offerings): context for the coordinator's semester (S4-P004-004)`

### Task 4: Student API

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
- **Consumes:** Task 1 (rules and validation) and Task 3 (`contextFor(..., { includePrerequisites: true, target: 'coordinator' })`).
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
  - a duplicate returns 409 (the repository returns 'DUPLICATE'; Review Focus 3)
  - POST while CLOSED returns 409
  - DELETE: own Waiting returns 204; another student's returns 404; Declined returns 409 (Review Focus 4)
  - a View as Student write returns 403 through `authorize`
  - the response never contains another student's id or name

  Add repository tests that the SQL is parameterized and that `create` maps 23505.
- [ ] **Step 2:** Run. **Expected:** FAIL.
- [ ] **Step 3:** Implement the repository, the routes and the wiring.
- [ ] **Step 4:** Run `apps/api/src/modules/offerings/ apps/api/src/integration/`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(api): student subject requests (FR-C7, S4-P004-004)`

### Task 5: Coordinator API

**Files:**
- Modify:
  - `packages/shared/src/forecasting/offering-decisions.ts`: the types below.
  - `apps/api/src/modules/forecasting/decisions-contracts.ts` and `decisions-repository.ts`: new repository methods.
  - `decisions-routes.ts`: the regex, the routes, and `requestCounts` in `read`.
  - `decisions-testing.ts`: the fake gains the new methods.
- Test: `decisions-routes.test.ts` and `decisions-repository.test.ts`.

**Interfaces:**
- **Produces (shared):**
  - `OfferingDecisionSet.requestCounts: Array<{ subjectId: Int32Id; subjectCode: string; subjectName: string; creditHours: number; classType: ClassType; requestCount: number }>`
  - `interface SubjectRequestList { scope: ForecastScope; subjectId: Int32Id; subjectCode: string; subjectName: string; requests: Array<{ requestId: number; studentId: number; studentName: string; matricNo: string | null; reason: SubjectRequestReason; notes: string | null; createdAt: string }>; reply: { remark: string; repliedBy: string; repliedAt: string } | null }`, with requests sorted by `compareRequestPriority`
  - `interface RequestReplyInput { scope: ForecastScope; remark: string }`
- **Produces (repository):** `requestCounts(scope)`, `requests(scope, subjectId)`, `reply(scope, subjectId)`, `setReply(scope, subjectId, remark, actor)` (an upsert on the unique scope and subject), and `deleteReply(scope, subjectId)`.
- **Routes:**
  - `DECISION_ROUTE` also matches `offering-decisions/<id>/requests` (GET, query scope) and `offering-decisions/<id>/request-reply` (PUT with a `RequestReplyInput` body; DELETE with the query scope).
  - Every route calls `requireScope` (Review Focus 2).
  - The writes call `resolveSemesterWindow`: `SEMESTER_READ_ONLY` when not next, `SELECTION_CLOSED` when closed. These reuse the existing codes in place of the spec's `DECISIONS_LOCKED` (ruling: same meaning, existing UI copy).
  - The subject must be in the programme catalogue (`DECISION_SUBJECT_NOT_FOUND`).
  - A remark that is not 1 to 300 characters after trimming returns 400.
  - GET requests is `no-store` personal data, like pickers. Names and matric numbers come from `student_profile`.

- [ ] **Step 1:** Write failing tests:
  - the read includes `requestCounts`
  - the requests list is sorted by priority
  - wrong scope returns 403
  - PUT reply upserts; DELETE removes
  - PUT while closed returns 409 `SELECTION_CLOSED`
  - a blank or 301-character remark returns 400
  - an unknown subject returns 422
  - the repository SQL counts only the given scope
- [ ] **Step 2:** Run. **Expected:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `apps/api/src/modules/forecasting/`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(api): coordinator subject requests and decline (FR-H18, S4-P004-004)`

### Task 6: Student page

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
- **Consumes:** the Task 1 types and labels, and the Task 4 API shapes.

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
- [ ] **Step 5: Commit:** `feat(web): Subject requests page (FR-C7, S4-P004-004)`

### Task 7: Coordinator Requests column and dialog

**Files:**
- Create: `apps/web/src/features/coordinator/SubjectRequestsDialog.tsx`
- Modify:
  - `apps/web/src/features/coordinator/client.ts`: `getRequests(scope, subjectId, signal)`, `setRequestReply(scope, subjectId, remark)`, `deleteRequestReply(scope, subjectId)`, plus `requestCounts` parsing in `decisionSet`.
  - `ForecastsPage.tsx`:
    - `buildRows(forecast, decisions, requestCounts)` adds request-only subjects not already listed as `inForecast: false`, with PENDING status (Review Focus 5);
    - a **Requests** column in the Subjects table and in Removed subjects;
    - the count is a button that opens the dialog; 0 shows "—".
  - `coordinator-help.tsx`: `HELP.requests` = "Students who asked for this subject to be offered."
  - `tools/coordinator/fixtures.mjs` and `test-ui.mjs`: mock routes and checks.

**Interfaces:**
- **Consumes:** the Task 5 shapes.

**Dialog:**
- **Title:** "Requests for *CODE*".
- **Rows:** student name and matric, the reason label with its tag, notes, and the date.
- **Reply area, while `editable`:**
  - no reply: a **Decline requests** button opens a remark textarea (maximum 300) with Save and Cancel;
  - a reply exists: show "Declined: *remark*" with **Edit remark** and **Undo decline**.
- **Not editable:** a read-only reply line.
- **Data:** a memory-only cache like `PickerListCache`, cleared on Refresh. After a write, invalidate that subject's cache entry.

- [ ] **Step 1:** Write failing checks in `tools/coordinator/test-ui.mjs`:
  - the Requests column shows counts and "—"
  - a request-only subject appears as a row
  - the dialog lists rows in priority order
  - Decline sends PUT `{scope, remark}` and shows the remark; Undo sends DELETE
  - locked: no Decline button
  - phone width and the readability guard pass
- [ ] **Step 2:** Run `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:coordinator`. **Expected:** the new checks FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `test:ui:coordinator`, `npm test`, `npm run typecheck` and `npm run lint`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(web): coordinator subject requests on Forecasts (FR-H18, S4-P004-004)`

### Task 8: Records

**Files:**
- Create: `docs/changes/S4-P004-004-subject-requests.md`, with the status, owners, design and plan links, what changed, the migration note ("0019 must be applied to the shared database by the owner before deploy"), and the rulings.
- Create: `docs/requirements/srs-amendment-2026-12-03-subject-requests.md`, with FR-C7 and FR-H18, traceability rows and an Appendix B entry, in the format of `srs-amendment-2026-11-30-student-offerings-ai-advice.md`.
- Modify: `README.md`, adding a change table row after S4-P004-003.

- [ ] **Step 1:** Write the three documents.
- [ ] **Step 2:** Run `npm test`, `npm run typecheck`, `npm run lint` and `npm run check:cloudflare`. **Expected:** PASS.
- [ ] **Step 3: Commit:** `docs: S4-P004-004 subject requests records`
