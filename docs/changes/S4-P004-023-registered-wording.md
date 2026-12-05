# S4-P004-023: Coordinator wording "picked" becomes "registered" (hotfix)

- **Status:** On branch `hotfix/student-picks-registered`, not merged yet.
- **Owner request (2026-12-05):** "student picks change wording registered", then "use registered dr adilah command it..its ok this is just a project for subject".

## What changed (coordinator side only; routes, API and data unchanged)

- **Student Picks page:** the menu item and title are now "Student Registrations"; "Who registered what for next semester."; the tabs read All / Registered / Not registered; the column is "Registered" and the badge "Not registered".
- **Offering Forecast (after selection closes):** the column is "Registered"; its help reads "Students who registered this subject before selection closed." (the old "A pick is not a registration." is dropped); the button is "View students" (accessible name "View registered students for CODE", so it doesn't clash with the eligible-students button); the dialog is "Registered · CODE", with "Search students" and "No student registered this subject."; the withdraw messages say "registered it".
- **Offering History:** "Past decisions and registrations.", "Decisions and registrations" and the column "Registered by".
- **Unchanged:** the route `/coordinator/student-picks`, and the student pages' own wording ("Use these picks" and so on).

## Tests

- Coordinator checks updated to the new wording: 90 pass. Admin 88, `npm test` 2302; lint, typecheck and `check:cloudflare` pass.
