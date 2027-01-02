# SRS/SDD v2.9 amendment: Subject groups in semester offerings (2026-12-17)

- **Source decisions:** the product owner, 17 December 2026 (based on `FC-Jadual-Kuliah-Semester-I-2627-DEGREE-261009_Complete.pdf` and `docs/superpowers/specs/2026-12-17-offering-subject-groups-design.md`) and 22 December 2026 (unresolved clash handling Option 1, `"registered"` / `"Student Registrations"` coordinator wording, `Core` / `Elective` pills, Offering History audit history).
- **Target document:** next SRS/SDD revision after `UTMSPACE_SRS_SDD_v2.9 (17 Dec).docx`.
- **Status:** FR-H19 and FR-C9 built in Sprint 4 as `S4-P004-027`.

## Requirements

| Index | Functional requirement | Priority | Use case |
| --- | --- | --- | --- |
| FR-H19 | The system shall let a coordinator assign each approved scheduled class for a programme, learning centre, and next Normal semester to a timetable group (`Group 1` to the semester's `max_subjects`), move approved subjects between groups while decisions are open with a student clash impact confirmation, see non-blocking group composition and ungrouped warnings, and see unresolved student clashes flagged on Student Registrations and per-subject registered lists. | M | UC23 |
| FR-C9 | The system shall present approved next-semester subjects to students organised by their timetable groups, allow at most one subject to be picked from each numbered group while allowing multiple `No class` subjects within the semester's total subject and credit limits, block new picks for subjects whose group is not set, let students resolve clashes caused by a coordinator group move without losing their draft, and prevent System advice and subject recommendations from suggesting two subjects in the same numbered group. | M | UC08, UC09, UC10, UC11, UC12 |

**Rules (in force):**
- Groups are scoped per `(programme_id, learning_centre_id, semester_id)` and numbered `1` through `academic_semester.max_subjects` (capped at 9), plus `No group` (`group_no = 0`, displayed to students as `No class`) for subjects without a weekend class (e.g., Project I/II, Industrial Training).
- **2 January 2027 amendment (S4-P004-048, FR-H19 and FR-C9).** Faculty coordinators manage the next Normal semester. Short-only subjects are outside their offering, advice and group workflows. Students keep their existing next-semester target.
- The system offers subjects flagged `public.subject.has_scheduled_class = false` automatically for assigned programme and centre combinations, subject to administrator inclusion, curriculum rules and an unclosed selection window. It preserves explicit prior decisions and never registers a student automatically. Students may select only subjects permitted by their curriculum version.
- **Projects & Industrial Training** lists these subjects and their saved registrations. Coordinators can open the list and export matching students while selection is open or after it closes. Registration here means a saved portal selection. Official enrolment takes place in SMP.
- Two subjects in the same numbered group share a weekend class slot and clash. Subjects in different numbered groups, or in `No class`, never clash. `No class` subjects still count toward the semester's total subject and credit limits.
- Group composition warnings (`>= 1 Core` and `>= 1 non-Core`) and Admin Semesters warnings when lowering `max_subjects` below an existing approved group are informational and never block saving.
- Legacy or out-of-range approved rows (`group_no IS NULL` or `group_no > max_subjects`) behave as `Not set`: students cannot newly pick them (`409 OFFERING_NO_GROUP`), while any student who already saved a pick on one keeps it unless they remove it.
- Moving an approved subject between groups while selection is open keeps existing student picks; if a move creates a clash and a student does not resolve it before selection closes, both picks remain saved and are flagged with a `Clash` badge on Student Registrations and the per-subject Registered dialog (Option 1 — nothing is auto-removed).

## Traceability rows

| FR | Use case | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| FR-H19 | UC23 | P004 | M | Built in Sprint 4 (S4-P004-027) |
| FR-C9 | UC08–UC12 | P002 (built by P004) | M | Built in Sprint 4 (S4-P004-027) |

## Appendix B entry

- **Title:** Subject groups in semester offerings (17 & 22 December).
- **Where:** FR-H19, FR-C9; UC23, UC08–UC12; sprint plan Sprint 4 P002 and P004 cells; traceability; database extension `offering_decision.group_no`, `offering_decision_audit.before_group`, `offering_decision_audit.after_group` (migration `0020_offering_groups.sql`).
- **Previous:** coordinators approved a flat list of subjects per semester with no timetable grouping, allowing students and recommendation engines to pick or suggest subjects whose weekend classes ran at the same time.
- **Replacement:**
  - Coordinators pick `Group 1..N` when approving a scheduled class on Subjects Offered, see non-blocking Core/Elective balance tiles and `Not set` warnings, confirm student clash counts before moving registered subjects, and review unresolved `Clash` badges on Student Registrations and per-subject Registered dialogs (including after selection closes).
  - Students choose at most one subject per numbered group via grouped radio fieldsets (with `Clear`, net-change swap limit checks, red clash resolution with `"Keep this one"`, and draft-preserving reload on `409 PICK_GROUP_CLASH`/`409 OFFERING_NO_GROUP`) plus `No class` checkboxes counting toward total semester limits.
  - System advice and UC11/UC12 recommendations skip combinations with clashing numbered groups, exclude `Not set` subjects from offering-constrained candidates, and display each advised subject's group.
- **Reason and evidence:** product owner decisions of 17 and 22 December 2026 based on the UTMSPACE weekend timetable (`FC-Jadual-Kuliah-Semester-I-2627-DEGREE-261009_Complete.pdf`). Implemented as S4-P004-027.
