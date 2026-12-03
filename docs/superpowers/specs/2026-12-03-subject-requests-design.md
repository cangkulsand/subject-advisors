# Subject requests (design)

- **Date:** 2026-12-03
- **Requirements (proposed numbers):**
  - **FR-C7** (P002 Idham, student part): "The system shall let a student, while subject selection is open, ask their coordinator to offer a subject from their curriculum that is not on the next semester's approved list, and see the coordinator's answer."
  - **FR-H18** (P004, coordinator part): "The system shall show coordinators the subject requests for each subject on Forecasts, and let them decline a subject's requests with a remark that the students see."
- **Built by:** P004, the student part for Idham's handover.
- **Status:** design, waiting for the owner's approval (builder check done; owner answers 2026-12-03 in §10).

## 1. Intent

The Semester offerings page shows only the subjects the coordinator approved for the student's programme and learning centre. A part-time student who needs a missing subject, for example to graduate or to repeat a failed one, can do nothing about it in the system today. This feature lets them ask for it, and gives the coordinator real demand to weigh when deciding what runs.

## 2. Goals, non-goals and anti-goals

**Goals**
- **Student:** a new **Subject requests** page, following the owner's design (an HTML mockup, 2026-12-03), with a **New Offering Request** form and a **My Subject Requests** table.
- **Coordinator:** a **Requests** count on Forecasts for each subject, and a dialog listing who asked and why, with a decline-with-remark action.

**Non-goals**
- No email or other notifications. The answer appears in My Subject Requests.
- No requests for semesters after the next one.
- No minimum class size, and no "High Demand" tag.
- No timetable or section data. "Timetable clash" is only a reason the student gives.
- No AI.

**Anti-goals**
- A request must never add a pick or change a decision.
- One student's name or reason must never reach another student. Students see only a count.
- Requests must not be accepted for a semester whose decisions are locked.

## 3. Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Store requests, plus one decline per subject. Accepted and Not offered come from the coordinator's existing decision. | The status can't drift from the decision, and there is a single approve control. A decline is per subject, not per student. |
| B | Store a status on each request, and give coordinators accept or decline per student | Per-student answers, but accepting would duplicate Approve and the two could disagree. |
| C | Count only: students ask, coordinators see a number, and there is no reply | Smallest build, but the owner's design has a status and remark table. |

The owner approved the request-plus-reply version, which the sketches show as A, on 2026-12-03.

## 4. Student part: Subject requests page (FR-C7, Idham)

**Where:** a new student menu item **Subject requests** (`/subject-requests`). Semester offerings gets the line "Need a subject that isn't listed? Request it." linking to it.

**Which semester:** requests are always for the **coordinator's target semester** (`coordinatorTargetSemester`), the next regular semester that coordinators open on Forecasts. Short semesters are skipped, because they are arranged outside the app. This can differ from the Semester offerings target when that one is a short semester.

**When:** sending and withdrawing are allowed only while that semester's selection is **OPEN** (`selectionPhase`). Outside that window the form is replaced by a message: not scheduled, not open yet (with the opening time) or closed. My Subject Requests is still shown.

**The form**, following the owner's design and restyled with the app's existing CSS (not Tailwind):
1. **Which subject do you need?** *(required)* A searchable list by code or name. It offers only subjects that meet all of these:
   - in the student's curriculum;
   - not shown as taken or exempted (the same rule as the offerings page);
   - shown for the target semester's type (`shownInOfferingSemester`);
   - can be offered: the subject's `includeInOfferingForecast` is on. Coordinators can't approve other subjects (`SUBJECT_EXCLUDED`), so a request for one would be stuck;
   - not approved in the student's scope. A subject the coordinator marked **Removed** can still be requested, because demand is how a coordinator gets asked to reconsider;
   - not already requested by this student for that semester.

   Once a subject is chosen:
   - **Demand line:** "*N* other students have already requested this subject for *semester*." It counts the same programme, learning centre and semester, and is hidden when N is 0. There is no "High Demand" tag.
   - **Prerequisite notice:** this is a warning only. If the offerings page's eligibility rule (`evaluateOfferingEligibility`) would not mark the subject Eligible, it shows "Prerequisite notice" with the unmet prerequisites. Sending is still allowed.
2. **Target semester:** shown as text ("For 2026/2027 – Semester 2"), not a dropdown. Only the next semester can be requested.
3. **Why do you need this subject?** *(required)* Five reasons, with stored codes and priority labels:

   | Code | Label | Tag |
   |---|---|---|
   | `GRADUATION` | Required for graduation this semester | Highest priority |
   | `REPEATING` | Failed / repeating subject | High priority |
   | `PREREQUISITE` | Prerequisite for next semester's subjects | |
   | `TIMETABLE` | Timetable clash with current available sections | |
   | `INTEREST` | Elective / personal interest | |
4. **Additional notes** *(optional)*, 500 characters at most.
- **Please note box:** "Submitting a request records your demand but does not guarantee the subject will be offered. Your coordinator decides based on demand and lecturer availability. Their answer appears in My Subject Requests below." The email claim and the "10+ students" claim from the mockup are removed (owner, 2026-12-03).
- **Buttons:** Clear and Submit request. Submit adds the row to My Subject Requests and resets the form.

**My Subject Requests:** a table with Subject, Target semester, Date requested, Status, Coordinator remark and an action column. A count badge shows "*N* requests".

| Status | When | Remark column |
|---|---|---|
| **Waiting** | Not approved (Pending or Removed), no decline, selection still open | Withdraw button while the window is open |
| **Accepted** | The subject is APPROVED in the request's scope | "Now on your Semester offerings list." |
| **Declined** | The coordinator declined the subject's requests and it is not approved | The coordinator's remark |
| **Not offered** | Selection has closed, the subject is not approved and there is no decline | |

Approval always wins: if a coordinator declines and later approves, the status is Accepted. Withdrawing deletes the request.

**View as Student** is read-only: the form and Withdraw are disabled, as saving picks already is.

## 5. Coordinator part: requests on Forecasts (FR-H18, P004)

- **Requests column:** the Subjects table and the Removed subjects list on `/coordinator/forecasts` get a **Requests** column for the selected scope (programme, centre and semester). Each cell shows the number as a button, like Picked, and 0 shows as a dash. A Help tip reads "Students who asked for this subject to be offered."
- **Subjects missing from the forecast:** a requested subject that is not in the live forecast gets a row (`inForecast: false`), the same way `buildRows` already adds decided subjects that aren't in the forecast. Its requests are then always visible.
- **Requests dialog** (like `SubjectPickersDialog`):
  - Lists each request: student name, matric number, reason with its priority tag, notes and date.
  - Sorted by priority (GRADUATION, REPEATING, then the rest), then oldest first.
  - Above the list, the current reply state:
    - no reply: a **Decline requests** action that needs a remark (1 to 300 characters);
    - declined: the remark, with **Edit remark** and **Undo decline**.
  - Decline actions are allowed only while decisions are editable (`editable`). After that the dialog is read-only.
- **Accepting is approving:** the existing Action menu (Approved) is the accept. Nothing new is needed, and every request for that subject becomes Accepted.
- **Who:** the same coordinator scope checks as the decision routes. SYSTEM_ADMIN viewing follows the existing rules for those routes.

## 6. Data (one migration, `0019_subject_requests.sql`)

- **`offering_request`:**
  - `request_id`
  - `student_id` → student_profile
  - `programme_id`, `learning_centre_id` and `semester_id` → the student's scope when sent
  - `subject_id`
  - `reason`, checked against the five codes
  - `notes` (`varchar(500)`, NULL allowed)
  - `created_at`
  - UNIQUE (`student_id`, `semester_id`, `subject_id`)
  - an index on the scope plus subject
- **`offering_request_reply`:**
  - `programme_id`, `learning_centre_id`, `semester_id`, `subject_id` (UNIQUE together)
  - `remark` (`varchar(300)`, not blank)
  - `replied_by`
  - `replied_at`
- **Grants:** `REVOKE ALL … FROM PUBLIC`, as in migration 0009.
- **The shared Neon database:** the migration is applied by the owner's normal migration step. Agents never touch the shared database.

The scope is stored on the request, so a student who later changes centre keeps their old request in the old scope. That is acceptable, because requests last one semester.

## 7. API

**Student** (STUDENT role, complete profile, scoped to the signed-in student):
- `GET /api/subject-requests`: returns
  - the window (target semester, status);
  - the requestable subjects, each with its prerequisite notice and the other-students count;
  - the student's requests, with their derived status and remark.
- `POST /api/subject-requests` `{ subjectId, reason, notes? }`: returns 201 with the request. Errors:
  - 409 `PICKS_NOT_OPEN` or `PICKS_CLOSED`;
  - 409 `ALREADY_REQUESTED`;
  - 400 when the subject is not requestable (not in the curriculum, taken, approved, excluded from offering, or the wrong semester type) or the reason or notes are invalid.
- `DELETE /api/subject-requests/:requestId`: allowed only for the student's own request, while it is Waiting and the window is open.

**Coordinator** (the decision routes' auth and scope):
- The decision set (`OfferingDecisionSet`) gains `requestCounts: Array<{ subjectId, requestCount }>` for the scope.
- `GET` the request list for a scope and subject, returning the rows plus the reply.
- `PUT` the reply `{ scope, subjectId, remark }`.
- `DELETE` the reply.
- The two writes return 409 `DECISIONS_LOCKED` when the set is not editable.
- The exact paths follow the existing coordinator decision routes (builder's call).

## 8. Tests

- **Shared rules:** which subjects are requestable, derived statuses (including approval beating decline, and Not offered after close), reason and notes validation.
- **API routes:**
  - window and role checks;
  - duplicate requests;
  - withdrawing someone else's request or a non-Waiting one;
  - decline while locked;
  - students never receiving other students' names.
- **Database tests:** the migration's constraints, with the explicit database test environment, skipped otherwise as today.
- **UI:**
  - offerings harness scenarios for the student page: open, closed, warning, statuses, View as Student;
  - a coordinator suite check for the Requests column and dialog, decline and undo, and the read-only state when locked;
  - phone width for both.

## 9. Left to the builder

- Exact coordinator route paths and file split.
- The student page's component layout and CSS, in the app's existing style.
- Menu order.
- The Help copy wording.

## 10. Decisions after the builder check (2026-12-03)

- **Owner:**
  - Requests target the coordinator's semester, the next regular one, not a short semester.
  - Removed subjects stay requestable, and their requests show Waiting until a decline, an approval or the close of selection.
- **P004's calls:**
  - Subjects excluded from offering are not requestable.
  - Requested subjects missing from the forecast get a Forecasts row.
