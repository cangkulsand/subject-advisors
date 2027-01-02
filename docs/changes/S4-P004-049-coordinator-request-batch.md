# S4-P004-049 — Coordinator request dashboard and forecast CPU
2027-01-02 | P004 | READY_FOR_REVIEW

## 1. Plan

Start from 62ce3d3. The owner agreed to batch the coordinator Subject Requests dashboard and investigate live forecast CPU usage. Seven previous-version Worker resource errors have no confirmed route. Do not attribute them to a screen or load-test the live service. Use Codex for planning and implementation and a separate Codex reviewer because the named models are unavailable.

### API contract

Add GET /api/coordinator/offering-decisions/requests with exactly the existing programmeId, learningCentreId and targetSemesterId parameters. Require authenticated coordinator access to that programme and centre and a Normal semester. Use the existing error envelope for invalid parameters, missing semesters, denied scopes and unsupported methods. Return the no-store data envelope with scope, semester, phase, editable, asOf and subjects. Each subject carries subjectId, subjectCode, subjectName, creditHours, decision (PENDING, APPROVED or REMOVED), a priority-ordered array of existing request rows and the existing nullable reply. Empty scopes return an empty array. Never accept arbitrary student IDs. Match scoped requests to the current programme and centre, scheduled classes and Normal subject rules in SQL. Keep the single-subject reads, replies, student eligibility, group rules, schema and access checks unchanged.

Use one set-based database query for subject requests with decisions and replies. No per-subject catalogue reads. Keep eligibility for the selected subject independent and preserve cancellation, refresh, filtering, paging and the review dialog. Check malformed or stale responses and priority ordering. No persistent cache of student data.

### Review adjustment

Disposable data showed that a stale request after a transfer was still counted and exposed in the older coordinator dialog. Apply the same current student scope, Normal rules and class visibility to requestCounts and the existing per-subject GET before loading details. Retain both endpoints and wire formats. No changes to student request writes, historical records or coordinator reply rules. Compare dashboard, counts and individual results on the same fixture.

Local profiling identified repeated eligibility checks in Smart Groups. Only corequisites depend on the other selected subjects. Reuse the fixed eligibility result when a subject has none. Test both cases and compare the original scoring on synthetic data. Initial timing still showed repeated planning work. Reuse one prepared subject order and calendar within each recommendation call, run the same scheduler for every candidate, and omit the unused plan explanations during ranking. Keep the search budget, scores and tie breakers identical. No cache across students or requests.

### Verification and rollback

Run focused tests for permissions, isolation, returned fields, SQL query count and response validation. Test the query on disposable PostgreSQL with synthetic data. Count dashboard browser calls with nonempty lists. Measure live forecast stages locally with fictional inputs and compare like-for-like results before keeping any low-risk changes. Run type checking, lint, unit tests, coordinator browser checks and the Cloudflare dry run. Review changes separately. No production changes. Roll back the client and API together if necessary.

## 2. Implementation

Completed in the development checkout. The coordinator client and SubjectRequestsPage now fetch the dashboard in one read. The decisions routes, repository, shared types and test fixtures implement the scope checks and return requests, decisions and replies together. The request dialog reuses those results. The subject detail still fetches eligibility when the active subject changes.

For a populated screen, the coordinator API receives three initial calls for context, the dashboard and the active subject's forecast. Previously the page also fetched each subject separately. For 36 requested subjects that would have been 39 calls. This count excludes authentication and static assets.

The shared planner prepares the course order and term limits once per recommendation. Candidate schedules remain independent. The offerings advice engine rechecks eligibility per combination only for subjects with corequisites. Scoring, tie breakers and the search budget are unchanged.

The shared dashboard type is additive. No database migration or new environment variable is required. Deploy the API and web client together. The profiler and disposable database harness use fictional data. No changes to shared student records or production.

## 3. Review

- Independent Codex review found stale requests visible to the former coordinator after a transfer. The repository now checks current enrolment and subject visibility on all three reads. The follow-up review passed. Human peer approval is pending.
- The coordinator browser test now waits for the refreshed Group 1 summary because the approval message may appear first. The test still verifies the expected group status.
- Type checking, lint, the Cloudflare dry run and git diff --check passed. The build reported its existing bundle size warning. Unit tests passed with 2,463 successes and 70 skips.
- Browser checks passed for 113 coordinator, 116 integration and 86 student offerings cases using test identities and API fixtures. The dashboard checks also passed after adding an exact three-call assertion and validating nullable requester fields. Unit coverage verifies one dashboard read with 0, 1, 10 and 36 requested subjects.
- Run postman collection lint postman/collections/coordinator-requests to validate the saved collection. Postman CLI 1.104.0 found no lint errors. The CLI was signed out, so organization-wide consumer discovery was unavailable.
- Run node tools/admin/test-academic-database.mjs --postman --offerings for the local database checks and the collection. The harness used the real HTTP handler with a test coordinator identity and disposable PostgreSQL on loopback. Four requests and nine assertions passed, including denied access, a Short semester and rejection of a student override. The SQL check confirmed one requester query and consistent scoped results across dashboard, counts and the subject dialog. All 21 admin and 12 offerings database tests passed. The existing pg concurrent query deprecation warning remains.
- Run node tools/coordinator/profile-forecast.mjs for local per-stage CPU measurements. A separate side-by-side comparison against 62ce3d3 used 36 fictional subjects with 100 and 300 students. Median process CPU for the Smart Groups evidence step fell from 34.35 to 8.60 ms and 34.30 to 10.15 ms respectively. Each median used five alternating batches of 20 calls per version after warmup. These are local CPU observations. Production latency and the source of the seven earlier resource errors remain unknown.
- In a separate local run with 300 students, the live forecast calculation used about 1 ms of process CPU and one subject detail used about 0.4 ms. Those measurements exclude database and network time.
- Compared full results with 62ce3d3 for 160 synthetic cases each of baseline plans, scenarios and advice, including saved picks, retakes and corequisites. All matched. Both Smart Groups datasets matched with and without saved assignments, including weights, group positions, scores, clashes and explanations.

Review outcome is PASS — SELF-REVIEW. Human review is pending.

## 4. Changelog

2027-01-02 | PLANNED | Scoped request batch and local forecast profiling.
2027-01-02 | READY_FOR_REVIEW | Added the scoped subject request dashboard, corrected transfer visibility and reduced repeated recommendation work. Existing endpoints remain available. No migration or release performed.
