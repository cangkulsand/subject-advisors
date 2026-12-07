# S4-P004-025: Coordinators see subject requests again

- **Status:** MERGED to `main` and deployed to prod on 2026-12-07. Human peer review pending.
- **Owner request (2026-12-07):** "next is enable coordinator part of subject request".

## What changed

- `SUBJECT_REQUESTS_COORDINATOR_VISIBLE = true` (`apps/web/src/features/subject-requests/visibility.ts`). On Offering Forecast coordinators now see the S4-P004-004 feature again:
  - a **Requests** column in the Subjects table and the Not offered table;
  - request-only rows for subjects students asked for that are not in the forecast;
  - the **requests dialog** (students by priority, with decline, edit and undo while decisions are open; read-only after selection closes).
- Students keep their side (S4-P004-020). No API, data or migration change; requests already sent show up.

## Tests

- Coordinator browser tests: the "subject requests are hidden" check is replaced by the three S4-P004-004 checks restored from commit e27b414 (column, request-only row, dialog, decline and undo; read-only after close; phone fit).
- Two fixtures updated for current behaviour:
  - the column list now includes Requests;
  - the Registered count moved one column right;
  - the read-only check approves one subject, because a closed semester with no decisions now marks every subject not offered and hides the main table.
- Results: coordinator 92, integration 96, offerings 72, `npm test` 2337 (67 database tests skipped); lint and typecheck pass.
