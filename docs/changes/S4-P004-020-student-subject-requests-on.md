# S4-P004-020: Students can request subjects again

- **Status:** On branch `feat/student-requests-on`, not merged yet.
- **Owner request (2026-12-05):** "enable student request subjct..but dont open the lectrer view".

## What changed

- **Switch split in two** (`apps/web/src/features/subject-requests/visibility.ts`):
  - `SUBJECT_REQUESTS_STUDENT_VISIBLE = true`: students see the "Subject requests" menu item (after Offerings) and the "Request a subject" link on Semester offerings.
  - `SUBJECT_REQUESTS_COORDINATOR_VISIBLE = false`: coordinators still see no Requests column, dialog or request-only rows on Offering Forecast (S4-P004-006 unchanged).
- No API, data or migration change. Requests students send are saved as before.

## Tests

- Offerings: the "is hidden" check now asserts the link shows and goes to `/student/subject-requests`.
- Integration: new check at 1440 and 375 that the menu item opens the page; the exact menu list includes it.
- Coordinator: the "subject requests are hidden" check still passes.
- Results: offerings 71, integration 85, coordinator 90, `npm test` 2302; lint, typecheck and `check:cloudflare` pass.
