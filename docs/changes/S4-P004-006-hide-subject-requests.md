# S4-P004-006: Hide subject requests for now

- **Status:** MERGED and deployed to prod on 2026-12-03.
- **Owner decision (2026-12-03):** hide subject requests for both students and coordinators, and keep the code.

## What changed

- **Switch:** `apps/web/src/features/subject-requests/visibility.ts` sets `SUBJECT_REQUESTS_VISIBLE = false`.
- **Student:** the "Subject requests" menu item and the "Request a subject" link on Semester offerings are hidden.
- **Coordinator:** the Requests column, its dialog and the rows for subjects that only have requests are hidden on Forecasts.

## What stays

- The page route `/student/subject-requests`, the API (`/api/subject-requests`, `offering-decisions/:id/requests` and `/request-reply`) and migration 0019 with its data.
- Turning the switch back to `true` shows everything again.

## Tests

- The three coordinator checks for the visible feature became one check that it's hidden. To restore them, copy them from commit e27b414.
- The offerings check now asserts the link is hidden.
- The student page's own browser checks still run against the page.
