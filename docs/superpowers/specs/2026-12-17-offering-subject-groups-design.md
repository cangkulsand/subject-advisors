# Subject groups in semester offerings: design

- **Date:** 2026-12-17
- **Status:** approved by owner (2026-12-22). Ready for implementation plan; nothing here is built yet.
- **Source:** the UTMSPACE timetable `FC-Jadual-Kuliah-Semester-I-2627-DEGREE-261009_Complete.pdf` (Semester I 2026/2027, JB, PP and KL) and the owner's decisions of 17 and 22 December 2026.
- **Comes before:** the coordinator rule-based advice (`2026-12-09-coordinator-rule-advice-ui-design.md`), which must respect groups once both exist.

## 1. Why

UTMSPACE runs part-time classes on weekends. Each learning centre's timetable splits the semester's subjects into **Group 1, Group 2 and Group 3**. Every group has its own weekend slots, so subjects in the same group run at the same time and clash. Subjects in different groups never clash.

A student takes **at most one subject from each group**. With three groups, that is how a student can take three subjects with no clash. The coordinator decides which subject goes in which group, partly so one lecturer's subjects can share a slot (for example SECJ1013 Programming Technique I with its SCSE1013 twin).

Today the app has no groups. A student can pick any three approved subjects, even ones that would clash on the real timetable.

## 2. Goals

1. When a coordinator approves a subject, they put it in a group (or mark it as having no class).
2. Students see the approved subjects under their groups and can pick at most one per group. The server enforces this.
3. The coordinator sees, per group, whether it meets the rule **at least 1 core subject and at least 1 other subject**, as a warning.
4. Everything that suggests a set of subjects to a student (System advice, recommendations) never suggests two from the same group.

## 3. Non-goals

- Time slots, dates, lecturers, emails, phone numbers, mode (A to D, online or face-to-face) and equivalent codes from the PDF. The group is only a number.
- One grouping shared by all programmes at a centre (as in the PDF). Groups follow today's decision scope instead: **programme + learning centre + semester**. The SECJH coordinator groups only SECJH subjects.
- Grouping subjects automatically. The coordinator decides.
- Importing the PDF.

## 4. Anti-goals (a failure even if it technically works)

- **The core-plus-other rule blocks a coordinator from saving.** It is a warning only. Small centres such as PP may not have enough subjects to meet it.
- **Students are forced to pick a core subject.** The rule is for the coordinator's groups. A student may pick three electives, one from each group.
- **A student is offered or advised a clashing pair** without being told.

## 5. Decisions (owner, 17 & 22 December)

| Topic | Decision |
|---|---|
| Approach | **A:** the group is stored with the approval on the existing offering decision. (B, a separate groups table, and C, labels without enforcement, were not chosen.) |
| Scope | Per programme + learning centre + semester, the same as decisions today. |
| When | The coordinator chooses the group when approving. |
| Student rule | At most one subject per group. Any mix of categories is allowed. |
| Group rule | Each group should have at least 1 core subject and at least 1 other subject. Warning only. |
| Project and Industrial Training | They have no weekend class. The coordinator approves them with **No group (no class)**. |
| How Project and IT get approved | They already go through normal approval: since S3-P004-042 (28 November) the 8 project and industrial training subjects have `include_in_offering_forecast = true`, so the coordinator approves them like any subject, now with **No group**. Subjects still excluded from the forecast (such as UKQT3001) stay as they are: no decision, no group. The planner comment that says projects "cannot be approved" is out of date and should be corrected. |
| Semester limit | **Option 2:** no-group subjects still count towards the semester's maximum subjects and maximum credits. A student who takes Project I (max 3) has room for 2 grouped subjects. |
| Unresolved clash when selection closes | **Option 1 (22 December):** keep both picks and flag them as **Clash** on Student Picks and Student Registrations. The coordinator resolves it with the student; nothing is changed or removed automatically. |
| Time slots and lecturers | Out of scope. |

## 6. Design

### 6.1 Words

- **Group:** a number from 1 to the target semester's **maximum subjects** (`academic_semester.max_subjects`; normally 3). If an admin sets a semester to 2 subjects, it has 2 groups.
- **No group (no class):** an approved subject with no weekend class (Project I/II, Industrial Training and its report, or anything else the coordinator marks this way). It never clashes.
- **Not set:** an approved subject without a group. Only subjects approved before this change can be in this state (see 6.6).
- **Core:** a subject whose `curriculum_subject.subject_category` is `Core` (compared case-insensitively, ignoring spaces and underscores, as the curriculum credit check already does) in the programme's curriculum. The curriculum is the one the Forecast page already uses for its category column. Everything else is **other**, including `University Compulsory` and every elective category.

### 6.2 Data

Migration `0020_offering_groups.sql` (additive):

- `offering_decision.group_no smallint NULL`
  - `NULL`: not set (or the subject is not approved).
  - `0`: No group (no class).
  - `1` to `9`: the group.
  - Check: `group_no IS NULL OR group_no BETWEEN 0 AND 9`.
  - Check: a `REMOVED` row has `group_no IS NULL`.
- `offering_decision_audit.before_group smallint NULL` and `after_group smallint NULL`, so every approval and every move between groups is in the history. Older rows stay `NULL`.
- `offering_decision_audit` has `CHECK (before_status <> after_status)`, which would reject a move (Approved to Approved). Replace it with a check that accepts a status change **or** a group change. This changes a constraint on an append-only table, so the migration is not purely additive; existing rows are unaffected.
- No change to `semester_offering` (student picks). A pick's group is read from its subject's decision.

The upper bound (the semester's maximum subjects) is checked by the API, not the database, because an admin can change the maximum.

### 6.3 Coordinator: Offering Forecast

**Approve asks for the group.** Today's decision control (`DecisionToggle`: Approved / Not offered, also used by the advice panel) keeps its two buttons, but Approve opens a menu. Once approved, the button shows the group ("✓ Group 2 ▾") and its menu has the current group checked plus **Back to pending**. The subject requests dialog has no Approve button and stays as it is:

```
[Approve ▾]   Group 1
              Group 2
              Group 3
              No group (no class)
```

**Approved rows show their group** and can be moved while decisions are open:

```
SECJ2203 Software Engineering    Core    Approved · Group 2   [Move ▾]
SECJ3032 Project I               Core    Approved · No group  [Move ▾]
SECJ1013 Programming Technique I Core    Approved · Not set   [Set group ▾]
```

- A move is a decision change. It uses the same optimistic check as today, so a stale screen gets `DECISION_STALE`, and it writes an audit row with `before_group` and `after_group`.
- After a move, the toast also says how many students now have two picks in one group, for example "SECJ2203 moved to Group 1. 3 students now have a clash."
- Removing a subject clears its group (and removes picks, as today).

**Group summary** above the subjects table, one chip per group:

```
Group 1: 3 subjects · 1 core      Group 2: 2 subjects · 0 core ⚠      Group 3: empty ⚠      No group: 2
```

- A group with no core subject, no other subject, or no subjects at all shows a warning and a short reason in its tooltip (for example "Needs a core subject").
- Subjects marked **Not set** are counted in a separate chip with a warning: "2 approved subjects have no group".
- Nothing here blocks saving.

**Offering History** shows the group next to each approved subject. The history list shows moves ("Group 2 → Group 1").

### 6.4 Student: Semester offerings

Approved subjects are listed under their groups:

```
Group 1   (pick one)
  ( ) SECJ1013 Programming Technique I        Eligible
  ( ) SECR4483 Security Programming           Eligible
Group 2   (pick one)
  ( ) SECJ2203 Software Engineering           Eligible
Group 3   (pick one)
  ...
No class
  [ ] SECJ3032 Project I                      Eligible
```

- Picking a second subject in the same group replaces the first. Picking it again clears it.
- **No class** subjects are picked like today and never clash.
- The maximum subjects and maximum credits still apply to the total, no-group subjects included.
- **Not set** subjects are shown, without a pick control, with the line "Not ready yet." until the coordinator sets a group. A student who picked one before this change keeps the pick.
- **Clash after a move:** if a coordinator's move leaves a student with two picks in one group, the page shows both with "These now clash. Keep one." The student cannot save until only one is left in that group. Nothing is removed for them.

**Server rule** (in the save transaction in `apps/api/src/modules/offerings/repository.ts`, next to the existing limit check): reject with `409 PICK_GROUP_CLASH` when two picked subjects share a group number from 1 up, and with `409 OFFERING_NO_GROUP` when a newly added pick has no group set. Picks already saved on a Not set subject are allowed to stay.

### 6.5 Suggestions must respect groups

- **Student System advice** (`packages/shared/src/recommendations/offerings-advice.ts`): candidate sets that contain two subjects from the same group are skipped, like sets that split a corequisite pair today. "Select these" therefore never produces a clash.
- **Subject recommendations (UC11, UC12)**: combinations of approved subjects follow the same rule.
- **Coordinator rule-based advice** (not built yet): its spec must add the group to its Approve button. The rules themselves are unchanged.

### 6.6 Subjects approved before this change

Approved decisions already in the database get `group_no = NULL` (Not set). The coordinator sets each one from the Forecast page. No data is guessed.

### 6.7 Requirements and documents

- New requirements for the next SRS revision, written up as `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`:
  - **FR-H19 (UC23):** the coordinator puts each approved subject in a group (1 to the semester's maximum subjects) or No group, can move it while decisions are open, and sees a warning when a group lacks a core or an other subject.
  - **FR-C9 (UC08–UC10):** a student picks at most one subject per group; no-group subjects never clash; every limit still applies to the total.
- Update `docs/integration-copy-paste.md` (routes) and `docs/cachingguide.md` if response shapes change, and add a change note under `docs/changes/`.

## 7. Approaches considered

| | Approach | Trade-off | Chosen |
|---|---|---|---|
| A | Group number on `offering_decision` | Smallest change. Reuses decisions, audit, the selection window and locking. A group holds only a number. | **Yes** |
| B | Separate `offering_group` table linked to decisions | Room for time slots and labels later. More schema and UI for data nobody needs yet. | No |
| C | Show groups as labels, no enforcement | Cheapest, but students could still pick clashing subjects, which defeats the purpose. | No |

## 8. Left to the builder

- The exact menu component (extend the existing Action menu or the `DecisionToggle`) and chip styling, following `docs/themeguide.md` (typography and the readability guard).
- API field names (for example `group: number | 'NONE'` in the decide request) and how the forecast response carries the group and the group summary.
- If an admin lowers a semester's maximum subjects below a group already in use: show those subjects as "Group 4 (above the limit)" with the Not set warning, and treat them as Not set for new picks.
- Tests: shared rule tests (one per group, no-group, limits), repository tests for both 409s and the audit columns, migration test, coordinator and student browser checks including a phone width, and the readability guard.
- Whether the Student Registrations page shows each pick's group (nice to have).

## 9. Review outcomes (calls made after the builder check and Fable's UX review)

Mockup: `Subject groups: UI mockup` artifact (https://claude.ai/artifact/6MFAEk49z6PWtiTnegWfGy), built from the real Forecast and Semester offerings screens.

- **Bulk "Approve N pending" is removed**, because it cannot choose a group.
- **Ask before a move that affects students:** "Move SECJ2253 to Group 1? 14 students picked it. 3 will have a clash." (needs a dry-run count). The toast afterwards links to Student Picks.
- **Group summary:** tiles with the warning reason as visible text (not a tooltip). Empty groups are muted until the first subject is grouped. Rows get a Core / Elective pill. The toolbar gets "Sort: Group".
- **Not set at rollout:** the Forecast page and the coordinator Overview warn "N subjects need a group. Students can't pick them yet." Ship when no selection window is open if possible.
- **Max subjects lowered:** subjects in a group above the new maximum show as **Not set** (no "above the limit" wording), and the admin is warned when lowering.
- **Student page:** a grouped list (no wide table), one line "Pick one from each group. Same group, same class time.", native radios in a fieldset per group with a visible Clear button, checkboxes for No class. Picking in a group that already has a pick is a swap: the limit is checked on the net change.
- **Clash state:** a banner naming what moved, the group shown red with "These now clash. Keep one.", a "Keep this one" button on each, and Review disabled with the reason.
- **Stale page:** on `PICK_GROUP_CLASH` or `OFFERING_NO_GROUP` the page reloads offerings, keeps the draft and shows the clash.
- **System advice:** Not set subjects are left out of candidates; the group is shown next to each advised subject.
- **Phone:** a sticky bottom bar with the count and Review. The group menu renders outside the scrolling table so it is not clipped, with menu keyboard behaviour (arrow keys, Escape).
- **Review step, Student Picks and Offering History** show the group. History shows moves as "Group 2 → Group 1".
- **Unresolved clashes at close:** keep both picks and show a **Clash** badge on Student Picks and Student Registrations for the coordinator to follow up; nothing is removed or altered automatically.
