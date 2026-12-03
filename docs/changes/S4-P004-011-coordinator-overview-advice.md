# S4-P004-011: Coordinator Overview status cards, decide from AI advice, History filter

- **Status:** on branch `feat/coordinator-batch2`; not merged or deployed yet.
- **Owner request (2026-12-03):** "next", i.e. Batch 2 of the coordinator UI review.
  - The review's suggestion to replace the Not offered list with a filter tab was not done. The owner asked to keep that list on screen (S4-P004-010).

## What changed

**Overview** (`CoordinatorOverview.tsx`, new; replaces the static Overview in `CoordinatorRoutes.tsx`):
- One card per assigned programme and learning centre, showing the selection badge, the decision chips and a **Decide** link to that forecast.
- It is read live: the forecast and the decisions per scope, sharing `buildRows` and `StateBar` with the Forecast page.
- If the server forecasts a different semester from the context's, the card says "The semester changed. Open Decide to see it." instead of showing mixed counts.
- Retry reloads only the read that failed.
- The "Open workspace" launcher cards and the footnote are removed.

**AI advice** (`AdvicePanel.tsx`):
- Each advice item has the same Approved / Not offered buttons as the table, with the same save, withdraw-confirmation and busy behaviour.
- When a subject can't be decided there, its status pill is shown instead.
- Copy: no intro line; "Run: fills a class" → "Fills a class"; "Removed" → "Not offered".
- On phones the collapse button no longer wraps onto its own line.

**Offering History:** the shared toolbar, with a Decision filter (All / Approved / Not offered) and a search by code or name.

**Title:** "Class Offering Forecast" → "Offering Forecast", matching the menu.

## Tests

**Coordinator (80 checks).** New checks cover:
- the Overview cards and Decide link;
- the Overview with no assignment;
- the Overview when the semester has shifted;
- deciding from the AI advice;
- the History filter and search;
- the new title.

**Admin and integration.** Their Overview checks now expect the status cards and the context read.
- Admin 85, integration 83, `npm test` 2290.
- Lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found no critical issues. Fixed:
- Overview counts could mix two semesters;
- Retry refetched both reads;
- an advice item lost its status pill when it had no decision buttons.

Rulings:
- **Overview reads:** it makes two reads per assigned scope. That's fine for the usual one to three scopes. A summary endpoint is the fix if a coordinator ever has many centres.

Deferred minors:
- The Overview leaves out requested subjects (those are hidden for now).
- The same "Decision for X" group name appears in both the advice panel and the table.
- The decision buttons sit inside the advice live region.
- The card says "Decide" even when decisions are locked.
