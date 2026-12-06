# How the Class Offering Forecast Works

Prepared 21 Nov 2026 · Engine: `packages/shared/src/forecasting/engine/` (`demand.ts`, `forecast.ts`, `capacity.ts`, `policy.ts`), version `uc20-engine-1.1.0`

## In one sentence

The forecast doesn't guess who will register. For each subject it counts how many students in the snapshot could take it next semester, based on what they've already passed and the subject's prerequisites.

## Inputs

1. **A snapshot**: a frozen copy of the students in one programme and learning centre, with their subject records (completed, exempted, failed, in progress and so on). It's built from student data in the system, or from a CSV file.
2. **The curriculum**: its subjects, prerequisites, credit hours and whether each subject runs in Normal or Short semesters.
3. **The target semester**: the next semester, its type (Normal or Short) and its credit limit.

## Step 1: put each student in one bucket per subject

For every student and every subject in their curriculum, the engine asks these questions in order (`evaluateStudentSubject` in `demand.ts`):

| Question | If yes, the student counts as |
| --- | --- |
| Have they already passed it (Completed or Exempted)? | **Already passed** |
| Does the subject not run in this semester type? | **Not offered** |
| Have they clearly failed to meet a mandatory prerequisite? | **Prerequisite not met** |
| Is anything about their evidence unclear? | **Uncertain** |
| Otherwise | **Supported**, meaning eligible to take it |

Prerequisites can be a single subject, "all of" or "any of" a list, or a minimum number of credits earned. A CGPA rule is always treated as unknown, because the system doesn't hold CGPA.

## Step 2: unknown never counts as yes or no

Each check gives one of three answers: **yes**, **no** or **unknown**. A student becomes *uncertain* instead of eligible when:

- their history is unknown or partial (for example, a student with no academic records at all);
- some of their imported rows were rejected;
- a prerequisite is still in progress, or the subject they need isn't in the data;
- they're retaking the subject and the result isn't in yet;
- their cohort status isn't Active.

Uncertain students are **counted separately and never added to demand**. This is the core design rule: the forecast never inflates demand with guesses, and it never hides students it isn't sure about.

## Step 3: add up per subject

For each subject the engine totals the buckets. On the Forecast page:

- **Not taken yet** = students in the curriculum minus those who already passed.
- **Eligible to take** = the supported count. This is the potential demand.
- **Has uncertain students** filter = subjects where the uncertain count is above 0.

Each subject is labelled:

| Label | Meaning |
| --- | --- |
| Supported | No uncertain students |
| Preliminary | Some students are uncertain |
| Insufficient data | Nobody is eligible, but some students are uncertain |

## Step 4: split into sections (behind the scenes)

The engine also looks up a capacity rule for each subject. It checks a rule for that subject at that centre first, then the centre's default, then the global default.

It then splits the eligible count evenly into sections. For example, 95 students with a maximum of 40 per section gives 3 sections of 32, 32 and 31. Sections below the minimum or the break-even size are flagged, never cancelled.

It also counts **near-graduation** students: those with no more than 2 semesters' worth of credits left. This is information only and never changes demand.

## Step 5: the coordinator decides

The forecast is advice. The coordinator marks each subject Approved or Removed. Students can then pick only approved subjects while the selection window is open. After the window closes, the **Picked** column shows real demand next to the forecast.

## Lines for the demo

- "Eligible to take is potential demand: students who haven't passed the subject and meet its prerequisites. It isn't a registration count."
- "If we aren't sure about a student, we count them as uncertain and show them separately. We never guess."
- "The same snapshot always gives the same result. The snapshot is frozen, so a forecast can be checked later."

## Possible Q&A trap

The older SRS wording mentions "subjects needed by at least 30 eligible students". The engine has no fixed 30-student cutoff. It uses the capacity rule's minimum enrolment and only flags small sections. If someone asks, say the coordinator makes the final call.
