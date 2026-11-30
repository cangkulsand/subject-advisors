# S3-P004-047: Study Plan, starting from Semester Offerings picks

- **Status:** merged to `main` and deployed to dev and prod on 2026-11-30. No migration.
- **Owner:** P004, at the owner's request. The planner is Harraz's module (M5), so this goes in his handover.

## Why

**SECJ3323 missing:** the owner, testing as a student, saved SECJ3323 Software Design and Architecture in Semester Offerings but still could not see it in the plan. The plan never read the student's picks. For an elective group it chose example subjects by how many later subjects they unlock and then by code.

**Owner requests (2026-11-30):**
- **Rename:** the menu "Graduation plan" becomes **Study Plan**.
- **Drag:** drag the whole card, except the Move… button.
- **Names:** change messages show subject names, not codes.
- **Postponed subjects:** listed inside the postpone area.
- **Next semester:** dimmed while there are no offerings yet.

## Changes

**Starting from picks:**
- **Server:** `planning/repository.ts` reads the student's `semester_offering` rows for the first planned semester (`picked`).
- **Planner:** `engine.ts` treats each pick that is still unpassed and in the curriculum as needed. It pins the pick to the first planned semester and gives it priority in its elective group, so SECJ3323 fills an Elective E1 slot.
- **What-ifs:** the student can still move a pick as a what-if.
- **Plan version:** `baseline-version.ts` includes the picks only when there are some, so plans without picks keep their version and saved what-ifs.

**Offerings not out yet:** the repository also reads whether the coordinator approved any subject for that semester (`offeringsReady`). If not, the next semester is dimmed and says "Offerings for <semester> aren't out yet. This semester is an estimate." Its subjects stay readable.

**Study Plan:** the new name is used in the menu, page label and links.

**Drag:** SortableJS has no handle any more. The whole card drags, and buttons and locked cards are filtered out.

**Change messages:** they use the subject name, for example "Postpone Software Design and Architecture one semester".

**Postponed subjects:** they are listed as chips inside the postpone area, each with an undo (×). The "Your changes" bar lists the other changes, and Reset still clears everything.

## Review

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | 2169 passed, 67 skipped |
| `npm run test:ui:integration` | 82 PASS (new: dimmed next semester; updated: whole-card drag, postpone chips, names) |

No separate whole-branch review was run.
