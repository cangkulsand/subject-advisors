# Shared database handoff — all programmers

Status: development draft, not production-frozen. See schema-decisions.md and
verification.md for exact evidence and blockers. The dictionary maps 26 entities,
171 fields and 39 source FKs without adding domain tables.
Approved additive engineering extensions are registered separately in
`db/engineering-extensions.json`; they do not rewrite that frozen baseline dictionary.

## IDs and storage

Canonical domain PK/FK values are INTEGER, not UUID. Source TIMESTAMP maps to
timestamptz. JSONB assumptions must be objects. Source field names/types and explicit
normalizations are exhaustively listed in field-mapping.md and db/schema-contract.json.
Undefined source nullability and additional constraints are explicit decisions.

The historical UUID access table is not the canonical schema. Approved adoption
preserves its rows/key history in private migration_meta metadata. Application queries
must use the public schema. Do not expose metadata archive/mapping tables to browsers.

## P001 — profiles, curriculum and academic records

Consume programme, curriculum, subject, curriculum_subject, curriculum_requirement,
subject_prerequisite, subject_semester_rule, student_profile and academic_record.
No independent recreation of these tables after baseline adoption.
CurriculumRequirement's source Curriculumcurriculum_id maps to curriculum_id.
Academic records preserve retakes across semesters and one undated attempt; consumers
must not double-count credits from attempts. This supersedes the old P001 handoff's
proposed one-current-record constraint once the database baseline is adopted.
Record notes use remarks. Profile work/study hours are nullable in the source and
nonnegative when supplied. Valid profile completion remains an application contract.
Credit totals and official subject/prerequisite rules must come from approved data.

### SECJ version 1 Industrial Training eligibility

The SECJ version 1 curriculum requires at least 92 recognized credits before
Industrial Training (SECJ4114 and SECJ4118). Calculate the total from
`academic_record.recognized_credits` for `COMPLETED` and `EXEMPTED` records, counting
credit for a subject only once across repeated attempts. The current database stores
the 92-credit threshold in `curriculum_requirement` as `INDUSTRIAL_TRAINING`.

The source also requires CGPA above 2.00. CGPA is not calculated or enforced yet:
there is no CGPA field or agreed grade-point scale/repeat policy in the current
system. Add a student-facing note for this condition when the eligibility UI is
implemented, and do not report Industrial Training eligibility as fully verified
until CGPA handling is defined.

## P002 — semesters, offerings and plans

> **S3-P004-033 (2026-11-22):** one email domain per role (STUDENT `graduate.utm.my`, COORDINATOR `utm.my`, SYSTEM_ADMIN `gmail.com`). Migration 0015 moves `user_role_assignment.protected_owner` from the graduate account to the gmail System Administrator and revokes the graduate account's SYSTEM_ADMIN/COORDINATOR rows (audited as `PROTECT_OWNER` and `REVOKE` by `__MIGRATION_0015__`); it is pinned to the two owner Clerk IDs and is a no-op elsewhere. `email_policy='OWNER_STUDENT_COORDINATOR'` stays allowed by the schema but is unused. In System Admin "View as Coordinator" every coordinator write stores the admin's own Clerk ID; `offering_decision_audit` entries whose `recorded_by` holds SYSTEM_ADMIN are reported with `recordedByAdmin: true`.

> **S3-P004-032 (2026-11-21):** the coordinator forecast is live. `GET /api/coordinator/forecast-live` reads `student_profile` and `academic_record` for the programme + learning centre (same selection as a system snapshot: records count as COMPLETE history, no records = UNKNOWN), runs the UC20 engine for the next Normal semester and returns the subjects without writing anything. `academic_import_batch`, `imported_student`, `imported_subject_record` and `forecast_run` are no longer written by the Forecast page; they stay for the hidden CSV import. Decisions made on the live page store `offering_decision_audit.import_batch_id` = NULL.

> **S2-P004-017 to S2-P004-024 (2026-11-10):** the coordinator-confirmation plan of S2-P004-006 was replaced by a simpler flow (migration 0009). `offering_decision` holds one row per programme + learning centre + semester + subject with status `APPROVED` or `REMOVED` (no row means Pending); `offering_decision_audit` is its append-only history and `offering_pick_withdrawal` remembers which students lost a pick when an approved subject was removed. `academic_semester.selection_opens_at` / `selection_closes_at` (admin-managed) decide when students may pick: before opening, planning; from opening until closing, open; after closing, read-only. Students pick only approved subjects of the next semester after the admin current semester (since S3-P004-031 coordinators approve only for the next NORMAL semester, so a Short next semester has no approved subjects), still stored in `semester_offering`, and picks respect `academic_semester.max_subjects` / `max_credits`; already-passed subjects are hidden. Assigned coordinators see the pickers per subject (`student_profile.student_name`, `matric_no`, sign-in email) for their programme + learning centre; students never see others' picks. The 0007 tables (`offering_confirmation`, `confirmed_offering` and their audit tables) stay in the database but nothing reads or writes them; `forecast_run.status` is always `DRAFT` from now on and `proposed_class_section` is only written when a run is generated.

Consume academic_semester, semester_offering, academic_plan and plan_subject.
SemesterOffering uniqueness: student_id + semester_id + curriculum_subject_id.
Storage uses integer IDs. The current P002 integration adapter serializes these as
positive decimal strings at its API boundary and normalizes numeric input; it rejects
UUIDs. Keep those conversions at the boundary, without changing canonical SQL types.
Do not apply p002/db/20261024_p002_semester_offering.sql to this canonical database.
Semester 1/2 type NORMAL; 3 SHORT; limits are configured data, not fixed 10/6 values.
A subject mapping must match its owner's selected curriculum.

## P003 — pathways and simulations

Read the same catalogue and academic records. Treat duplicate attempts with the
agreed outcome/credit policy; do not count every attempt as independent earned credit.
MANDATORY is a blocking edge, RECOMMENDED advisory, COREQUISITE distinct.
SimulationScenario source plan must have the same owner; simulated subjects remain
separate from academic_record. Superseded (S2-P004-006, S2-P004-023): StudentProfile gains a learning centre (`student_profile.learning_centre_id`, P001) that the student chooses on the profile page; programme and curriculum are locked after setup, and the centre is locked from the moment selection opens for the next semester until the admin moves the current semester forward (a student with no centre may always set one).
The DB contains scenario/plan data structures, not scheduling/forecast algorithms.

## P004 — authentication, M6 and M7 persistence

Current auth queries select clerk_user_id/app_role/access_status and let the database
generate the assignment key. Those production query shapes work with INTEGER keys;
no auth UI/API changes were made in this task.
Existing auth database tests build an isolated historical UUID test table. They test
that historical contract, not the 26-table schema. Use db:verify/db:test for this baseline.
Future account APIs that expose assignment IDs must adapt to integers explicitly.

### Package A academic setup (0008, local implementation)

SYSTEM_ADMIN management APIs are wired at `/api/admin/academic-setup`; see
`docs/api/admin-academic-setup.openapi.json` and `packages/shared/src/admin/academic-setup.ts`.
The backend repository implements reference/semester maintenance, department maintenance and programme department
assignment (faculty derived), explicit current-semester selection and coordinator assignment creation/end.
All mutations require a normalized 1-500 character reason and use the verified actor
with transaction-local settings. SQL binds values, PATCH changes only supplied whitelisted
fields and PostgreSQL validates merged semester dates/type. Failures expose fixed domain
messages, never driver SQL. No Clerk API call is added by this academic module.

`faculty` is an active/inactive reference and `programme.faculty_id` is optional.
**Student programme lock (0011, S2-P004-026, P001 FR-A3 / UC03):** `student_profile.curriculum_id` (programme + version) is chosen by the student only when the profile is created; `PUT /api/profile` rejects any other `curriculumId` with `409 PROFILE_PROGRAMME_LOCKED` (the upsert never writes `curriculum_id` on an existing row). A SYSTEM_ADMIN changes it through `PATCH /api/admin/users/{id}/programme` which calls `public.db_change_student_programme(student_id, curriculum_id)`: the profile row is locked, the target must be an active curriculum of an active programme, the student's `semester_offering` rows of semesters after the current one whose `selection_closes_at` has not passed (or is null) are deleted, `curriculum_id` is updated and an append-only `academic_setup_audit_log` row (`entity_type='student_programme'`, `entity_id=student_id`, `action='CHANGE_PROGRAMME'`, actor, reason, before/after curriculum and programme, `removedPicks`, `removedSubjectIds`) is written. `academic_record` rows reference `subject_id` and are kept; matric number, learning centre and current semester are unchanged. `db_preserve_membership()` still blocks any other change of `curriculum_id` for a student that has records, picks, plans or scenarios.

**Graduation confirmations (0013, S3-P004-001, UC13):** `student_profile.fees_cleared_confirmed_at` and `student_profile.muet_confirmed_at` are nullable `timestamptz` columns (no default, no backfill). A value means the student confirmed that item (no outstanding fees; MUET certificate) at that time; NULL means not confirmed. They are written only by `PUT /api/graduation-check/confirmations` for the signed-in student (ticking stores the current time, unticking clears it) and read by `GET /api/graduation-check`. They are the student's own statements, not verified data. Rollback: drop both columns.

**Student intake year (0016, S3-P004-037):** `student_profile.intake_year` is a nullable `smallint` (no default; CHECK 1990–2200), the year the student was admitted. It is separate from `curriculum.effective_year`, the first intake a curriculum applies to. The migration backfilled it from each student's curriculum effective year; `curriculum_id` was not changed. A new student must give it (`PUT /api/profile`, within the last 12 years), and the curriculum must be the one `curriculumForIntake` picks (`packages/shared/src/profile/intake.ts`): the newest offered curriculum whose effective year is on or before the intake year. If two curricula tie, or none applies yet, the student chooses. After saving, only a System Admin can change it (`PATCH /api/admin/users/{id}/intake`, audited in `academic_setup_audit_log` as `student_intake` / `CHANGE_INTAKE_YEAR`), and that never changes the curriculum. `GET /api/admin/academic-setup/curricula` returns students per intake year on each curriculum (`intakes`). Rollback: drop the column.

**Matric number and batch correction (S3-P004-039, no migration):** `student_profile.matric_no` is compared normalised (`upper(regexp_replace(matric_no,'[[:space:]]','','g'))`; the app stores it already normalised). The UTM form is `SX` + two-digit intake year + serial + programme code + mode + two digits (`SX232315ECJHF04`, `SX2302ECRHF04` → 2023), read by `readMatric` (`packages/shared/src/profile/matric.ts`); the profile page fills the intake year from it. Once saved the student cannot change it (`PROFILE_MATRIC_LOCKED`), and no save may store a number another profile holds (`PROFILE_MATRIC_TAKEN`). There is no unique index (an application check; a partial unique index on the normalised value is a possible follow-up). A System Admin changes it with `PATCH /api/admin/users/{id}/matric`, audited as `student_matric` / `CHANGE_MATRIC_NO` with `{matricNo}` before/after. **Batch correction** (`POST /api/admin/students/batch/preview`, `POST /api/admin/students/batch`) changes up to 500 students in one transaction: rows locked, problems / stale preview / inactive curriculum / no change refused before any write; programme changes go through `db_change_student_programme` (its own `student_programme` audit row each) and intake changes write one `student_intake` row each, all under the one reason. Students already correct get no row.

**Graduation plan reads (S3-P004-004, UC14–UC16):** `GET /api/planning/input` only reads: the student's `curriculum`, `curriculum_subject` (category, compulsory), `subject`, `subject_semester_rule`, MANDATORY and COREQUISITE `subject_prerequisite` (S3-P003-001: co-requisites are planned in the same semester or accepted from an earlier one; RECOMMENDED is not read), `academic_record` (any COMPLETED or EXEMPTED attempt counts as passed), `curriculum_requirement`, `academic_semester` (limits; the plan starts after `is_current`) and `offering_decision` for the student's programme and learning centre in that first semester. Requirement types match categories after upper-casing with spaces and underscores treated alike (`Elective E1` = `ELECTIVE_E1`); `COMPULSORY` matches compulsory subjects. `GET /api/planning/input` writes nothing. Since S3-P003-002 it also returns `curriculumId`, `recorded` (best COMPLETED/EXEMPTED attempt and recognised credits per curriculum subject) and `baselineVersion`, a SHA-256 of the input that ignores row order. A subject with no `subject_semester_rule` row is planned in Short semesters when it is worth 2 credits, otherwise in either type.

**Saved what-if (S3-P004-010):** `GET/PUT/DELETE /api/planning/scenario` keep each student's one saved what-if. `simulation_scenario` holds one row per student (`scenario_name` `My plan`, `source_plan_id` null; the API serialises saves on the `student_profile` row so a second one is never created). `simulation_subject` holds one row per subject, in `simulation_subject_id` order: `change_type` `PLACE` (with `proposed_semester_id`), `POSTPONE`, `FAIL` / `WITHDRAW` (`hypothetical_status` `FAILED` / `WITHDRAWN`; `proposed_semester_id` set when the retake was moved), or a swap as `REPLACE` (original subject) followed straight by `REPLACEMENT` (the subject taken instead, with `proposed_semester_id` when it was moved). PUT replaces all rows in one transaction after re-checking the list with the shared planning engine; DELETE removes the rows and the scenario. PUT may also send `baselineVersion`; when it no longer matches the student's current input the API answers `409 PLANNING_BASELINE_CHANGED` before checking or writing anything, and the page asks the student to refresh (S3-P003-002). Rows left behind by an admin programme change are dropped by the page on load and replaced on the next save. `academic_plan` / `plan_subject` stay unused.

**Department (0010, S2-P004-025):** `department` (code unique, name, `faculty_id` NOT NULL, `is_active`) sits between faculty and programme; `programme.department_id` is optional like `faculty_id`. Assigning a department sets `programme.faculty_id` to that department's faculty in the same statement, and a PostgreSQL trigger rejects any programme whose faculty differs from its department's faculty (`PROGRAMME_FACULTY_MISMATCH`). Inactive departments cannot be assigned (`REFERENCE_INACTIVE`). A department that still has programmes cannot move to another faculty (`DEPARTMENT_HAS_PROGRAMMES`; reject, not cascade). Programmes that already had a faculty keep it until a department is assigned; clearing the department clears the faculty too. The admin API replaces `PATCH /programmes/{id}/faculty` with `PATCH /programmes/{id}/department` and adds `/departments` (list, create, patch); department changes are audited in `academic_setup_audit_log` (`entity_type` `department`). Coordinator scope keeps using faculty + programme + learning centre unchanged. Delivered by P004 for P001's UC25 / FR-B9 Department part.

**Programmes and curriculums (0012, S2-P001-005):** the admin Academic Structure page (since S3-P004-038; formerly the Programmes page) creates, edits and soft-deactivates `programme` (code unique, name, optional `level`, `status` ACTIVE/INACTIVE; a new programme needs an active department and takes its faculty) and `curriculum` (version unique per programme, `total_credit_required` 0–1000, optional `effective_year`, `status`; the programme is fixed after creation). Reads treat NULL status as active; 0012 set the one NULL curriculum status to ACTIVE. Changes made with an admin actor context are audited in `academic_setup_audit_log` (`entity_type` `programme` / `curriculum`); importer writes without context stay unaudited. A database guard rejects creating a curriculum under an inactive programme (`REFERENCE_INACTIVE`). Deactivation never moves students. API: `POST /programmes`, `PATCH /programmes/{id}`, `GET`/`POST /curricula`, `PATCH /curricula/{id}`. Delivered by P004 for P001 UC25 / FR-B9.

**Curriculum audit (0018, S3-P004-041):** under an actor context (`app.access_actor` and `app.access_reason`), `db_curriculum_audit()` writes one `academic_setup_audit_log` row per insert, update or delete on `subject`, `curriculum_subject`, `subject_prerequisite` and `subject_semester_rule`, and per cleared `simulation_subject` row (`entity_type` = table, `action` = `TG_OP`, before and after as JSON). No-op updates and writes without a context are not logged. The curriculum editor (`/api/p001-sprint2`) sets the context with the user's reason on every write. Removing a subject deletes its `curriculum_subject` row with its links, semester rules and what-if scenario rows; it is refused (`SUBJECT_IN_USE`) while any `semester_offering` or `plan_subject` row keeps the mapping. The shared `subject` row and academic records are never deleted. Rollback: drop the five triggers and the function.

**Subject requests (0019, S4-P004-004 / S4-P004-005):** `offering_request` holds one row per student, semester and subject (`UNIQUE (student_id, semester_id, subject_id)`), storing the student's scope at sending time (programme, learning centre, semester), a `reason` code (`GRADUATION`, `REPEATING`, `PREREQUISITE`, `TIMETABLE`, `INTEREST`) and optional `notes` (500 characters). `offering_request_reply` holds one coordinator decline per programme + learning centre + semester + subject (`remark`, 300 characters, and `replied_by`). Status is never stored: Accepted when `offering_decision` is `APPROVED` for the scope and subject (approval wins), otherwise Declined when a reply exists, otherwise Not offered once selection has closed, otherwise Waiting. Requests target the coordinator's next NORMAL semester. Coordinators read names and matric numbers of requesters in their scope; students see only counts. Rollback: drop both tables (additive, no other table changes).

**Reused codes (S3-P004-038):** a unique violation on `faculty_faculty_code_key`, `department_department_code_key`, `programme_programme_code_key`, `learning_centre_centre_code_key` or `curriculum_rule_1` returns 409 `FACULTY_CODE_TAKEN`, `DEPARTMENT_CODE_TAKEN`, `PROGRAMME_CODE_TAKEN`, `CENTRE_CODE_TAKEN` or `CURRICULUM_VERSION_TAKEN` with a plain message; other unique violations stay `CONFLICT`. Codes are case-sensitive (plain `UNIQUE`), so the admin page's own pre-check is an exact match after trimming.

No institutional mapping/catalogue is seeded. `learning_centre.is_active` preserves
historical references when deactivated; inactive references cannot be used for new links
or assignments. Programme reassignment is rejected while live assignments reference it.
`academic_semester.is_current` is a system marker separate from the profile's current
semester: no current row is valid and GET returns null until deliberate admin selection.
The atomic setter permits at most one current row, with no automatic date-based choice.

`coordinator_assignment` records account/faculty/programme/centre plus start/end timestamps.
Only one unended account/programme/centre scope is permitted; ending retains history.
**Faculty scope (0017, S3-P004-040):** `programme_id` is nullable; NULL means the row covers every active programme of `faculty_id` at its centre, read live (`scopeSelect` in `academic-repository.ts` expands it, so consumers still receive programme × centre scopes). One unended faculty row per account/faculty/centre (`coordinator_assignment_one_live_faculty_idx`). The insert guard skips the programme checks for faculty rows. A programme covered only by faculty rows may move to another faculty; its coverage follows it. A duplicate on either index returns 409 `ASSIGNMENT_EXISTS`. The admin adds one row per chosen centre in one transaction. Rollback: end the faculty rows, drop the index, restore the 0008 guard, then `SET NOT NULL`.
Creation requires an ACTIVE account with a current COORDINATOR membership, active
faculty/centre/programme and matching programme/faculty. Admin history remains readable
after suspension, role removal or reference deactivation. Immutable
`academic_setup_audit_log` stores actor/reason and before/after data for academic changes;
one SET_CURRENT audit event represents each actual switch, with repeated selection a no-op.

Future forecast adapters may consume the exported `AcademicScopeReader` through
`createAcademicRepository` in `apps/api/src/modules/admin/index.ts`:

| Method | Read contract |
| --- | --- |
| `currentSemesterId()` | Explicit system current ID or null; never infer from dates/order. |
| `listActiveLearningCentres()` | Only active centre options. |
| `listScopes(clerkUserId)` | Distinct live faculty/programme/centre scopes for the supplied verified identity. |
| `isScopeAssigned(clerkUserId, programmeId, learningCentreId)` | Live assignment predicate for the requested programme/centre. |

Scope reads are uncached and join the currently ACTIVE account, COORDINATOR membership,
unended assignment, active faculty/centre and programme with matching faculty.
Programme status uses `coalesce(upper(status),'ACTIVE')='ACTIVE'`. Consuming adapters
must authenticate/authorize their caller; supplying an arbitrary Clerk ID is not an
authorization mechanism. This package did not change the forecast ScopeProvider; `studentLearningCentreId` now
reads `student_profile.learning_centre_id` (S2-P004-023): the student chooses the learning
centre on the profile page (P001), migration 0009 set existing students to Kuala Lumpur, and
students without a centre are left out of "students in the system" snapshots (counted under
other centre).

Local verification uses isolated 0000-0006+0008 only. Shared development must first
integrate exact 0007/checksum/prefix, then 0008, then 0009; see migrations.md.
No shared/Neon 0008 application or deployed service-role readiness is implied.

Keep STUDENT/COORDINATOR/SYSTEM_ADMIN and ACTIVE/SUSPENDED.
Clerk owns credentials and verified identity. DB roles do not authenticate Clerk users.
Workers enforce owner scope, email verification and role/status authorization.
Privileged services must authenticate the actor, serialize role updates/last-admin
checks, and append the corresponding audit atomically. The last-admin trigger is an
additional backstop, not a replacement for authenticated service authorization.

Coordinator imports are independent of StudentProfile. Import batches store source date,
provider and synthetic labels. Forecasts preserve centre/semester/version/parent and
source references. Finalized payloads and decisions remain frozen after status becomes
SUPERSEDED or ARCHIVED. Write final decision audit before finalization in one transaction.
Use new runs/rules/snapshots for revisions; never rewrite saved forecasts for refresh.

## Runtime database permissions

Use non-owner backend roles with least-privilege grants. Student-facing services must
not have access to coordinator cohorts or mutable access/audit privileges.
Do not grant table ownership, schema CREATE or trigger-disable powers to runtime users.
Grant only required table/sequence/function permissions through reviewed deployment
configuration. No automatic role/bootstrap grants are hidden in the schema migration.
There is no claim of tenant RLS. No browser-visible database credential is permitted.

## Shared migration ownership

The canonical manifest supersedes feature-level table creation only after team adoption.
Subsequent schema changes require DATABASE_FOUNDATION/integration review and a new version.
P001/P002/P003/P004 keep their feature ownership, using the same shared schema.
