# S4-P004-048 — Projects & Industrial Training
2027-01-02 | Sprint 4 | P004 | UC20, UC23, UC24 · UC08–UC12 | APPROVED

## 1. Plan

Coordinators should be able to open **Projects & Industrial Training**, choose their programme and learning centre, and see who selected each subject. The system offers these subjects automatically. Students still choose and save their own subjects.

### Coordinator experience

- Place **Projects & Industrial Training** directly below **Subjects Offered** at `/coordinator/projects-training`. Reuse the blue programme, learning centre and semester header. Keep the selected scope when switching pages and include Refresh.
- Show one row per subject, with its code under the name. Use **Subject**, **Eligible**, **Registered** and **Status**. Display **Offered** once the approval exists. Omit group controls, capacity warnings, advice and approval buttons.
- **Eligible** uses the existing forecast count for this scope. Show 0 for a known zero and a dash if the estimate is unavailable. **Registered** counts distinct students with saved selections. Use the help text “Students who saved this subject in the portal. Official enrolment takes place in SMP.”
- Make the registered count a button that opens **Registered · [subject code]** during selection and after it closes. Include name, matric number and email where available, search, pagination and **Export to Excel**. Export all matching rows across pages to a real `.xlsx` file, preserving matric numbers as text and treating student values as text, never formulas. Disable export for an empty list.
- Keep **Student Registrations** as the student-by-student view of all saved selections. Retain existing offerings and audit entries in **Offering History**.

### Which subjects are offered

| Condition | Result |
| --- | --- |
| Curriculum subject marked **No weekend class**, included by the administrator and allowed in the target semester | Offer automatically even with zero eligible students. No minimum, capacity threshold or numbered group applies. |
| Administrator exclusion, semester restriction or subject outside the programme | No automatic approval. Reject new selections outside the student’s own curriculum and permitted semester. |
| Scheduled class | Keep the existing coordinator decision and Smart Groups workflow. |
| Existing valid no-class approval | Reuse it and preserve its history and saved selections. |
| Existing explicit **Not offered** decision or inconsistent group in an active term | Report the conflict before rollout. Preserve the decision and registrations until resolved. Never silently reopen or withdraw a subject. |
| Closed or historical semester | Read-only. Never regenerate historical decisions from today’s catalogue. |

Use `subject.has_scheduled_class = false`, independent of names and subject codes. Project I, Project II, Industrial Training and Industrial Training (Report) are examples. Deduplicate shared subjects across curriculum versions. Continue applying prerequisites, semester subject and credit limits and existing eligibility rules. Multiple **No class** selections may coexist without timetable clashes.

### Semester handling

The faculty coordinator manages only the next Normal semester. Follow the existing coordinator target, even when the student's next semester is Short. No semester switch, Short-only subjects, Short-semester approvals or changes to the student target selector. This supersedes the original two-semester proposal at the user's request.

### API contract

Reuse the authenticated forecast, decisions and subject pickers reads with their existing scope checks. Decisions and requests can include an optional `outsideNormalScope` flag to exclude saved Short-only subjects even when a forecast has no students. Return only scheduled subjects in coordinator recommendations and group review rows. Keep the full forecast for eligibility and the decision revision for stale-save checks. Manual changes and move previews for subjects without a scheduled class return HTTP 400 INVALID_REQUEST. Use the existing system decision and audit tables. Migration 0022 will reconcile active Normal scopes on configuration changes, with a read-only impact query for rollout. No new public endpoint.

### Implementation order

1. **Automatic approvals.** Add a database routine for automatic offerings. Build candidates from the scoped curriculum and semester rules even when the live forecast has no students. Write one `APPROVED` decision with `group_no = 0` (API `NONE`) per programme, centre, semester and subject. Use the existing unique key and a reserved system actor. Record the approval and its audit entry in the same transaction. Repeated or concurrent runs must produce one approval and one audit entry. Never create student selections.
2. **Activation and safeguards.** Run the routine when the target semester or selection window is configured and when an applicable scope, curriculum or subject setting changes. Include a dry run and one-time reconciliation for already configured, non-closed targets. Ensure it completes before opening selection, independent of a coordinator visit. Keep page reads and Advise me free of writes. If setup fails, report the affected scope and allow a safe retry. Only confirmed approvals can appear as Offered. Block manual approval, withdrawal and group assignment for automatic subjects on the server. Recheck exclusions at save time. If a setting would invalidate saved selections, surface the impact for an explicit resolution and preserve the picks.
3. **Student compatibility.** Verify `offerings/context.ts`, `offerings/repository.ts`, subject requests and `planning/repository.ts` against the same approved rows. Both the student list and transactional save currently require an approval. Check each student’s curriculum-specific semester rules where curriculum versions differ. Keep the existing **No class** label and selection window. Confirm advice and planning can use the subject without assigning a group.
4. **Coordinator separation.** In `ForecastsPage.tsx` and `CoordinatorOverview.tsx`, filter the combined forecast, saved decisions and requests before counting, filtering or paging. Remove the **No class** tile from the scheduled view. In `live-routes.ts`, `smart-groups.ts` and `RuleResults.tsx`, exclude automatic subjects from advice, comparison copies, group preview rows and review totals. Retain the full underlying eligibility data, student credit calculations and stale-save safeguards. Update the rule help to point to the new menu.
5. **Monitoring and export.** Register the page in `CoordinatorRoutes.tsx`. Reuse scoped decisions, pick counts and `SubjectPickersDialog.tsx`. The existing dialog shows matric number or email. Show both available fields on this screen. Verify the existing contact lookup and add only the missing data needed for authorised viewers. Check coordinator assignment on every read. Refresh counts and rosters together, discard stale responses on scope changes, and keep personal data out of persistent browser storage and logs. Use the shared toolbar, typography and mobile layouts. Load the Excel writer only on export.

### Verification and rollout

- Cover SECJH and SECRH, two centres, shared curriculum versions, no students, zero demand, missing records, exclusions, Short and Normal targets, repeated setup and concurrent saves. Reject cross-scope roster access and manual changes to automatic subjects.
- Open selection without visiting a coordinator page. Confirm a permitted student can save a project, a second no-class subject and a scheduled subject within limits. Test unmet prerequisites, excess credits and group clashes. Verify that saving or removing a pick changes exactly the matching roster and count after refresh.
- Compare forecast, Overview, advice and group review totals. Test a programme with only no-class subjects. Verify desktop and 375px layouts, keyboard focus, empty lists, missing email, retries, filtered multi-page export and spreadsheet safety.
- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:offerings`, `npm run test:db:offerings` on an isolated test database, `npm run test:ui:coordinator`, `npm run test:ui:offerings` and `npm run check:cloudflare`. Include readability guards and a transaction test for concurrent setup. Review the scoped diff independently. Update the FR-H19 and FR-C9 documentation to record automatic approval and the unchanged student limits.
- Before release, review a per-scope report of additions, existing approvals, conflicts and affected picks. Verify the deployment database and reconcile approved targets before enabling the new menu. Rollback disables automatic writes and restores the old navigation. Retain approvals, audit history and saved picks. No destructive rollback.

P004 owns the coordinator work. Coordinate student offering, planning and academic setup changes with their module owners. Reuse the existing decision schema where feasible. No new public write endpoint is planned. Supervisor assignments, placements and SMP integration are out of scope. Codex prepared this plan in place of the unavailable workflow model.

## 2. Implementation

The user confirmed that Short semesters are outside faculty coordinator responsibilities. Added the read-only ProjectsPage, a scoped navigation link, project roster refresh and filtered Excel download. The export uses inline text cells and a dynamically imported fflate module. Separated scheduled totals, advice and group previews from automatic subjects. Existing contacts, pickers and scope checks are reused.

Migration 0022 creates automatic group-zero approvals and audit rows for assigned next Normal scopes. It skips closed semesters, preserves existing decisions, runs again on setup changes and protects saved picks. A read-only `node tools/db/cli.mjs project-report --target <target-file>` preview lists additions, conflicts and registrations. The release uses the shared Neon development branch specified for the Cloudflare Worker. Student reads, save validation and planning enforce Normal availability per curriculum version. Students retain their existing target semester. The request form omits Short-only and automatic subjects that faculty cannot approve. The faculty history selector omits closed Short semesters while retaining the audit data. Coordinator rules and comparison exports omit the Short-only exception. The administrator reference retains the full rule catalogue.

## 3. Review

Codex completed implementation and independent Stage 3 review in place of the unavailable workflow models. Review found that manual approvals needed the same saved-registration safeguards as automatic approvals and that legacy groups could become incompatible after a class type change. Added scoped change validation and a shared availability check for listing, saving and planning. The independent recheck found both issues resolved. Removed the contradictory Short exception in coordinator help and comparison data. The product owner requested deployment on 2 January 2027.

- Type checking and lint passed. The main suite passed 2,446 tests with 70 environment-dependent skips. The offering suite passed 269 tests with 12 database tests run separately.
- All 12 student database tests passed on disposable PostgreSQL. The database harness also verified assigned and empty centres, distinct roster counts, a Short term before the next Normal term, legacy approvals, explicit removals, mixed curriculum versions, closed selection, concurrent replay and saved-registration protection. Static database review and 42 database tooling tests passed.
- All 111 coordinator and 85 student browser checks passed. Rechecked seven history scenarios after filtering the semester selector. Inspected the desktop and mobile rosters. Checked filtered multi-page Excel output, leading zeros, escaped text and absence of formulas.
- The Cloudflare dry run passed with the existing main bundle size warning. The export library loads separately. The checked-in OpenAPI document and local tests cover the API changes. Postman was unavailable for external consumer discovery.
- Release preview on the verified Neon development branch found only migration 0022 pending. Across two programmes and three centres, four approvals already exist and 20 are due to be added. No conflicting decisions or saved registrations were found in the 24 candidates. Verify the migration and repeat the report before deploying the Worker. Retain saved selections and history on rollback.

## 4. Changelog

2027-01-02 | Added | APPROVED | Projects & Industrial Training automatically offers eligible subjects without scheduled classes for the next Normal semester. Faculty coordinators can see and export saved registrations. Subjects Offered, advice and Smart Groups focus on scheduled classes. Migration 0022 is required for the approved release.
