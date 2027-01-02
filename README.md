# Subject Advisors

Initial `main` baseline for the AI-Powered Academic Advisory System for UTMSPACE
part-time students. Teammates can clone this repository, run it locally and develop
their assigned modules on separate feature branches.

This baseline includes **Programmer 4's Sprint 1 authentication (UC01 and UC02)**:
Clerk signup/login/logout, verified institutional email checks, server-side roles and
access status, and Neon account binding. Academic profile, records, offerings and
pathway features remain assigned to their respective programmers.

## Clone and run

Requirements: Node.js 22.12+ and npm.

```powershell
git clone https://github.com/cangkulsand/subject-advisors.git
cd subject-advisors
npm.cmd ci
npm.cmd run dev
```

Open **http://127.0.0.1:5173**. Press Ctrl+C to stop the frontend and API.
On macOS/Linux, use `npm` instead of `npm.cmd`.

The launcher creates local settings from the committed blank templates only when
the files do not exist. With no browser key, the page shows setup instructions.

Set the Clerk **development** publishable key in `.env.local`:

```dotenv
VITE_CLERK_PUBLISHABLE_KEY=<development publishable key>
```

Set backend credentials in `.dev.vars`:

```dotenv
CLERK_PUBLISHABLE_KEY=<same development publishable key>
CLERK_SECRET_KEY=<matching development secret key>
DATABASE_URL=<Neon development database connection URL>
```

Obtain development access from the project maintainer. All developers use the shared
Neon development branch development (br-shy-cherry-azuzy9v5, database neondb).
The DATABASE_FOUNDATION baseline now provides
a single migration workflow: see docs/database/README.md. Do not apply dated feature
migrations alongside the canonical baseline. Existing app data must be preserved.
Restart the servers after editing environment files. Credentials remain local and
are excluded by Git.

The frontend uses React/Vite on port 5173 and proxies /api to the Cloudflare Worker
running locally on port 8787. Clerk and Neon require an internet connection.
See [local setup](docs/p004-local.md) for provider and migration steps.

## Start your assigned work

```powershell
git switch main
git pull --ff-only
git switch -c feature/p001-s1-profile
```

Use the branch for your assigned owner:

| Owner | Branch example | Sprint 1 scope |
| --- | --- | --- |
| P001 | feature/p001-s1-profile | UC03 profile; UC04 academic records |
| P002 | feature/p002-s1-offerings | UC08 semester offerings |
| P003 | feature/p003-s1-pathway | UC17 pathway prototype |
| P004 | feature/p004-s1-auth-followup | UC01/UC02 authentication follow-up |
| FOUNDATION | chore/foundation-s1 | Shared app/API/catalogue/tooling integration |

Read [CONTRIBUTING.md](CONTRIBUTING.md) before changing shared files. Open feature PRs
against `main`; keep each PR within its selected owner scope.

## Sprint 2 on `main` (2026-11-14)

| Owner | Feature | Record |
| --- | --- | --- |
| P004 | UC20 coordinator forecast: data source toggle (system / CSV / both), coordinator export CSV format, and one Class Offering Forecast screen where each subject is Pending, Approved or Removed per programme, learning centre and semester (`/coordinator/*`); the review, finalize and confirm flow was removed | S2-P004-007, S2-P004-009, S2-P004-010, S2-P004-017 to S2-P004-024 |
| P004 / P002 / P001 | Simplified offering flow: admin-set selection window on each semester, students pick only approved subjects of the next semester while it is open, learning centre chosen on the student profile; migration 0009 | S2-P004-017 to S2-P004-024 |
| P003 | UC17 graduation eligibility, projected pathway, flowchart layout and highlighting | S2-INT-001 (S2-P003-001..004) |
| P004 | Admin academic setup: semesters (current semester), faculties, programmes, learning centres, coordinator assignments (`/admin/*`); migration 0008 | S2-P004-008 |
| P004 (for P001 UC25 / FR-B9) | Department between faculty and programme: admin Departments page, programmes are assigned on the Programmes page (faculty derived); migration 0010 | S2-P004-025 |
| P004 (for P001 UC25 / FR-B9) | Admin Programmes page: programmes and curriculum versions create/edit/deactivate, department assignment moved here, audited; migration 0012 | S2-P001-005 |
| P004 (for P001 UC03 / FR-A3) | Programme lock: students choose their programme only when creating their profile (`409 PROFILE_PROGRAMME_LOCKED` afterwards); the admin changes it with a reason on the account detail (`PATCH /api/admin/users/{id}/programme`, `GET /api/admin/curriculum-options`), which removes stale subject picks and is audited; migration 0011 | S2-P004-026 |
| P001 (merged by P004) | Profile period locked to the admin current semester: the student no longer picks year or semester, the profile shows `academic_semester.is_current` read-only, `ProfileOptions.currentSemester`, save guarded in one statement (`503 ACADEMIC_SEMESTER_UNAVAILABLE`, `409 ACADEMIC_SEMESTER_MISMATCH`) | S2-P001-003 |
| P001 (merged by P004) | Admin Semesters page: clearer current/next summary, Add and Advance actions, per-row Edit / Set current controls | S2-P001-004 |
| P004 (for P002 UC09 / FR-C2, FR-C5) | Eligibility on student offerings: Eligible / Check with your coordinator / Not eligible with reasons; Not-eligible picks rejected (`409 OFFERING_NOT_ELIGIBLE`); CGPA rules hidden from students (not stored), coordinator forecast unchanged | S2-P004-027 |
| P003 (on P001 UC06) | UC24 create subject with zero or more initial prerequisites, saved atomically; admin Curriculum & Prerequisites page (`/admin/curriculum`) with Create Subject / Manage Prerequisites tabs; the `/api/p001-sprint2/curricula*` routes are in the shared router (SYSTEM_ADMIN) | S2-P003-005, S2-P003-006 |
| P004 (on P003 UC24 page) | Curriculum & Prerequisites page (`/admin/curriculum`) restyled to the admin template theme (cards, tables, buttons, tabs); behaviour unchanged | S2-INT-005 |
| P001 | UC05 progress and UC06 curriculum mapping overlay launched with `node tools/p001-sprint2/dev.mjs`; UC05 progress is now in the student app (S2-P001-006 below); the overlay remains for UC06 mapping (UC06 curriculum maintenance is in the shared router, via UC24 above) | S2-INT-002 (S2-P001-001..002) |
| P001 (UC05) / P003 (UC18); built by P004 | Academic progress in the student app: `/student/progress` (hidden from the student menu since S3-P004-023; opens by URL) restyled to the student template, with a read-only subject Details panel (prerequisites met/not met, unlocks, permitted semesters, status, next-semester approval); `GET /api/p001-sprint2/progress` additively returns `links`; no DB change | S2-P001-006 |

Subject names are English; see `db/reference-data/subject-english-names.csv`.

## Sprint 3 (in progress)

| Owner | Feature | Record |
| --- | --- | --- |
| P003 (UC13); built by P004 | Graduation check in the student app: `/student/graduation` (menu item after Subject records) compares earned credits with the curriculum Total credits and lets the student confirm two items the system cannot check (no outstanding fees, MUET); `GET /api/graduation-check`, `PUT /api/graduation-check/confirmations`; migration 0013 (applied to Neon development 2026-11-15) | S3-P004-001 |
| P003 (UC14–UC16); built by P004 | Graduation plan in the student app: `/student/plan` (menu item after Graduation check) plans the remaining subjects semester by semester (prerequisites, Normal/Short rules, limits, approved offerings for the next semester), shows the estimated and earliest completion and the subjects not to delay, and lets the student try what-if changes (drag a subject to another semester or use "Move…", postpone, fail, withdraw, swap an elective) and compare; semesters coloured by number; co-requisites planned together; a requirements card that only confirms completion when every configured requirement is met; a Dependencies view of the shown plan; a stale-plan check on save (409 `PLANNING_BASELINE_CHANGED`); the what-if is saved per student (`simulation_scenario` / `simulation_subject`); `GET /api/planning/input`, `GET/PUT/DELETE /api/planning/scenario`; shared engine `packages/shared/src/planning`; no migration | S3-P004-004, S3-P004-010, S3-P003-001, S3-P003-002 |
| P002 (UC11–UC12); built by P004 | Subject recommendations in the student app: `/student/recommendations` (hidden from the student menu since S3-P004-023; opens by URL) ranks every valid subject combination for the next semester by planning the rest of the degree around it, explains each subject, lists alternatives and warns about subjects not to postpone; shared engine `packages/shared/src/recommendations`; reuses `GET /api/planning/input`; read-only | S3-P004-005 |
| P001 (UC05); built by P004 | Academic progress (and the Graduation check) now match requirement types such as `ELECTIVE_E1` to categories such as `Elective E1`, so those groups no longer show as unassessed | S3-P004-006 |
| P001 (UC05); built by P004 | Academic progress (and the Graduation check) count exemptions saved without remarks, as the Subject records page allows; the Graduation plan does the same (S3-P004-007) | S3-P004-008 |
| P004 (M0/M7) | Suspending an account in Users & Access also bans it in Clerk (signed out, cannot sign in); reactivating unbans it; if Clerk fails the change is reverted (`502 SIGN_IN_BLOCK_FAILED` / `SIGN_IN_UNBLOCK_FAILED`) | S3-P004-009 |
| P004 (M0/M7) | Users & Access → **Create dummy user**: a system admin creates a ready-to-use Student (complete profile in the current semester) or Coordinator (one programme + learning centre) with a `+clerk_test` email and a generated password shown once; dummy accounts show a Dummy badge and have **Reset password** (`POST /api/admin/dummy-users`, `GET /api/admin/dummy-users/capacity`, `POST /api/admin/users/{id}/dummy-password`) | S3-P004-029 |
| P004 (M6) | Coordinator forecast: students with incomplete records are shown as Not counted ("Records incomplete") instead of a separate Uncertain group; the uncertain filter is removed; forecast numbers unchanged | S3-P004-030 |
| P004 (M6) | Coordinators forecast and approve the next **Normal** semester; Short semesters are skipped (arranged outside the app). Students still pick for the semester straight after the current one | S3-P004-031 |
| P004 (M6) | Live coordinator forecast: Class Offering Forecast calculates from the students in the system on every load or Refresh, with no snapshot step and nothing stored (`GET /api/coordinator/forecast-live`, `GET /api/coordinator/forecast-live/subjects/{id}/students`). Data Imports left the coordinator menu; the page stays reachable by URL for the hidden CSV import | S3-P004-032 |
| P004 (M6) | One email domain per role (Student `@graduate.utm.my`, Coordinator `@utm.my`, System Admin `@gmail.com`); the protected owner moves to the gmail admin (migration 0015). System Admin **View as**: Coordinator for a chosen programme and centre (can act, recorded as the admin, shown "(System Admin)"), or one student (read only), with a banner and Exit view | S3-P004-033 |
| P004 (M6) | Graduation plan: subjects outside the offering forecast (Project I/II, Industrial Training) need no coordinator approval and can always be placed in the next semester. The Move dialog lists only semesters of the subject's type, as one-click buttons in the board's semester colours, with the what-ifs as a separate group | S3-P004-034 |
| P004 (M0/M7) | Access Control List and recovery permissions written up for the requirements report ([SRS amendment](docs/requirements/srs-amendment-2026-11-24-access-control-list.md)): domain per role, who assigns roles, what each role can view, edit, approve and recover, student-to-admin promotion as separate accounts, and open decisions for the 5–6 December review. Docs only | S3-P004-035 |
| P004 (M0/M7) | Staff sign up without an invitation: a verified `@utm.my` or `@gmail.com` sign-up gets a **Waiting for access** screen (`403 ROLE_PENDING`, nothing created) instead of an error. Users & Access lists them under **Waiting for a role** (`GET /api/admin/waiting-users`) with **Assign role**, which opens Add user prefilled; the grant needs a reason and is audited. No migration | S3-P004-036 |
| P004 for P001 (UC03, M7) | Intake year stored separately from the curriculum effective year (migration 0016, backfilled from the curriculum year). Profile setup: Programme → Intake year, and the curriculum follows (newest effective on or before the intake; the student picks only on a tie); curricula without subjects are not offered; intake locked after saving. Admin: **Students by intake** on each curriculum, and **Change intake year** with an audited reason (`PATCH /api/admin/users/{id}/intake`) | S3-P004-037 |
| P004 for P001 (M7) | **Academic Structure** replaces the admin Faculties, Departments and Programmes pages: one drill-down Faculty → Department → Programme → Curriculum (`/admin/faculties/{f}/departments/{d}/programmes/{p}`), each level listing only the open parent's records, with a breadcrumb; Add fills in the parent; programmes **Move** between departments; programmes with no department are listed on the Faculties page; a reused code names the record that has it, and the API returns `FACULTY_CODE_TAKEN`, `DEPARTMENT_CODE_TAKEN`, `PROGRAMME_CODE_TAKEN`, `CENTRE_CODE_TAKEN`, `CURRICULUM_VERSION_TAKEN`. Old addresses redirect | S3-P004-038 |
| P004 for P001 (UC03, M7) | **Matric number and batch correction:** the profile page fills the intake year from the matric number (`SX23…` → 2023); the matric number locks after the first save (`PROFILE_MATRIC_LOCKED`) and cannot repeat another student's (`PROFILE_MATRIC_TAKEN`); admins change it on the account page (**Change matric number**, audited). **Batch correction** (`/admin/users/batch`): paste up to 500 matric numbers, preview, set the programme and/or intake year (one year, or each student's from the matric number), one reason; all or nothing, one audit row per student | S3-P004-039 |
| P004 for Idham (M7) | **Coordinators** (renamed from Coordinator Assignments): assign a coordinator to a **whole faculty** (every active programme, including ones added later) or **one programme**, at one or more learning centres in one step; migration 0017 makes `coordinator_assignment.programme_id` nullable for faculty rows; duplicates return `ASSIGNMENT_EXISTS` | S3-P004-040 |
| P004 for Harraz (M7) | **Coordinator subject editing:** coordinators open **Curriculum & Subjects** and add, edit and remove subjects and prerequisites in curricula their scope covers; a shared subject's code, name and credits lock when another programme outside their scope uses it. Every curriculum change (admin or coordinator) needs a reason and is audited (migration 0018 triggers). **Remove subject** deletes it from that curriculum with its links and what-if rows, refused while students picked or planned it | S3-P004-041 |
| P004 for Harraz (M7) | **Curriculum search and credit check:** the Subject List has a shared-toolbar search (code or name) and a warning-only **Credit check** comparing the minimum path to graduate (compulsory credits plus the cheapest subjects meeting each requirement group) with the curriculum's total; unmet groups are named | S3-P004-044 |
| P004 (M7) | **Admin menu and setup tables:** menu names Faculties & Programmes, Semesters, Curriculum & Subjects; setup tables numbered and searchable; Faculties & Programmes rows open the next level, with a pill breadcrumb whose ▾ menus jump between sibling faculties, departments and programmes; faculties and departments shown by name, programmes by code | S3-P004-045/046 |
| P004 for Harraz (M5) | **Study Plan** (renamed from Graduation plan): the next semester starts from the student's Semester Offerings picks and is dimmed until the coordinator approves offerings; whole subject cards drag; change messages use subject names; postponed subjects are listed in the postpone area | S3-P004-047 |
| P004 for Idham (M7) | **Semester rules:** overlapping dates, dates outside the academic year (1 Sep–31 Aug), out-of-order semesters, a non-consecutive academic year and a selection window closing after the semester starts are blocked (page and API); unusual length (Normal 14–20 weeks, Short 6–10) and limits (Normal ≤ 7 subjects/20 credits, Short ≤ 3/10) only warn | S3-P004-051 |
| P004 (M6, Sprint 4) | **Coordinator advice** on Subjects Offered presents [eight primary rules](docs/changes/S4-P004-034-eight-primary-rules.md) and four warnings. Choose **Advise me** for ranked recommendations and **Why?** for a subject’s calculations. Coordinators open **Rules** in the advice card. Administrators use **Advice Rules** in the menu. [Manual comparison and verification](docs/changes/S4-P004-032-numbered-offering-advice.md) | S4-P004-032 |
| P004 for P002 (FR-C6, Sprint 4) | **Student AI advice:** Get AI advice on Semester offerings shows the best set of Eligible approved subjects to finish soonest (Idham's recommendation engine), with OpenRouter wording, don't-postpone warnings and a Select these button that fills the pick list without saving; subject facts only, rules-based fallback | S4-P004-002 |
| P004 (owner report) | **Semester dates:** admins can no longer set a semester date or selection time in the past, or create a semester in an ended academic year; unchanged past dates still save | S4-P004-003 |
| P004 (FR-H18, Sprint 4) | **Subject requests, coordinator side:** a Requests column on Forecasts opens the students who asked for a subject, highest priority first; coordinators decline with one message or approve the subject to accept; shared request rules and migration 0019 (`offering_request`, `offering_request_reply`) | S4-P004-004 |
| P004 for P002 (FR-C7, Sprint 4) | **Subject requests, student side:** a Subject requests page lets students search a subject missing from next semester, give a reason and notes, see how many others asked and any prerequisite warning, and follow each request (Waiting, Accepted, Declined with the coordinator's message, Not offered); withdraw while waiting | S4-P004-005 |
| P004 (owner decision) | **Subject requests hidden for now:** the student menu item, the Request a subject link and the coordinator Requests column are hidden behind `SUBJECT_REQUESTS_VISIBLE`; routes, API and data stay | S4-P004-006 |
| P004 (owner request) | **Student AI advice redesign:** the Semester offerings advice panel shows the best set in a highlighted block with chips and the Select these button, subject cards, a short Don't postpone callout, compact other options and a small AI mark instead of red badges | S4-P004-007 |
| P004 (owner hot fix) | **Semester form:** picking a start date fills the end date (18 or 8 weeks) and the selection window (4 to 1 weeks before); date pickers stay inside the academic year; problems show under the field that caused them | S4-P004-008 |
| P004 (UI review) | **Offering Forecast:** one-tap Approved / Not offered buttons, Approve all (with confirmation), a state badge with count chips, a withdraw confirmation while selection is open, and card rows on phones | S4-P004-009 |
| P004 (UI review) | **Coordinator screens:** History and snapshot cards on phones, no internal codes or import numbers, Curriculum dialogs instead of browser popups with plain labels and a Category dropdown, Not offered list always shown with motion | S4-P004-010 |
| P004 (UI review) | **Coordinator Overview and advice:** a live status card per assigned programme and centre with Decide, Approved / Not offered buttons in the AI advice, History filter and search, page title Offering Forecast | S4-P004-011 |
| P004 (UI review) | **Offering Forecast polish:** scope, state and subjects in one card with AI advice above it (only once there are subjects), bordered Approved / Not offered buttons, counts in the students dialog tabs, View on locked Overview cards, icon menu buttons | S4-P004-012 |
| P004 (UI review) | **Coordinator leftovers:** audit history collapsed by default, default sort not highlighted, one-row Filter/Sort on phones (shared toolbar), coordinator colours moved to tokens | S4-P004-013 |
| P004 (UI review) | **Student screens batch 1:** plan dependency colours and dark-mode fixes, theme follows the device, short ordered menu without search or breadcrumb, one title per page, quiet footnotes instead of amber notes, plain copy across graduation, plan, pathway, records, profile and offerings | S4-P004-014 |
| P004 (coordinator) | **Student Picks:** read-only page listing every active student in the programme and centre with their picked subjects (code chips), Picked / Not picked tabs, sort, search, in-place details, phone cards; new `GET /api/coordinator/offering-decisions/students` | S4-P004-015 |
| P004 (coordinator) | **Coordinator AI advice hidden until Sprint 4:** the Offering Forecast advice panel is switched off by one constant (`advice-visibility.ts`); API and code stay | S4-P004-016 |
| P004 (student) | **AI advice redesign:** one card with a set tile and one "Use these picks" button (with Undo), one subject list with short reasons and a Don't postpone badge, coordinator-check chips, model credit; Other options and the summary paragraph removed | S4-P004-017 |
| P004 (student) | **"How the advice works" (i):** an i button on student AI advice opens five plain steps explaining how the rules pick the subjects | S4-P004-018 |
| P004 (staff) | **Staff top bar like the student bar:** coordinator and admin get the sticky bar, a sidebar-to-icons toggle and an account menu with Sign out | S4-P004-019 |
| P003 (curriculum) | **UC24 subject maintenance:** a saved subject is highlighted in the list; searchable subject pickers for existing subjects and prerequisites; prerequisite list search; an already-added subject is refused (409 `SUBJECT_ALREADY_IN_CURRICULUM`); the credit check shows available credits and advice, and the Save and Remove reviews preview the credit result; Remove lists the subjects that lose a prerequisite | S3-P003-003 |
| P004 (student) | **Subject requests back for students:** menu item and "Request a subject" link shown again; the coordinator side stays hidden | S4-P004-020 |
| P004 (coordinator) | **Coordinator AI advice back:** the AI advice panel shows again on Offering Forecast | S4-P004-021 |
| P004 (student, coordinator) | **"System advice" (hotfix):** the AI advice panels are renamed, use a raised-hand icon and an "Advise me" button, and no longer show an "AI offline" notice | S4-P004-022 |
| P001 (student) | **UC26 SMP result import** — Upload a Keputusan Keseluruhan or curriculum PDF with a matching matric number on Subject records. Cloudflare Workers AI reads the file for student review. Students select and confirm undated curriculum grades. Transcripts keep the latest attempt when semesters are missing. Retakes count once. Use manual entry for reports without a matric number. Requires `SMP_IMPORT_KEY` and `SMP_GRADE_RULES`. | S3-P001-001, S3-P001-002, S3-P001-003, S3-P001-004, S4-INT-001, INT-UC26-CI |
| P004 (student) | **System advice on Cloudflare AI:** student advice on Semester offerings uses Cloudflare Workers AI `gpt-oss-120b` with low reasoning (free allowance) instead of OpenRouter; if it fails, the rules advice shows. Coordinator advice now uses built-in rules (S4-P004-031) | S4-P004-024 |
| P004 (coordinator) | **Subject requests shown again:** Offering Forecast has the Requests column, request-only rows and the requests dialog (decline, edit, undo) | S4-P004-025 |
| P004 (coordinator) | **"Registered" wording (hotfix):** Student Picks becomes Student Registrations, and coordinators see Registered / Not registered / Registered by on that page, Offering Forecast and Offering History | S4-P004-023 |
| P004 (FR-H19, FR-C9, Sprint 4) | **Subject groups in semester offerings:** coordinators assign each approved subject to `Group 1..max_subjects` or `No group (no class)` via a non-clipped portal menu on Offering Forecast, see non-blocking Core/Elective group summary tiles and `Not set` warnings, confirm student clash counts before moving registered subjects (`GET /api/coordinator/offering-decisions/{id}/move-impact`), view group move history on Offering Forecast & Offering History, and see unresolved `Clash` badges on Student Registrations and Registered dialogs (including after selection closes); Admin Semesters warns when lowering `max_subjects` below an existing approved group; students pick at most one subject per numbered group via grouped radio fieldsets (`409 PICK_GROUP_CLASH`, `409 OFFERING_NO_GROUP`, draft-preserving reload, `"Keep this one"` clash resolution, sticky phone bar) while `No class` checkboxes count toward total limits; System advice and UC11/UC12 recommendations never suggest clashing pairs; migration `0020_offering_groups.sql` | S4-P004-027 |
| P004 (FR-H19, UC24, Sprint 4) | **No-class subject group lock & unified Offering Forecast table:** `public.subject.has_scheduled_class` (migration `0021_no_class_subjects.sql`, editable in Curriculum & Subjects respecting shared-subject lock, backfilled `false` for Project I/II and Industrial Training / Report) locks no-class subjects to `No group (no class)` on Offering Forecast and rejects numbered groups in `POST /api/coordinator/offering-decisions`; Offering Forecast removes the right-hand `Not offered` side table so the main table spans full width, keeps `Not offered` rows muted and sorted at the bottom, and adds a `Not offered` Status filter tab | S4-P004-028 |
| P003 (Harraz) | **Study Plan made easier to read:** a summary at the top (estimated finish, credits bar, timeline of your plan next to the what-if one), a "How this plan works" guide, a label legend, short descriptions on the what-if buttons, and a "Subjects to take" slider per semester (stored in the browser only). Postpone and Withdraw are one "Postpone or withdraw" choice; the Dependencies view moves to the Pathway page only; Reset is now "Reset and optimise plan". | S4-P003-001 |
| P003 (Harraz) | **Pathway "My plan" view:** a Graph layout toggle lays the prerequisite map out in your Study Plan's semester rows (including saved what-ifs and "Subjects to take" limits — browser only), arrows follow the plan, moved subjects are marked, a Done row sits on top, and the list shows "In this plan" semesters; read-only | S4-P003-002 |
| P003 (Harraz) | **UC14–UC19 + UC24 integration tests:** a real-PostgreSQL suite (`planning/p003-integration.database.test.ts`, gated by `P003_TEST_DATABASE_URL`) proves Study Plan, pathway and subject creation/removal agree on one migrated database, wired into `tools/integration/test-postgres-ci.mjs` | S4-P003-003 |
| P004 (M6) | Coordinator Offering History: `/coordinator/history` shows past semesters' Approved / Removed subjects and pick counts with "View students", within assigned scopes; read-only, frontend only | S3-P004-002 |
| P004 (M6) | Coordinator menu: removed the planned Data Quality and Decision Audit pages; `/coordinator/data-quality` and `/coordinator/audit` now show "Page not found"; every Overview quick link opens a built page | S3-P004-003 |
| Integration | Removed AI co-author trailers from `main` history (messages only; anyone with an older clone must reset `main` to `origin/main`) | S3-INT-001 |
| Integration | Fixed three timing races in the admin browser checks (`npm run test:ui:admin`); test tooling only | S3-INT-002 |


## Current integration boundaries

- Shared auth identity and role checks: apps/api/src/modules/auth and middleware/auth.ts.
- Private data must be scoped to the Clerk user ID returned by server authorization.
- P001 supplies ProfileReader and the academic profile setup form. Missing profile
  integration keeps academic access blocked.
- Frontend components: apps/web/src/features/auth.
- tools/auth/local supplies the shared local app and API dispatcher. P001/P002
  canonical overlays are detected when npm run dev/build/typecheck/test starts.
- Database foundation: the 26-entity baseline is applied and SQL-validated on the
  confirmed Neon development branch; see docs/database/README.md for evidence.

## Checks

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run build:local
npx.cmd playwright install chromium
npm.cmd run test:ui
```

With local servers running, `npm.cmd run test:init-http` exercises real HTTP body handling.
test:ui uses explicitly mocked Clerk/API responses. The five optional live database
tests require AUTH_TEST_DATABASE_URL and use temporary tables rather than persistent
test accounts.

The baseline passed a fresh npm ci, 47 unit tests, 11 mocked browser checks, lint,
typecheck and module/Vite builds. Five live Neon tests and ten real HTTP regressions
passed separately. The user also reported passing signup/domain, logout/sign-in,
privileged-page denial and account-idempotency checks. Peer review remains pending.

## Team documentation

- [Database foundation and execution gate](docs/database/README.md)
- [Paste-in P001/P002 routing integration](docs/integration-copy-paste.md)

- [Sprint 1 ownership and requirements](<docs/sprint1 (1).md>)
- [Mandatory implementation workflow](docs/implementationguide.md)
- [Shared theme guide](docs/themeguide.md)
- [Contributing](CONTRIBUTING.md)
- [Local setup](docs/p004-local.md)
- [Auth API, schema and integration handoff](docs/p004-auth-handoff.md)
- [P004 delivery summary](docs/p004-pr.md)
- [Change records](docs/changes)
