# S4-P003-002 — Pathway "My plan" view (Study Plan on the Pathway page)

- **Status:** Implemented, uncommitted.
- **Date:** 2026-12-05
- **Sprint:** Sprint 4
- **Owner:** P003 / Harraz
- **Related UC / FR:** UC14–UC16
- **Branch / PR:** `p003-sprint4-pathway-plan-sync` / not created
- **Reviewer:** Pending

## 1. Plan

### Objective / problem

The Pathway page (`/student/pathway`) showed the curriculum's prerequisite map but nothing of the student's own Study Plan. A first iteration only annotated labels, which did not feel like the plan affects the pathway. This change adds a **"My plan" graph layout**: the same prerequisite graph, but subjects are laid out in semester rows taken from the student's current plan (saved what-ifs + browser-only "Subjects to take" limits), and the arrows are re-routed between those rows — a postponed subject and its arrows visibly move down.

### Scope and requirements

- In scope:
  - A segmented "Graph layout" control (Curriculum map / My plan), shown only in graph view when the plan loaded and the demo is off.
  - Semester rows: a "Done" row for completed prerequisites, one row per plan semester from the first to the last used (empty semesters stay visible as "No subjects"), and a "Can't be placed yet" row when needed.
  - "In this plan"/"Was" annotations on nodes, details and the accessible list; `is-changed` dashed outlines for moved subjects.
  - Mocked-browser checks and screenshots in light, dark and phone widths, plus a richer ~9-node review graph.
- Out of scope:
  - Planning-engine or shared planning policy changes, API/routes/contracts, database or migration changes, any writes from the Pathway page (it stays strictly read-only), and any change to the Curriculum map layout.

### Proposed implementation

- `apps/web/src/features/planning/plan-view.ts`: `planLoadsKey`, `readStoredLoads`, `planAnnotations` (each entry carries the shown plan's semester index) and `planRows` (the shown plan's semester labels in order).
- `apps/web/src/features/pathway/layout.ts`: `layoutPlannedNodes` places nodes on their semester rows (`depth = row`, `y = row × LEVEL_HEIGHT`), ordering them with the same barycenter and centring passes as `layoutNodes` (extracted into `orderLayersByBarycenter`, reused by both layouts so the Curriculum map is unchanged).
- `apps/web/src/features/pathway/TalentTree.tsx`: optional `plan` prop — row bands, a left label gutter, `data-row`/`data-row-label` hooks, edges drawn only when they point to a later row (same-semester co-requisites and backward links stay named in the details panel).
- `apps/web/src/features/pathway/PathwayPage.tsx`: non-blocking plan load, row building, the segmented control, the change note ("Showing your Study Plan changes." or "Your suggested Study Plan, by semester."), the list annotations and the "Not shown" count line.

## 2. Implementation

### What changed

- `plan-view.ts` exports `planLoadsKey(baselineVersion)`, `readStoredLoads(input)` (validation moved verbatim from `PlanningPage`), `planAnnotations(baseline, scenario)` and `planRows(plan)`; `PlanningPage` uses the shared helpers for all three storage usages. `planAnnotations` maps each shown-plan placement (failed attempts map to the retake semester) to `{ semester, semesterIndex, baselineSemester?, changed }`; replaced-away or unplaceable subjects report "Not in this plan" / "Can't be placed".
- `PathwayPage` creates a planning client (`useAccountApiBase` + `createPlanningClient`) and, in parallel with the graph load, runs `load` + `loadScenario` → `restoreChanges` → `readStoredLoads` → `planBaseline` → `withLoads` → `planScenario` (only when changes or loads exist) → `planAnnotations` + `planRows`. The effect aborts on unmount and re-runs on Retry; every failure (API error, outdated baseline, engine throw) silently leaves the plain graph with no layout toggle.
- Annotations are dropped for COMPLETED and EXEMPTED nodes (a stale or disagreeing plan never annotates a finished subject); the note and the " and Study Plan" footnote derive from the filtered map.
- **My plan rows:** row 0 "Done" holds completed/exempted subjects that feed a placed subject; other done subjects are counted under "Not shown". Each placed node sits on the row of its plan semester; empty semesters in between stay drawn with their label and "No subjects". Nodes the plan does not contain (unchosen electives, "Not in this plan") are not drawn and are counted: "Not shown: {a} other completed subjects, {b} subjects not in your plan (for example electives you haven't chosen). Switch to Curriculum map to see everything."
- `TalentTree` reuses zoom/fit/pan/selection/dimming/`is-changed`/NodeDetails unchanged; in plan mode the svg is labelled "Planned pathway by semester" and category panels are off. With no `plan` prop the component behaves exactly as before.
- The accessible list keeps its order and gains "In this plan: {semester}", "(was …)" and a "Changed in your plan" badge.

### Caveats

- "Subjects to take" limits live in the browser's localStorage (`subject-advisors:planning-loads:{baselineVersion}`), so they are only reflected on the Pathway page in the same browser; they are never sent to the API.
- The Pathway page performs GET requests only — no scenario saves, no localStorage writes.
- API, planning engine (`packages/shared/src/planning`) and database are unchanged.

## 3. Verification

- `npx vitest run apps/web/src/features/planning apps/web/src/features/pathway`: 3 files, 45 tests passed (new `planAnnotations`/`planRows`/`readStoredLoads` and `layoutPlannedNodes` cases included; all pre-existing layout tests unchanged).
- `npm run typecheck`: passed.
- `npm run lint`: passed, zero warnings.
- Mocked Edge harness (`PLAYWRIGHT_CHANNEL=msedge`): existing pathway checks pass (8/8); ten new checks pass — base-plan annotations without a change note, saved PLACE flags on graph and list, a stored limit postponement, graph rendering when `/api/planning/input` fails (no layout toggle), the My plan row layout with Done row and routed arrows, a changed subject moving to a later row, a limit-postponed subject doing the same, 375px fit, dark readability, and a fuller 9-node review graph. Pathway stays read-only (all requests GET).
- Full harness run: see counts in the handoff report.

### Screenshots (`PROGRESS_SHOTS=.wrangler/pathway-plan`)

- `.wrangler/pathway-plan/pathway-myplan-1440-base.png` — My plan, base plan (Done row + semester row).
- `.wrangler/pathway-plan/pathway-myplan-1440-changed.png` — moved subject on a later row, selected.
- `.wrangler/pathway-plan/pathway-myplan-375.png` — phone width.
- `.wrangler/pathway-plan/pathway-myplan-dark.png` — dark mode.
- `.wrangler/pathway-plan/pathway-myplan-1440-rich-base.png` and `pathway-myplan-1440-rich-changed.png` — a 9-node graph across ~8 semester rows before/after pushing the chain head later.
