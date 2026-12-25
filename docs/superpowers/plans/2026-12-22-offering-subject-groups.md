# Subject Groups in Semester Offerings Implementation Plan (FR-H19, FR-C9)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let coordinators assign every approved offering subject to a weekend timetable group (`Group 1` .. `Group max_subjects`) or `No group (no class)`, warn on group composition (`>= 1 Core` and `>= 1 non-Core`) and `Not set` approvals, enforce at-most-one-subject-per-group on student picks and suggestions, and surface unresolved clashes safely across student and coordinator screens.

**Architecture:**
- **Approach A (approved):** store `group_no smallint NULL` (`NULL` = Not set / unapproved, `0` = No group, `1..9` = Group N) directly on `public.offering_decision`, plus `before_group` and `after_group` on `public.offering_decision_audit` via migration `0020_offering_groups.sql`. Student picks in `public.semester_offering` are unchanged and join their decision's group live.
- **Shared rules (`packages/shared/src/offerings/groups.ts`):** one pure module defines `OfferingGroup` (`number | 'NONE' | null`), `effectiveOfferingGroup(group, maxSubjects)` (treating groups above a lowered `max_subjects` as `null` / `Not set`), `Core` category matching (`credit-check.ts` normalisation), coordinator group-summary tile computation, student pick/swap net-limit validation, and clash detection.
- **Suggestions (`packages/shared/src/recommendations/`):** `offeringsAdviceRules` and `recommend` (UC11/UC12) exclude `Not set` subjects from offering-constrained candidates, reject any candidate combination containing two subjects in the same numbered group, and attach `group` to each `RecommendedSubject`.
- **Coordinator & Admin UI:** `ForecastsPage` replaces one-tap Approve and removes bulk `"Approve N pending"` in favour of a non-clipped portal group menu (`createPortal`), group summary tiles, `Not set` warning banner (also on `CoordinatorOverview`), `Core` / `Elective` row pills, `"Sort: Group"`, a dry-run move confirmation modal when students already picked the subject, and a post-move toast linking to Student Registrations (`/coordinator/student-picks`). `OfferingHistoryPage` shows groups and group moves; `StudentPicksPage` ("Student Registrations") and `SubjectPickersDialog` ("Registered · CODE") show groups and `Clash` badges; `SemestersPage` warns when lowering `max_subjects` below an existing approved group.
- **Student UI:** `OfferingsPage` replaces the wide horizontal table with accessible `<fieldset>` groups using native radios + `Clear`, checkboxes for `No class`, `"Not ready yet."` rows for `Not set`, net-change limit checks on group swaps, a red clash resolution state (`"Keep this one"`) with draft-preserving reload on `409 PICK_GROUP_CLASH` / `409 OFFERING_NO_GROUP`, a phone sticky bottom bar, and group badges on Review, Saved view, and System advice.

**Tech Stack:** TypeScript, Cloudflare Workers API, React 19 + Vite SPA, plain CSS with `apps/web/src/app/typography.css` and `--coord-*` / `--off-*` tokens, Neon PostgreSQL, Vitest (`npm test`, `npm run test:offerings`), Node DB tooling (`npm run db:review`, `npm run test:db-tooling`), Playwright suites (`PLAYWRIGHT_CHANNEL=chrome` on `test:ui:coordinator`, `test:ui:offerings`, `test:ui:admin`, `test:ui:integration`) with `tools/ui/readability.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-17-offering-subject-groups-design.md` (approved 2026-12-22, including §5 Decisions and §9 Review outcomes).
**Change Record:** `docs/changes/S4-P004-027-offering-subject-groups.md`.

---

## Global Constraints

- **Requirement & Change IDs:**
  - **FR-H19 (UC23, P004):** coordinator offering groups, group moves while decisions are open, dry-run move impact warning, group summary warnings (`>= 1 Core` and `>= 1 other`), `Not set` warnings, Offering History moves, Student Registrations `Clash` badges.
  - **FR-C9 (UC08–UC10, P002; built by P004 for integration):** student grouped offering selection, at-most-one-per-group server enforcement (`409 PICK_GROUP_CLASH`, `409 OFFERING_NO_GROUP`), `No class` subjects counting toward total subject/credit limits (Option 2), swap net-limit check, clash resolution UI, group-aware System advice & UC11/UC12 recommendations.
  - **Change ID:** `S4-P004-027`.
- **Anti-goals (must NEVER happen):**
  - Group composition rules (`>= 1 Core` and `>= 1 non-Core`, or empty group) **never block** a coordinator from saving. Warning only.
  - Students are **never forced** to pick a Core subject; any category mix across different groups (plus `No class`) is valid.
  - Unresolved clashes when selection closes are **never auto-deleted or altered** (Option 1, 22 Dec): both picks stay in `semester_offering` and show a **`Clash`** badge on Student Registrations (`/coordinator/student-picks`) and per-subject Registered lists (`SubjectPickersDialog`).
- **Group representation (`OfferingGroup`):**
  - Use `type OfferingGroup = number | 'NONE' | null` across TypeScript contracts and API JSON (`1..9` = Group N, `'NONE'` = DB `0` / No group, `null` = DB `NULL` / Not set). Never expose raw `0` in UI/shared business logic where falsy checks (`!group`) could confuse `0` with `null`.
  - Upper bound (`1 .. semester.maxSubjects`, max `9`) is enforced in the API, not SQL `CHECK`, because admins can edit `academic_semester.max_subjects`.
  - Whenever `group` is a number `> maxSubjects` (after an admin lowers `max_subjects`), `effectiveOfferingGroup(group, maxSubjects)` returns `null` (**Not set** — no `"above the limit"` wording, per §9).
- **Typography, Readability & Theme (`docs/themeguide.md`):**
  - All styles use `apps/web/src/app/typography.css` tokens (`--font-size-small` 12px minimum for pills/badges only, `--font-size-table-head` >= 13px, `--font-size-table` >= 14px, `--font-size-control` >= 14px, `--control-min-height` 44px, subject **name first** at `--font-size-subject-name` 15px and **code second** at `--font-size-subject-code` 13px muted).
  - Every new colour in `apps/web/src/features/coordinator/coordinator.css` MUST be declared inside the `/* coordinator colour tokens */ ... /* end coordinator colour tokens */` `:root` block; `tools/coordinator/test-ui.mjs` fails if any non-`#fff` hex literal appears outside that block.
  - Every data table with filtering, sorting or search continues using `apps/web/src/components/table-toolbar/TableToolbar.tsx`.
  - Every modal uses `DialogHead` (`apps/web/src/components/dialog/DialogHead.tsx`) with top-right `Close` (`×`).
  - `assertReadable(page, label)` from `tools/ui/readability.mjs` must pass at desktop and phone (`320px`, `375px`, `390px`) widths with zero horizontal page overflow.
- **Caching (`docs/cachingguide.md`):**
  - Bump the narrow UC08 browser snapshot marker in `apps/web/src/features/offerings/client.ts` from `'p002-context-v6-approved-offerings'` to `'p002-context-v7-offering-groups'` (rule 8).
  - Keep all coordinator decision, audit, move-impact, picker and student-registration endpoints `Cache-Control: no-store` and out of browser storage.
  - Keep `planningBaselineVersion` (`packages/shared/src/planning/baseline-version.ts`) unchanged when adding `offeringGroups` to `PlanningInput` so saved Study Plan scenario tokens do not invalidate.
- **Repository rules:**
  - Do not modify `db/schema-contract.json` (frozen 26-entity SRS v2.0 baseline). Register the 3 new columns on extension tables in `db/engineering-extensions.json`.
  - Preserve unrelated uncommitted files in the working tree (`AGENTS.md`, `docs/System Documents/*`, `docs/changes/S4-P004-026-*`, `docs/superpowers/*rule-advice*`, etc.).
  - Never touch the shared Neon database during automated tests; DB execution tests run only against explicit disposable/test targets.
  - No `Co-Authored-By` trailers on commits.

---

## Review Focus

1. **Audit CHECK constraint & optimistic concurrency on moves:** `0020_offering_groups.sql` must replace `offering_decision_audit_change_rule` (`before_status <> after_status`) with `CHECK (before_status <> after_status OR before_group IS DISTINCT FROM after_group)` so `APPROVED -> APPROVED` moves succeed while true no-ops still fail. In `decisions-repository.ts`, the advisory-locked stale check must compare **both** `status` (`expectedStatus`) and `group_no` (`expectedGroup`), raising `409 DECISION_STALE` if another coordinator moved the subject first.
2. **Existing saved picks on `Not set` subjects vs new picks:** Inside `apps/api/src/modules/offerings/repository.ts` (and `routes.ts`), a student PUT containing a subject whose effective group is `null` (`Not set`, including `group_no > max_subjects`) MUST succeed if that `curriculum_subject_id` is **already saved** in `semester_offering` for `(student_id, semester_id)`, and MUST fail with `409 OFFERING_NO_GROUP` if it is newly added.
3. **Swap net-change limit check & stale reload draft preservation:** Picking another radio in a group that already has a pick replaces the previous pick in that group before checking `maxSubjects` and `maxCredits` (so swapping a 3-credit subject for a 3-credit subject while at `3 / 3` subjects succeeds). On `409 PICK_GROUP_CLASH` or `409 OFFERING_NO_GROUP` during save, `OfferingsPage` must clear the 5-minute cache, reload fresh offerings, **keep the student's `draft`**, switch back to `'select'` mode, and highlight the clashing group.
4. **Non-clipped accessible group menu:** `DecisionToggle`'s group menu must render via `createPortal` outside `.admin-table-scroll` so overflow containers never clip it on desktop or phone, and support `ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`/`Space`, `Escape`, and `Tab` in both the Subjects table and `AdvicePanel`.
5. **AI number guard safety (`apps/api/src/modules/offerings/ai-advice.ts`):** Do not inject group numbers into `OfferingsAdviceAiInput` sent to Workers AI / OpenRouter; `mergeOfferingsAdvice` rejects AI notes quoting numbers outside subject facts. Keep `group` on `RecommendedSubject` for UI rendering only.

---

## Phased Overview

| Phase | Milestone | Primary Files | Key Verification |
| --- | --- | --- | --- |
| **Phase 1** | DB Migration, Schema Tooling & Shared Rules | `db/migrations/0020_offering_groups.sql`, `db/migrations/manifest.json`, `db/engineering-extensions.json`, `db/checks/026_offering_groups.sql`, `tools/db/*`, `packages/shared/src/**` | `npm run db:review`, `npm run test:db-tooling`, `npm test`, `npm run test:offerings` |
| **Phase 2** | API & Backend (Coordinator, Student, Admin, Planning) | `apps/api/src/modules/forecasting/*`, `apps/api/src/modules/offerings/*`, `apps/api/src/modules/admin/academic-repository*`, `apps/api/src/modules/planning/repository.ts` | `npm test`, `npm run test:offerings`, `npm run typecheck`, `npm run typecheck:offerings` |
| **Phase 3** | Coordinator & Admin Frontend UI | `apps/web/src/components/feedback/*`, `apps/web/src/features/coordinator/*`, `apps/web/src/features/admin/*`, `tools/coordinator/*`, `tools/admin/*` | `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:coordinator`, `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:admin` |
| **Phase 4** | Student Offerings, System Advice & Recommendations UI | `apps/web/src/features/offerings/*`, `apps/web/src/features/recommendations/RecommendationsPage.tsx`, `tools/offerings/*`, `tools/integration/test-ui.mjs` | `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:offerings`, `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:integration` |
| **Phase 5** | SRS Amendment, Docs, E2E Checks & Rollout | `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`, `docs/cachingguide.md`, `docs/integration-copy-paste.md`, `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`, `README.md`, `docs/changes/S4-P004-027-offering-subject-groups.md` | Full test, lint, typecheck, UI, DB review & `npm run check:cloudflare` |

---

## Phase 1: Database Migration, Schema Tooling & Shared Rules

### Task 1.1: Shared group rules, types, and contracts

**Files:**
- Create: `packages/shared/src/offerings/groups.ts`
- Test: `packages/shared/src/offerings/groups.test.ts`
- Modify:
  - `packages/shared/src/offerings/offerings.ts`
  - `packages/shared/src/forecasting/offering-decisions.ts`
  - `packages/shared/src/forecasting/student-picks.ts`
  - `packages/shared/src/forecasting/live.ts`
  - `packages/shared/src/forecasting/contracts.ts`
  - `packages/shared/src/planning/contracts.ts`
  - `packages/shared/src/admin/academic-setup.ts`

**Interfaces & Behaviour:**
- In `packages/shared/src/offerings/groups.ts`:
  - `export const MAX_OFFERING_GROUP = 9;`
  - `export type OfferingGroup = number | 'NONE' | null;` (`1..9` = numbered group, `'NONE'` = No group / no class, `null` = Not set or not approved)
  - `export function offeringGroupFromDb(groupNo: number | null | undefined): OfferingGroup` (`null/undefined -> null`, `0 -> 'NONE'`, integer `1..9 -> groupNo`, anything else throws `'Invalid offering group number'`)
  - `export function offeringGroupToDb(group: OfferingGroup): number | null` (`null -> null`, `'NONE' -> 0`, integer `1..9 -> group`)
  - `export function isValidAssignedGroup(group: unknown, maxSubjects: number): group is number | 'NONE'` (`group === 'NONE'` or integer `1 <= group <= Math.min(maxSubjects, MAX_OFFERING_GROUP)`)
  - `export function effectiveOfferingGroup(group: OfferingGroup | undefined, maxSubjects: number | null | undefined): OfferingGroup`
    - `undefined` or `null` -> `null`
    - `'NONE'` -> `'NONE'`
    - `typeof maxSubjects === 'number' && (group < 1 || group > Math.min(maxSubjects, MAX_OFFERING_GROUP))` -> `null` (treats groups above a lowered `max_subjects` as **Not set**, per design §9)
    - otherwise `group`
  - `export function isCoreSubjectCategory(category: string | null | undefined): boolean`
    - Normalises `(category ?? '').trim().toUpperCase().replace(/[\s_]+/g, '_') === 'CORE'` (exact match to `packages/shared/src/curriculum/credit-check.ts`). `University Compulsory`, `Elective E1`, `Industrial Training`, `null`, etc. return `false`.
  - `export function offeringGroupLabel(group: OfferingGroup, style?: 'coordinator' | 'student' | 'short'): string`
    - `number`: `style === 'short' ? 'G' + group : 'Group ' + group`
    - `'NONE'`: `style === 'student' ? 'No class' : 'No group'`
    - `null`: `'Not set'`
  - `export type GroupTileWarning = 'EMPTY' | 'NEEDS_CORE' | 'NEEDS_OTHER' | null;`
  - `export interface OfferingGroupTile { groupNo: number; total: number; coreCount: number; otherCount: number; warning: GroupTileWarning; warningText: string | null; muted: boolean }`
  - `export interface OfferingGroupSummary { tiles: OfferingGroupTile[]; noGroupCount: number; notSetCount: number; anyGrouped: boolean }`
  - `export function summarizeOfferingGroups(rows: ReadonlyArray<{ status: 'PENDING' | 'APPROVED' | 'REMOVED'; group: OfferingGroup; subjectCategory?: string | null }>, maxSubjects: number): OfferingGroupSummary`
    - Evaluates only `status === 'APPROVED'` rows using `effectiveOfferingGroup(row.group, maxSubjects)`.
    - `anyGrouped` is `true` when at least one approved row has effective group `1..groupCount` or `'NONE'`.
    - Creates `groupCount = Math.max(0, Math.min(maxSubjects, MAX_OFFERING_GROUP))` tiles:
      - `total === 0`: `warning: 'EMPTY'`, `warningText: 'Empty'`, `muted: !anyGrouped` (§9: empty groups are muted until the first subject is grouped).
      - `total > 0 && coreCount === 0`: `warning: 'NEEDS_CORE'`, `warningText: 'Needs a core subject'`, `muted: false`.
      - `total > 0 && otherCount === 0`: `warning: 'NEEDS_OTHER'`, `warningText: 'Needs an elective'`, `muted: false`.
      - `coreCount >= 1 && otherCount >= 1`: `warning: null`, `warningText: null`, `muted: false`.
  - `export function clashingGroups(items: ReadonlyArray<{ group: OfferingGroup }>): Set<number>`
    - Returns numbered groups `>= 1` that appear `>= 2` times in `items`. (`'NONE'` and `null` never clash.)
  - `export function applyStudentGroupPick(input: { draftIds: readonly string[]; targetId: string; action: 'pick' | 'clear' | 'keep'; subjectsById: ReadonlyMap<string, { creditHours: number; effectiveGroup: OfferingGroup }>; limits?: OfferingPickLimits }): { ok: true; nextDraft: string[] } | { ok: false; error: string }`
    - Handles radio pick/swap in numbered groups (`1..9`), `Clear` in a numbered group, `Keep this one` in a clashing group, and checkbox toggle in `'NONE'` (`No class`), checking `limits.maxSubjects` and `limits.maxCredits` on the **net resulting `nextDraft`** (returning `pickLimitMessage(limits)` when over).
  - `export function validateStudentGroupPicks(input: { pickedIds: readonly string[]; previouslySavedIds: readonly string[]; subjectsById: ReadonlyMap<string, { creditHours: number; effectiveGroup: OfferingGroup }>; limits?: OfferingPickLimits }): { ok: true } | { ok: false; code: 'OFFERING_NO_GROUP' | 'PICK_GROUP_CLASH' | 'PICK_LIMIT_EXCEEDED'; message: string }`
    - Checks `OFFERING_NO_GROUP` first (any picked subject with `effectiveGroup === null` not in `previouslySavedIds`), then `PICK_GROUP_CLASH` (two picked subjects sharing a numbered `effectiveGroup >= 1`), then `PICK_LIMIT_EXCEEDED` (total count or credits across all picked subjects).
  - `export function formatDecisionAuditChange(entry: { beforeStatus: 'PENDING' | 'APPROVED' | 'REMOVED'; afterStatus: 'PENDING' | 'APPROVED' | 'REMOVED'; beforeGroup?: OfferingGroup; afterGroup?: OfferingGroup }): string`
    - When `beforeStatus === 'APPROVED' && afterStatus === 'APPROVED'`: `'Group 2 → Group 1'` or `'Not set → Group 1'` or `'Group 1 → No group'`.
    - When `afterStatus === 'APPROVED'` (from `PENDING` or `REMOVED`) and `afterGroup !== undefined && afterGroup !== null`: `'Pending → Approved (Group 2)'` / `'Not offered → Approved (No group)'`.
    - When `beforeStatus === 'APPROVED'` (to `PENDING` or `REMOVED`) and `beforeGroup !== undefined && beforeGroup !== null`: `'Approved (Group 2) → Not offered'` / `'Approved (Group 2) → Pending'`.
    - Legacy rows (`beforeGroup == null && afterGroup == null`): `'Pending → Approved'`, `'Approved → Not offered'`, etc.
- Contract additions:
  - `packages/shared/src/offerings/offerings.ts`: `OfferingSubject` gains `group?: OfferingGroup`.
  - `packages/shared/src/forecasting/contracts.ts`: `ForecastSubjectOption` and `SemesterOption` gain optional `subjectCategory?: string | null` (on `ForecastSubjectOption`) and `maxSubjects?: number; maxCredits?: number` (on `SemesterOption`).
  - `packages/shared/src/forecasting/live.ts`: `LiveSubject` gains `subjectCategory?: string | null`.
  - `packages/shared/src/forecasting/offering-decisions.ts`:
    - `OfferingDecision` gains `group: OfferingGroup; subjectCategory?: string | null;`
    - `SubjectRequestCount` gains `subjectCategory?: string | null;`
    - `DecideOfferingRequest` gains `group?: OfferingGroup; expectedGroup?: OfferingGroup;`
    - `DecideOfferingResult` gains `beforeGroup: OfferingGroup; afterGroup: OfferingGroup; clashingStudents: number;`
    - `OfferingDecisionAuditEntry` gains `beforeGroup: OfferingGroup; afterGroup: OfferingGroup;`
    - `DecisionPicker` gains `clash?: boolean;`
    - New `export interface MoveImpact { scope: ForecastScope; subjectId: Int32Id; subjectCode: string; group: number | 'NONE'; pickedCount: number; clashingStudents: number }`.
  - `packages/shared/src/forecasting/student-picks.ts`: `StudentPick` gains `group?: OfferingGroup`. Add `export function hasGroupClash(row: StudentPicksRow): boolean`.
  - `packages/shared/src/planning/contracts.ts`: `PlanningInput` gains `offeringGroups?: Record<number, OfferingGroup>` (keyed by `curriculumSubjectId` for the first planned semester; omitted from `baseline-version.ts`).
  - `packages/shared/src/admin/academic-setup.ts`: `AcademicSemester` gains `highestApprovedGroup?: number | null`.

- [ ] **Step 1: Write failing unit tests** in `packages/shared/src/offerings/groups.test.ts` (and `student-picks.test.ts`):
  - DB conversion `0 <-> 'NONE'`, `1..9 <-> 1..9`, `null <-> null`, out-of-range throws;
  - `effectiveOfferingGroup`: `4` against `maxSubjects: 3` becomes `null` (`Not set`), `'NONE'` stays `'NONE'`, `3` stays `3`, `maxSubjects: 0` turns `1` into `null`;
  - `isCoreSubjectCategory`: `'Core'`, `'CORE'`, `' core '` -> `true`; `'University Compulsory'`, `'Elective E1'`, `'Programme Elective'`, `'Industrial Training'`, `null` -> `false`;
  - `summarizeOfferingGroups`: muted empty tiles when 0 subjects grouped; unmuted empty tile once 1 subject is grouped; `'Needs a core subject'`; `'Needs an elective'`; healthy tile when `>= 1` core and `>= 1` non-core; `noGroupCount` and `notSetCount` (including groups above `maxSubjects`);
  - `applyStudentGroupPick`: radio swap at `3/3` subjects with equal credits succeeds; radio swap from 3 credits to 4 credits over `maxCredits` returns limit error; `keep` in a clashing group drops the other pick in that group; `No class` checkbox counts toward total limits;
  - `validateStudentGroupPicks`: new pick on `Not set` -> `OFFERING_NO_GROUP`; previously saved pick on `Not set` -> allowed; two picks in Group 1 -> `PICK_GROUP_CLASH`; two picks in `'NONE'` -> allowed; total limit exceeded with `'NONE'` -> `PICK_LIMIT_EXCEEDED`;
  - `formatDecisionAuditChange`: `Group 2 → Group 1`, `Not set → Group 1`, legacy `Pending → Approved`.
- [ ] **Step 2: Run tests to verify failure:**
  - `node node_modules/vitest/vitest.mjs run packages/shared/src/offerings/groups.test.ts --config vitest.auth.config.ts`
  - `node node_modules/vitest/vitest.mjs run packages/shared/src/offerings/groups.test.ts --config vitest.offerings.config.ts --configLoader native`
- [ ] **Step 3: Implement** `packages/shared/src/offerings/groups.ts` and the contract type additions.
- [ ] **Step 4: Run tests and both typechecks:**
  - `npm run typecheck` and `npm run typecheck:offerings`
  - `node node_modules/vitest/vitest.mjs run packages/shared/src/offerings/groups.test.ts packages/shared/src/forecasting/student-picks.test.ts --config vitest.auth.config.ts`
  - `npm run test:offerings`
- [ ] **Step 5: Commit:** `feat(shared): subject group rules and offering contracts (S4-P004-027)`

---

### Task 1.2: Migration `0020_offering_groups.sql` and DB verification tooling

**Files:**
- Create: `db/migrations/0020_offering_groups.sql`
- Create: `db/checks/026_offering_groups.sql`
- Modify:
  - `db/migrations/manifest.json`
  - `db/engineering-extensions.json`
  - `tools/db/review.mjs`
  - `tools/db/cli.mjs`
  - `tools/admin/test-academic-database.mjs`
  - `tools/db/migrations.test.mjs`

**Exact SQL (`db/migrations/0020_offering_groups.sql` — runner owns transaction; no `BEGIN`/`COMMIT`):**
```sql
-- S4-P004-027 (FR-H19 / FR-C9): subject groups on coordinator offering decisions and decision audit.
-- group_no: NULL = Not set (or REMOVED), 0 = No group (no class), 1..9 = Group 1..9. Semester max_subjects bound is API-enforced.
ALTER TABLE public.offering_decision ADD COLUMN group_no smallint;
ALTER TABLE public.offering_decision ADD CONSTRAINT offering_decision_group_range_rule
  CHECK (group_no IS NULL OR group_no BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision ADD CONSTRAINT offering_decision_removed_group_rule
  CHECK (status = 'APPROVED' OR group_no IS NULL);

ALTER TABLE public.offering_decision_audit ADD COLUMN before_group smallint;
ALTER TABLE public.offering_decision_audit ADD COLUMN after_group smallint;
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_before_group_rule
  CHECK (before_group IS NULL OR before_group BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_after_group_rule
  CHECK (after_group IS NULL OR after_group BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_status_group_rule
  CHECK ((before_status = 'APPROVED' OR before_group IS NULL) AND (after_status = 'APPROVED' OR after_group IS NULL));
ALTER TABLE public.offering_decision_audit DROP CONSTRAINT offering_decision_audit_change_rule;
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_change_rule
  CHECK (before_status <> after_status OR before_group IS DISTINCT FROM after_group);
```

**Tooling details:**
- `db/migrations/manifest.json`: append version `"0020"`, file `"0020_offering_groups.sql"`, description `"Subject groups on offering_decision (group_no) and offering_decision_audit (before_group, after_group), allowing audited group moves"`.
- `db/engineering-extensions.json`: append `"migration": "0020"`, `"tables": []`, `"columns"` registering the 3 nullable `"smallint"` columns (`offering_decision.group_no`, `offering_decision_audit.before_group`, `offering_decision_audit.after_group`).
- `db/checks/026_offering_groups.sql`: verify `group_no`, `before_group`, `after_group` exist as nullable `smallint`, verify all 6 constraints (`offering_decision_group_range_rule`, `offering_decision_removed_group_rule`, `offering_decision_audit_before_group_rule`, `offering_decision_audit_after_group_rule`, `offering_decision_audit_status_group_rule`, `offering_decision_audit_change_rule`) exist and are validated (`convalidated`), verify `pg_get_constraintdef` of `offering_decision_audit_change_rule` includes `before_group IS DISTINCT FROM after_group`, and verify `PUBLIC` still has no privileges on `offering_decision` and `offering_decision_audit`.
- Register `'026_offering_groups.sql'` in `tools/db/review.mjs`, `tools/db/cli.mjs` (`verify` list), and `tools/admin/test-academic-database.mjs`. (`db/checks/005_multi_role_access.sql` table count stays `43` because no public tables are created.)
- Update `tools/db/migrations.test.mjs`:
  - Update expected canonical versions array at line 31 to include `'0020'`.
  - Update `review.engineeringExtensionColumns` assertions at lines 64, 77, and 255 from `26` to `29`.
  - Add unit tests verifying `0020` follows `0019`, drops only `offering_decision_audit_change_rule` (never tables, triggers or columns), contains no DML (`INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`), and registers `026_offering_groups.sql` across `cli.mjs`, `review.mjs`, and `test-academic-database.mjs`.

- [ ] **Step 1: Update `tools/db/migrations.test.mjs` with failing tests for `0020` and `026_offering_groups.sql`.**
- [ ] **Step 2: Run** `npm run test:db-tooling`. **Expected:** FAIL (`0020` missing).
- [ ] **Step 3: Create** `0020_offering_groups.sql` and `026_offering_groups.sql`, and update `manifest.json`, `engineering-extensions.json`, `review.mjs`, `cli.mjs`, and `test-academic-database.mjs`.
- [ ] **Step 4: Run** `npm run db:review`, `npm run test:db-tooling`, and `npm run lint:db`. **Expected:** all PASS (`staticReview: "PASS"`, `domainTables: 26`, `engineeringExtensionColumns: 29`).
- [ ] **Step 5: Commit:** `feat(db): migration 0020 offering subject groups and audit move constraint (S4-P004-027)`

---

### Task 1.3: Group-aware recommendations (UC11/UC12) and student System advice

**Files:**
- Modify:
  - `packages/shared/src/recommendations/recommend.ts`
  - `packages/shared/src/recommendations/offerings-advice.ts`
- Test:
  - `packages/shared/src/recommendations/recommend.test.ts`
  - `packages/shared/src/recommendations/offerings-advice.test.ts`

**Interfaces & Behaviour:**
- `RecommendedSubject` in `recommend.ts` gains optional `group?: OfferingGroup`.
- In `recommend(input, options)`:
  - Read `const groups = input.offeringGroups;` (mapping `curriculumSubjectId -> effectiveGroup`).
  - Candidate filtering: when `groups` is provided and `input.approvedFirst !== null`, exclude any candidate `s` where `groups[s.curriculumSubjectId] === null` (`Not set` subjects cannot be picked, per §9).
  - Combination filtering: when `groups` is provided, skip any combination containing two subjects whose `groups[curriculumSubjectId]` is the **same positive number** (`>= 1`). Two `'NONE'` (`No class`) subjects in one combination remain allowed, and total `maxSubjects` / `maxCredits` still apply to the whole combination.
  - Populate ` ...(groups && s.curriculumSubjectId in groups ? { group: groups[s.curriculumSubjectId] } : {})` on each `RecommendedSubject` in `best` and `alternatives`.
- In `offeringsAdviceRules(input)` (`offerings-advice.ts`):
  - Exclude any subject with `subject.group === null` (`Not set`) from `advisable` (and from `alsoPossible`, so `Not set` subjects are never suggested before the coordinator groups them, per §9).
  - Build `offeringGroups: Record<number, OfferingGroup>` from `input.subjects` (for subjects where `subject.group !== undefined`; legacy test fixtures omitting `subject.group` leave `offeringGroups` undefined for those entries so existing non-group tests pass unchanged).
  - Pass `offeringGroups` into `recommend({ ...input.planning, offeringGroups, ... }, { accept })`.
- **Important (`Review Focus 5`):** Do NOT modify `OfferingsAdviceAiInput` in `apps/api/src/modules/offerings/ai-advice.ts`; keep group numbers out of the LLM prompt so `onlyAllowed` number validation never trips.

- [ ] **Step 1: Write failing tests** in `recommend.test.ts` and `offerings-advice.test.ts`:
  - `recommend` skips a pair of approved subjects in `Group 1` and picks the best non-clashing combination across `Group 1` + `Group 2`;
  - `recommend` allows two `'NONE'` (`No class`) subjects together within `maxSubjects` / `maxCredits`;
  - `recommend` attaches `group` to each `RecommendedSubject` in `best` and `alternatives`;
  - `offeringsAdviceRules` excludes `group: null` (`Not set`) subjects from `advisable` and `alsoPossible`;
  - `offeringsAdviceRules` never returns two subjects from the same numbered group, and returns `NO_CANDIDATES` / single-subject best set appropriately when all eligible subjects share `Group 1`.
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run packages/shared/src/recommendations --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** the changes in `recommend.ts` and `offerings-advice.ts`.
- [ ] **Step 4: Run** `node node_modules/vitest/vitest.mjs run packages/shared/src/recommendations --config vitest.auth.config.ts`. **Expected:** PASS (all existing and new tests green).
- [ ] **Step 5: Commit:** `feat(shared): enforce offering groups in System advice and UC11/UC12 recommendations (S4-P004-027)`

---

## Phase 2: API & Backend (Coordinator, Student, Admin, Planning)

### Task 2.1: Coordinator forecasting & offering-decisions API

**Files:**
- Modify:
  - `apps/api/src/modules/forecasting/repository.ts`
  - `apps/api/src/modules/forecasting/runs-repository.ts`
  - `apps/api/src/modules/forecasting/validation.ts` (if `CatalogueSubject` type lives here)
  - `apps/api/src/modules/forecasting/live-routes.ts`
  - `apps/api/src/modules/forecasting/decisions-contracts.ts`
  - `apps/api/src/modules/forecasting/decisions-repository.ts`
  - `apps/api/src/modules/forecasting/decisions-routes.ts`
  - `apps/api/src/modules/forecasting/decisions-testing.ts`
- Test:
  - `apps/api/src/modules/forecasting/decisions-repository.test.ts`
  - `apps/api/src/modules/forecasting/decisions-routes.test.ts`
  - `apps/api/src/modules/forecasting/live-routes.test.ts`
  - `apps/api/src/modules/forecasting/repository.database.test.ts`

**Interfaces & Behaviour:**
1. **Semester limits & `Core` category resolution on Forecast:**
   - In `apps/api/src/modules/forecasting/repository.ts`:
     - `semesters()` also selects `max_subjects, max_credits` from `public.academic_semester` onto `SemesterOption` (`maxSubjects`, `maxCredits`), so `resolveSemesterWindow` automatically includes `maxSubjects` and `maxCredits` on `OfferingDecisionSet.semester`!
     - `catalogue(programmeId)` also selects `c.status` on `public.curriculum` and `cs.subject_category` on `public.curriculum_subject`. Add helper `programmeSubjectCategories(catalogue)` that resolves each `subjectId`'s `subject_category` from the programme's latest active curriculum (`coalesce(upper(status),'ACTIVE') = 'ACTIVE'` first, then `effectiveYear DESC NULLS LAST`, then `curriculumId DESC`).
   - In `apps/api/src/modules/forecasting/runs-repository.ts` & `live-routes.ts`:
     - `catalogueInputs` selects `cs.subject_category` onto `ForecastSubjectOption.subjectCategory` (and `c.effective_year, c.status`), and `liveSubjectsOf(request)` sets `subjectCategory` on every `LiveSubject` using the latest active curriculum in `request.curricula`.
   - In `decisions-repository.ts` (`get` and `requestCounts`):
     - Include a `LEFT JOIN LATERAL` reading `cs.subject_category` from `public.curriculum_subject cs JOIN public.curriculum c ON c.curriculum_id = cs.curriculum_id WHERE c.programme_id = $1::integer AND cs.subject_id = s.subject_id ORDER BY (coalesce(upper(c.status),'ACTIVE') = 'ACTIVE') DESC, c.effective_year DESC NULLS LAST, c.curriculum_id DESC LIMIT 1` so decision-only and request-only rows outside the live forecast also carry `subjectCategory`!
2. **Decisions read, write, move concurrency, audit & clash counts (`decisions-repository.ts`, `decisions-routes.ts`):**
   - `decisions.get(scope)`: selects `d.group_no` and maps `group: offeringGroupFromDb(row.group_no)`.
   - `decisions.listAudit(scope, ...)`: selects `a.before_group, a.after_group` and maps `beforeGroup`, `afterGroup`.
   - `decisions.moveImpact(scope, subjectId, groupNo)` (`groupNo: number`, `0..9`):
     - Single read-only SQL query returning `{ pickedCount: number; clashingStudents: number }`:
       - `pickedCount`: students in `PICKS_FROM` who picked `cs.subject_id = $4::integer`.
       - `clashingStudents`: when `$5::smallint = 0`, `0`; otherwise count of distinct `o.student_id` in `PICKS_FROM` (`cs.subject_id = $4::integer`) who ALSO have another row `o2` in `semester_offering` for `$3::integer` on `cs2.curriculum_id = p.curriculum_id AND cs2.subject_id <> $4::integer` joined to `offering_decision d2` (`d2.programme_id = $1 AND d2.learning_centre_id = $2 AND d2.semester_id = $3 AND d2.subject_id = cs2.subject_id AND d2.status = 'APPROVED' AND d2.group_no = $5::smallint`).
   - `GET /api/coordinator/offering-decisions/:subjectId/move-impact?programmeId&learningCentreId&targetSemesterId&group=<1..9|NONE>`:
     - Extend `DECISION_ROUTE` regex to match `move-impact`.
     - Enforce `requireScope`, `onlyParameters(..., ['programmeId', 'learningCentreId', 'targetSemesterId', 'group'])`, `resolveSemesterWindow` (validate `group` is `'NONE'` or integer `1 .. window.semester.maxSubjects`), and `catalogueSubject`. Return `authJson({ data: MoveImpact })` (`Cache-Control: no-store`).
   - `POST /api/coordinator/offering-decisions` (`decide`):
     - Parse `group` and `expectedGroup` in `parseDecision`:
       - When `status === 'APPROVED'`: `group` is required and must satisfy `isValidAssignedGroup(group, window.semester.maxSubjects ?? 9)` (`'NONE'` or `1..maxSubjects`; `null` or `> maxSubjects` returns `400 INVALID_REQUEST`).
       - When `status === 'PENDING' | 'REMOVED'`: `group` must be `null` (or omitted -> normalised to `null`).
       - When `expectedStatus === 'APPROVED'`: `expectedGroup` must be `'NONE'`, `1..9`, or `null` (`Not set`). When `expectedStatus !== 'APPROVED'`, `expectedGroup` must be `null` (or omitted -> `null`).
     - Optimistic concurrency guard inside `decisions.decide` transaction (`Review Focus 1`):
       - Under `pg_advisory_xact_lock`, select `cur.status` and `cur.group_no` from `offering_decision`; abort with `DECISION_GUARD_STALE` (`409 DECISION_STALE`) unless `cur.status = $5::text AND cur.group_no IS NOT DISTINCT FROM $6::smallint`!
       - Note: if `maxSubjects` was lowered so stored `group_no` is e.g. `4` (`effectiveOfferingGroup` = `null`), allow `expectedGroup === null` to match either `cur.group_no IS NULL` OR `cur.group_no > $maxSubjects::smallint` so the coordinator can cleanly assign a valid group to a subject whose old group exceeded the lowered limit!
     - Write & audit inside `decisions.decide`:
       - `status === 'PENDING'`: `DELETE FROM public.offering_decision ...`
       - `status === 'APPROVED' | 'REMOVED'`: `INSERT ... (..., status, group_no, decided_by) VALUES (..., $5::text, $6::smallint, $7::text) ON CONFLICT ... DO UPDATE SET status = EXCLUDED.status, group_no = EXCLUDED.group_no, decided_by = EXCLUDED.decided_by, decided_at = now()`.
       - Leaving `APPROVED` (`expectedStatus === 'APPROVED' && status !== 'APPROVED'`): existing CTE withdraws picks into `offering_pick_withdrawal` and writes `before_group, after_group` (`NULL`), returning `affected_picks` and `0 AS clashing_students`.
       - Staying `APPROVED` (group move) or entering `APPROVED`: keeps all student picks intact, writes `offering_decision_audit` with `before_status, after_status, before_group, after_group, affected_picks = 0`, and computes `clashing_students` in the same transaction (`0` unless `after_group >= 1`).
     - Idempotent retry in `decisions-routes.ts`: skip DB write only when `input.status === input.expectedStatus && input.group === input.expectedGroup`.
3. **Student Registrations & Pickers clash metadata (`decisions-repository.ts`):**
   - `studentPicks(scope)`: `LEFT JOIN public.offering_decision d` on `(programme_id, learning_centre_id, semester_id, subject_id) AND d.status = 'APPROVED'`, attaching `group: effectiveOfferingGroup(offeringGroupFromDb(row.group_no), maxSubjects)` to each `StudentPick`.
   - `pickers(scope, subjectId)`: also compute `clash: boolean` on each `PickerRow` (true when thesubject's effective group is `1..maxSubjects` and that student also picked at least one other approved subject in the same scope with the same `d2.group_no`).

- [ ] **Step 1: Write failing unit tests** in `decisions-routes.test.ts`, `decisions-repository.test.ts`, `live-routes.test.ts`, and DB cases in `repository.database.test.ts`:
  - `POST offering-decisions` with `APPROVED` and missing/`null` group or `group > maxSubjects` returns `400`;
  - `POST offering-decisions` approves with `group: 2` and `group: 'NONE'`, and moves `Group 2 -> Group 1` keeping picks intact and returning `clashingStudents`;
  - stale move (`expectedGroup: 2` when stored is `1`) returns `409 DECISION_STALE`;
  - subject whose stored `group_no` is `4` after `maxSubjects` was lowered to `3` can be re-grouped from `expectedGroup: null`;
  - removing an approved subject clears `group_no` to `NULL`, withdraws picks, and records `beforeGroup: 2, afterGroup: null`;
  - `GET offering-decisions/:id/move-impact` enforces `requireScope` (403 on unassigned scope) and returns `{ pickedCount, clashingStudents }`;
  - `GET offering-decisions/students` and `/:id/pickers` include normalised `group` and `clash` flags;
  - `LiveSubject`, `OfferingDecision`, and `SubjectRequestCount` carry `subjectCategory`.
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run apps/api/src/modules/forecasting --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** the forecasting repository, routes, contracts, and test fakes (`decisions-testing.ts`).
- [ ] **Step 4: Run** `node node_modules/vitest/vitest.mjs run apps/api/src/modules/forecasting --config vitest.auth.config.ts`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(api): coordinator offering groups, move impact, audit and clash counts (FR-H19, S4-P004-027)`

---

### Task 2.2: Student semester-offerings API (`409 PICK_GROUP_CLASH` & `409 OFFERING_NO_GROUP`)

**Files:**
- Modify:
  - `apps/api/src/modules/offerings/messages.ts`
  - `apps/api/src/modules/offerings/context.ts`
  - `apps/api/src/modules/offerings/repository.ts`
  - `apps/api/src/modules/offerings/routes.ts`
- Test:
  - `apps/api/src/modules/offerings/context.test.ts`
  - `apps/api/src/modules/offerings/repository.test.ts`
  - `apps/api/src/modules/offerings/routes.test.ts`
  - `apps/api/src/modules/offerings/database.test.ts`

**Interfaces & Behaviour:**
- `apps/api/src/modules/offerings/messages.ts`:
  - `export const PICK_GROUP_CLASH_MESSAGE = 'You can pick at most one subject from each group.';`
  - `export const OFFERING_NO_GROUP_MESSAGE = 'A subject you picked does not have a group yet. Reload offerings.';`
- `apps/api/src/modules/offerings/context.ts`:
  - Update the `offering_decision` query (`line 98`) to `SELECT d.subject_id, d.group_no FROM offering_decision d WHERE d.status = 'APPROVED' ...`.
  - Map `approvedGroups = new Map(approvedRows.map(row => [offeringId(row.subject_id), effectiveOfferingGroup(offeringGroupFromDb(row.group_no == null ? null : Number(row.group_no)), limits?.maxSubjects)]))`.
  - Attach `group: approvedGroups.get(subject.subjectId)` to every approved `OfferingSubject` in `subjects` (leaving `prerequisiteCatalogue` without `group`).
- `apps/api/src/modules/offerings/repository.ts` (`replace` transaction — `Review Focus 2`):
  - Select `d.group_no` in the `FOR SHARE OF d` query (`line 82`).
  - Also query the student's existing saved rows for `(scope.studentId, input.semesterId)` inside the same transaction (`SELECT curriculum_subject_id FROM semester_offering WHERE student_id = $1 AND semester_id = $2`). (`student_profile` is already `FOR UPDATE` locked at line 42, serialising concurrent saves by the same student.)
  - Run `validateStudentGroupPicks`:
    - Note for legacy mock unit tests where `row.group_no === undefined` (not `null` — real Postgres always returns `null` or `number` for selected columns): treat `row.group_no === undefined` as `'NONE'` so pre-existing mock tests that omit `group_no` keep working, while `row.group_no === null` or `> maxSubjects` is strictly `effectiveGroup: null` (`Not set`)!
    - Reject newly added `Not set` picks with `new AuthError(409, 'OFFERING_NO_GROUP', OFFERING_NO_GROUP_MESSAGE)`.
    - Allow previously saved `Not set` picks to remain!
    - Reject two picks sharing a numbered `effectiveGroup >= 1` with `new AuthError(409, 'PICK_GROUP_CLASH', PICK_GROUP_CLASH_MESSAGE)`.
    - Reject total count/credits over `maxSubjects` / `maxCredits` with `new AuthError(409, 'PICK_LIMIT_EXCEEDED', ...)`.
- `apps/api/src/modules/offerings/routes.ts` (`PUT /api/semester-offerings`):
  - Before calling `deps.repository.replace(scope, input)`, if any picked subject in `offered` has `subject.group !== undefined`:
    - Read `previouslySavedIds` via `await deps.repository.read(scope, requested)` **only when** at least one picked subject has `subject.group === null` (zero extra query in the normal case!).
    - Run `validateStudentGroupPicks` and throw `AuthError(409, result.code, result.message)` on failure, before the eligibility loop (and `repository.replace` re-verifies atomically inside the DB transaction).

- [ ] **Step 1: Write failing tests** in `context.test.ts`, `repository.test.ts`, `routes.test.ts`, and `database.test.ts`:
  - `contextFor` attaches `group: 1`, `group: 'NONE'`, `group: null`, and normalises `group_no = 4` to `group: null` when `max_subjects = 3`;
  - `PUT` with two subjects in `Group 1` returns `409 PICK_GROUP_CLASH` (both route level and repository transaction level);
  - `PUT` adding a `group: null` subject returns `409 OFFERING_NO_GROUP`;
  - `PUT` keeping an already-saved `group: null` subject while adding a `Group 1` subject succeeds (`200`);
  - `PUT` with two `'NONE'` (`No class`) subjects + one `Group 1` subject succeeds at `maxSubjects = 3` and fails with `409 PICK_LIMIT_EXCEEDED` at `maxSubjects = 2`.
- [ ] **Step 2: Run** `npm run test:offerings`. **Expected:** FAIL.
- [ ] **Step 3: Implement** `messages.ts`, `context.ts`, `repository.ts`, and `routes.ts`.
- [ ] **Step 4: Run** `npm run test:offerings`, `npm run typecheck:offerings`, and `node node_modules/vitest/vitest.mjs run apps/api/src/modules/offerings --config vitest.auth.config.ts`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(offerings-api): group metadata and 409 clash/no-group enforcement (FR-C9, S4-P004-027)`

---

### Task 2.3: Admin Semesters `highestApprovedGroup` and Planning `offeringGroups` & comment fix

**Files:**
- Modify:
  - `apps/api/src/modules/admin/academic-repository.ts`
  - `apps/api/src/modules/planning/repository.ts`
  - `packages/shared/src/planning/engine.ts`
- Test:
  - `apps/api/src/modules/admin/academic-repository.test.ts`
  - `apps/api/src/modules/planning/planning.test.ts`

**Interfaces & Behaviour:**
1. **Admin Semesters (`apps/api/src/modules/admin/academic-repository.ts`):**
   - Extend `semesterColumns` with `(SELECT max(d.group_no)::int FROM public.offering_decision d WHERE d.semester_id = academic_semester.semester_id AND d.status = 'APPROVED' AND d.group_no >= 1) AS "highestApprovedGroup"`.
   - Map `highestApprovedGroup: r.highestApprovedGroup == null ? null : Number(r.highestApprovedGroup)` in `semester(r)`.
2. **Planning repository & comment update (`apps/api/src/modules/planning/repository.ts`, `packages/shared/src/planning/engine.ts`):**
   - Correct the outdated comments at `apps/api/src/modules/planning/repository.ts` lines 9–10 and 88–89 (and the assumption text in `packages/shared/src/planning/engine.ts` line 255 if any test checks it — check `planning/engine.test.ts` first before changing runtime assumption copy; update comments unconditionally): since S3-P004-042, Project I/II and Industrial Training have `include_in_offering_forecast = true` and are approved normally with `No group`, while only catalogue-excluded subjects (such as `UKQT3001`) remain `include_in_offering_forecast = false`.
   - In `PlanningRows` (`apps/api/src/modules/planning/repository.ts`):
     - Extend `offeringGroups?: Array<{ subjectId: number; groupNo: number | null }>` (queried when `next?.semesterId != null` via `SELECT subject_id, group_no FROM public.offering_decision WHERE programme_id = $1 AND learning_centre_id = $2 AND semester_id = $3 AND status = 'APPROVED'`, replacing the `count(*)` `readyRows` query so we get BOTH `offeringsReady: groupRows.length > 0` AND `offeringGroups` in the **same single query** with zero extra DB queries!).
     - `toPlanningInput` maps `offeringGroups` to `Record<number, OfferingGroup>` keyed by `curriculumSubjectId` using `effectiveOfferingGroup(offeringGroupFromDb(row.groupNo), nextMaxSubjects)`.
     - Verify `planningBaselineVersion` output is unchanged for identical `PlanningInput` with vs without `offeringGroups`.

- [ ] **Step 1: Write failing tests** in `academic-repository.test.ts` and `planning.test.ts`:
  - `listAcademicSemesters` maps `highestApprovedGroup` (`3` when decisions exist, `null` when none);
  - `createPlanningRepository` / `toPlanningInput` populates `offeringsReady` and `offeringGroups` (normalising groups above `next.maxSubjects` to `null`) without changing `planningBaselineVersion`.
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run apps/api/src/modules/admin/academic-repository.test.ts apps/api/src/modules/planning/planning.test.ts --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** the changes in `academic-repository.ts` and `planning/repository.ts`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(api): semester highestApprovedGroup and planning offeringGroups (S4-P004-027)`

---

## Phase 3: Coordinator & Admin Frontend UI

### Task 3.1: Optional toast link action and Coordinator API client

**Files:**
- Modify:
  - `apps/web/src/components/feedback/ToastStack.tsx`
  - `apps/web/src/components/feedback/useToastNotifications.ts`
  - `apps/web/src/components/feedback/toast-stack.css`
  - `apps/web/src/features/coordinator/client.ts`
- Test:
  - `apps/web/src/features/coordinator/client.test.ts`

**Interfaces & Behaviour:**
- `ToastNotification` gains optional `action?: { label: string; href: string }`.
- `notify(message: string, kind?: ToastKind, action?: { label: string; href: string })`: when `action` is set, `ToastStack` renders an accessible `AppLink` (`className="p001-record-toast__link"`, minimum 12px/13px readable font size, high-contrast underline) inside the toast before the dismiss button. Existing callers with 1 or 2 arguments stay untouched.
- `CoordinatorClient` (`apps/web/src/features/coordinator/client.ts`):
  - Add `getMoveImpact(scope: ForecastScope, subjectId: number, group: number | 'NONE', signal?: AbortSignal): Promise<MoveImpact>`.
  - Update `decide(input)` to send `group: input.group ?? null` and `expectedGroup: input.expectedGroup ?? null`.
  - Update runtime validators `decisionSet`, `decideResult`, `listDecisionAudit`, `studentPicksList`, and `decisionPickers` to validate `group` (`null`, `'NONE'`, or integer `1..9`), `beforeGroup` / `afterGroup`, `clashingStudents`, and `clash`.

- [ ] **Step 1: Write failing client parser tests** in `apps/web/src/features/coordinator/client.test.ts` for `getMoveImpact`, `group` on decisions/picks/audit, and rejecting malformed `group` values (e.g. `0`, `10`, `'GROUP_1'`).
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run apps/web/src/features/coordinator/client.test.ts --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** `ToastStack`, `useToastNotifications`, and `coordinator/client.ts`.
- [ ] **Step 4: Run** the client test and `npm run typecheck`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(web): coordinator group client methods and toast link action (S4-P004-027)`

---

### Task 3.2: Coordinator Offering Forecast UI (`ForecastsPage.tsx`)

**Files:**
- Modify:
  - `apps/web/src/features/coordinator/ForecastsPage.tsx`
  - `apps/web/src/features/coordinator/coordinator-help.tsx`
  - `apps/web/src/features/coordinator/coordinator.css`

**UI & Accessibility Specification (Design §6.3, §9, `docs/themeguide.md`):**
1. **Remove bulk approve (§9):**
   - Delete `onApproveAll`, `requestAll`, `approveAll`, `.coordinator-bulk` / `.coordinator-approve-all` JSX, and `confirming?.kind === 'bulk'`.
2. **Non-clipped accessible group menu (`DecisionToggle`, `Review Focus 4`):**
   - `SubjectRow` carries `group: OfferingGroup` (raw stored group), `effectiveGroup: OfferingGroup` (`effectiveOfferingGroup(group, maxSubjects)`), and `isCore: boolean` (`isCoreSubjectCategory(subjectCategory)`).
   - `DecisionToggle` renders two controls inside `role="group"` (`aria-label={"Decision for " + row.subjectCode}`):
     - **Primary approve/group button** (`aria-haspopup="menu"`, `aria-expanded={open}`, `aria-controls={open ? menuId : undefined}`):
       - `row.status !== 'APPROVED'`: label `Approve` + chevron (`Approve ▾`).
       - `row.status === 'APPROVED'` and `row.effectiveGroup !== null`: green active style, check icon + `Group {n}` or `No group` + chevron (`✓ Group 2 ▾` / `✓ No group ▾`).
       - `row.status === 'APPROVED'` and `row.effectiveGroup === null` (**Not set**): amber warning style, label `Set group` + chevron (`Set group ▾`).
     - **Second button:** `Not offered` (`aria-pressed={row.status === 'REMOVED'}`). Clicking when `REMOVED` sets `PENDING`; clicking otherwise sets `REMOVED` (triggering the existing withdraw confirmation dialog if `phase === 'OPEN'`, `row.status === 'APPROVED'`, and `picks > 0`).
   - **Portal menu (`createPortal(..., document.querySelector('.admin-shell') ?? document.body)`):**
     - Rendered outside `.admin-table-scroll` with `position: fixed`, positioned from the trigger button's `getBoundingClientRect()` (flipping upward when near viewport bottom, clamped `>= 16px` from viewport left/right). Closes on scroll/resize/outside `mousedown`.
     - Contains `role="menuitemradio"` options for `Group 1` .. `Group {maxSubjects}` and `No group (no class)` (`aria-checked` matching `row.effectiveGroup`), plus — when `row.status === 'APPROVED'` — a separator and `role="menuitem"` **`Back to pending`** (which requests `PENDING`).
     - Full keyboard support matching `TableToolbar.tsx`: `ArrowDown`, `ArrowUp`, `Home`, `End` move focus between items; `Enter`/`Space` activates; `Escape` closes and restores focus to trigger button; `Tab` closes.
     - Works identically inside `AdvicePanel` (`decide={subjectId => <DecisionToggle .../>}`).
3. **Move confirmation modal & post-move toast (§9):**
   - When `row.status === 'APPROVED'` and coordinator chooses a different `targetGroup`:
     - If `pickCountOf(row.subjectId) > 0`: fetch `client.getMoveImpact(scope, row.subjectId, targetGroup)` and open `ActionDialog` (`reasonLabel={null}`, `confirmLabel="Move"`):
       - Title: `Move ${row.subjectCode} to ${offeringGroupLabel(targetGroup)}?`
       - Description: `${plural(impact.pickedCount, 'student')} registered it. ${impact.clashingStudents > 0 ? `${impact.clashingStudents} will have a clash.` : 'No student will have a clash.'}`
     - If `pickCountOf(row.subjectId) === 0`: save immediately without a modal.
   - After move saves:
     - Reload `decisions` and `audit`.
     - Toast:
       - If `result.clashingStudents > 0`: `notify(`${row.subjectCode} moved to ${offeringGroupLabel(targetGroup)}. ${plural(result.clashingStudents, 'student')} now ${result.clashingStudents === 1 ? 'has' : 'have'} a clash.`, 'warning', { label: 'Student Registrations', href: scopeHref('/coordinator/student-picks', scope) })`.
       - Else: `notify(`${row.subjectCode} moved to ${offeringGroupLabel(targetGroup)}.`, 'success')`.
4. **Group summary tiles & `Not set` banner (§6.3, §9):**
   - Above the Subjects `TableToolbar`:
     - If `summary.notSetCount > 0`: render prominent warning banner (`className="coordinator-warning"`, `role="status"`):
       `"${summary.notSetCount === 1 ? "1 subject needs a group. Students can't pick it yet." : `${summary.notSetCount} subjects need a group. Students can't pick them yet.`}"`
     - Group summary tiles grid (`aria-label="Group summary"`):
       - One tile per group `1 .. maxSubjects`: heading `Group {n}`, counts `{tile.total} {subject/subjects} · {tile.coreCount} core`, and **visible warning line** (`tile.warningText`: `Empty`, `Needs a core subject`, or `Needs an elective`). When `tile.muted` is true (all groups empty before grouping starts), apply muted neutral styling instead of amber warning styling.
       - One compact tile/chip for `No group`: `No group` · `{summary.noGroupCount} {subject/subjects}`.
5. **Subject rows, Core/Elective pill, Sort: Group & Audit history (§6.3, §9):**
   - Each subject row in `SubjectTable` displays a `Core` (`coordinator-pill-info`) or `Elective` (`coordinator-pill-muted`) pill alongside its metadata (`Lecture · 3 credit hours`), keeping subject **name first** (15px) and **code second** (13px muted).
   - When `!editable` (read-only / closed): `StatusPill` renders `Approved · Group 2`, `Approved · No group`, or `Approved · Not set` for approved rows.
   - `SORT_LABELS` adds `group: 'Group'`: sorts approved grouped rows `Group 1 .. Group N`, then `No group`, then `Not set`, then `Pending`, tie-broken by subject name then code.
   - `AuditTable` uses `formatDecisionAuditChange(entry)` so moves appear as `Group 2 → Group 1` and approvals show their group.
   - All new colours in `coordinator.css` live inside the `--coord-*` token block.

- [ ] **Step 1: Implement** the `ForecastsPage.tsx`, `coordinator-help.tsx`, and `coordinator.css` changes (browser tests follow in Task 3.3 once fixtures are updated together).
- [ ] **Step 2: Run** `npm run typecheck` and `npm run lint`. **Expected:** PASS.
- [ ] **Step 3: Commit:** `feat(web): Offering Forecast group menu, summary tiles, and move confirmation (FR-H19, S4-P004-027)`

---

### Task 3.3: Coordinator Overview, Offering History, Student Registrations & Playwright suite

**Files:**
- Modify:
  - `apps/web/src/features/coordinator/CoordinatorOverview.tsx`
  - `apps/web/src/features/coordinator/offering-history.ts`
  - `apps/web/src/features/coordinator/OfferingHistoryPage.tsx`
  - `apps/web/src/features/coordinator/StudentPicksPage.tsx`
  - `apps/web/src/features/coordinator/SubjectPickersDialog.tsx`
  - `tools/coordinator/fixtures.mjs`
  - `tools/coordinator/test-ui.mjs`
- Test:
  - `apps/web/src/features/coordinator/offering-history.test.ts`

**UI & Behaviour:**
1. **`CoordinatorOverview.tsx` (§9):**
   - Compute `notSetCount` per `ScopeCard` using `summarizeOfferingGroups(rows, decisions.data.semester.maxSubjects ?? 3).notSetCount`.
   - When `notSetCount > 0` and `decisions.data.phase !== 'CLOSED'`, render a warning line inside the card: `"${notSetCount === 1 ? "1 subject needs a group. Students can't pick it yet." : `${notSetCount} subjects need a group. Students can't pick them yet.`}"`.
2. **`OfferingHistoryPage.tsx` & `offering-history.ts` (§6.3, §9):**
   - `HistoryRow` gains `group: OfferingGroup` (`effectiveOfferingGroup(item.group, set.semester.maxSubjects)`).
   - Decision column pill on `OfferingHistoryPage` shows `Approved · Group 2` / `Approved · No group` (or `Approved` when historical pre-0020 row has `group: null`).
   - Export `AuditTable` from `ForecastsPage.tsx` (or `coordinator-ui.tsx`) and render it on `OfferingHistoryPage.tsx` for the selected scope (`usePagedList` on `client.listDecisionAudit(scope, ...)`), so past semesters' decision & move history (`Group 2 → Group 1`) is directly inspectable on Offering History!
3. **`StudentPicksPage.tsx` ("Student Registrations") & `SubjectPickersDialog.tsx` ("Registered · CODE") (§5 Option 1, §9):**
   - On `StudentPicksPage.tsx`:
     - Compute `clashes = clashingGroups(row.picks)` per student.
     - Each pick chip in the `Registered` column displays the group tag (`SECJ1013 · G1`, `SECJ3032 · No class`), and when ` typeof pick.group === 'number' && clashes.has(pick.group)`, marks the chip and student row with a semantic danger **`Clash`** badge (`<span className="admin-pill coordinator-pill-danger">Clash</span>` — readable text >= 12px, never colour alone).
     - Add a `FilterMenu` group (`Clash`: `Has a clash`) to the `TableToolbar` so coordinators arriving from the move toast can filter straight to students with unresolved clashes (both while OPEN and after selection is CLOSED).
     - In the expanded detail row (`coordinator-picks-detail`), show each subject's full group label (`Group 1`, `No class`, `Not set`) and `Clash` badge on clashing rows.
   - On `SubjectPickersDialog.tsx`:
     - Render `<span className="admin-pill coordinator-pill-danger">Clash</span>` beside `picker.studentName` whenever `picker.clash === true`.
4. **Coordinator fixtures & Playwright checks (`tools/coordinator/fixtures.mjs`, `tools/coordinator/test-ui.mjs`):**
   - Update `fixtures.mjs` (`decisionCatalogue` categories, `maxSubjects: 3` on target semester, `decideSubject(state, id, status, group, ...)` with `group` in `seed: 'decided'`, `move-impact` route handler, `studentPicks` & `pickers` `group` + `clash`, and `historyData` groups + move audit entries).
   - Update existing `pickAction` / `decisionOf` helpers in `tools/coordinator/test-ui.mjs` so existing decision checks pick a group when approving (and remove any obsolete `"Approve N pending"` bulk-approve check, replacing it with an assertion that no bulk approve button exists).
   - Add dedicated browser checks covering:
     - approving into `Group 1..3` and `No group (no class)`, keyboard navigation (`ArrowDown`, `Enter`, `Escape`) in the portal menu, and verifying the menu is not clipped by `.admin-table-scroll`;
     - group summary tiles: muted empty state before grouping, `Needs a core subject`, `Needs an elective`, healthy state, `Core` / `Elective` row pills, and `Sort: Group`;
     - `Not set` warning banner on both Offering Forecast and Coordinator Overview, plus setting a group on a `Not set` row;
     - moving an approved subject with picks: dry-run confirmation modal (`"Move SECJ1013 to Group 2?"`, student count + clash count), post-move toast with link to `Student Registrations`, and `Audit history` showing `Group 1 → Group 2`;
     - `Student Registrations` (`StudentPicksPage`) and `Registered · CODE` (`SubjectPickersDialog`) showing group tags and `Clash` badges when OPEN and when CLOSED (Option 1), plus filtering by `Has a clash`;
     - `Offering History` showing `Approved · Group N` and move history `Group 2 → Group 1`;
     - `320px` and `375px` phone widths with no horizontal overflow, `coordinator.css` token check, and `assertReadable`.

- [ ] **Step 1: Write failing unit test** in `offering-history.test.ts` and failing Playwright checks in `tools/coordinator/test-ui.mjs`.
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run apps/web/src/features/coordinator/offering-history.test.ts --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** `CoordinatorOverview.tsx`, `offering-history.ts`, `OfferingHistoryPage.tsx`, `StudentPicksPage.tsx`, `SubjectPickersDialog.tsx`, and `tools/coordinator/fixtures.mjs`.
- [ ] **Step 4: Run** `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:coordinator`, `npm test`, `npm run typecheck`, and `npm run lint`. **Expected:** all PASS.
- [ ] **Step 5: Commit:** `feat(web): groups and clash badges on Coordinator Overview, History, and Student Registrations (S4-P004-027)`

---

### Task 3.4: Admin Semesters `max_subjects` lowering warning

**Files:**
- Modify:
  - `apps/web/src/features/admin/academic-client.ts`
  - `apps/web/src/features/admin/SemestersPage.tsx`
  - `tools/admin/academic-fixtures.mjs`
  - `tools/admin/academic-ui-checks.mjs`
- Test:
  - `apps/web/src/features/admin/academic-client.test.ts`

**UI & Behaviour (Design §9):**
- In `academic-client.ts` (`semester` decoder): accept optional `highestApprovedGroup` (`undefined`, `null`, or positive integer `1..9`).
- In `SemestersPage.tsx`:
  - Pass `previous` (`edit === null || edit === 'new' ? undefined : edit`) to `semesterNote(key, v, previous)`:
    - When `key === 'maxSubjects'`, `previous?.highestApprovedGroup != null`, `v.maxSubjects !== ''`, and `Number(v.maxSubjects) < previous.highestApprovedGroup`:
      render `<span className="admin-field-chip is-warning">Subjects are already approved up to Group {previous.highestApprovedGroup}. Higher groups will become Not set.</span>`
    - Warning only — `Save` remains enabled once a reason is entered.

- [ ] **Step 1: Add failing test** in `academic-client.test.ts` and a browser check in `tools/admin/academic-ui-checks.mjs` (editing a semester with `highestApprovedGroup: 3` and lowering `Maximum subjects` to `2` shows the warning chip and still allows saving).
- [ ] **Step 2: Run** `node node_modules/vitest/vitest.mjs run apps/web/src/features/admin/academic-client.test.ts --config vitest.auth.config.ts`. **Expected:** FAIL.
- [ ] **Step 3: Implement** `academic-client.ts`, `SemestersPage.tsx`, and the admin fixture support.
- [ ] **Step 4: Run** `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:admin`, `npm test`, and `npm run lint`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(admin): warn when lowering semester max_subjects below approved groups (S4-P004-027)`

---

## Phase 4: Student Semester Offerings, System Advice & Recommendations UI

### Task 4.1: Student Offerings client cache bump & response validation

**Files:**
- Modify:
  - `apps/web/src/features/offerings/client.ts`
  - `apps/web/src/features/offerings/response.ts`
- Test:
  - `apps/web/src/features/offerings/client.test.ts`
  - `apps/web/src/features/offerings/response.test.ts`

**Interfaces & Behaviour:**
- `apps/web/src/features/offerings/client.ts`:
  - Bump UC08 cache key contract marker (`line 77`) from `'p002-context-v6-approved-offerings'` to `'p002-context-v7-offering-groups'` (`docs/cachingguide.md` rule 8).
- `apps/web/src/features/offerings/response.ts`:
  - `readSubject`: validate optional `subject.group`:
    - `undefined` -> omitted (backward-compatible for legacy test fixtures; UI treats `undefined` as `'NONE'` / ungrouped legacy demo row, whereas `null` is explicit **Not set**).
    - `null` -> `group: null`.
    - `'NONE'` -> `group: 'NONE'`.
    - integer `1..9` -> `group: subject.group`.
    - Any other value (`0`, `10`, `'1'`, `'INVALID'`) throws `new Error('Invalid offerings response')`.
  - `readOption` (inside `readOfferingsAdvice`): parse optional `s.group` (`null`, `'NONE'`, or integer `1..9`) onto each `RecommendedSubject`.

- [ ] **Step 1: Write failing unit tests** in `response.test.ts` and update cache key test in `client.test.ts`.
- [ ] **Step 2: Run** `npm run test:offerings`. **Expected:** FAIL.
- [ ] **Step 3: Implement** `client.ts` and `response.ts`.
- [ ] **Step 4: Run** `npm run test:offerings` and `npm run typecheck:offerings`. **Expected:** PASS.
- [ ] **Step 5: Commit:** `feat(offerings-web): decode subject groups and bump UC08 cache marker to v7 (S4-P004-027)`

---

### Task 4.2: Student Semester Offerings grouped list, clash state, stale reload & phone bar

**Files:**
- Modify:
  - `apps/web/src/features/offerings/OfferingsPage.tsx`
  - `apps/web/src/features/offerings/offerings.css`

**UI, Interaction & Accessibility Specification (Design §6.4, §9, `docs/themeguide.md`):**
1. **Grouped list layout (replaces `.offerings-subject-table` and horizontal table scroll):**
   - Add the one-line helper text above the groups: `"Pick one from each group. Same group, same class time."`
   - Group visible `remaining` subjects by `subjectGroup`:
     - Numbered groups `1 .. groupCount` (`groupCount = Math.max(limits?.maxSubjects ?? 0, highestNumberedGroup)`):
       - Render `<fieldset className={"offerings-group" + (isClashing ? " is-clash" : "")}>` with `<legend>`:
         - Group title `Group {n}` and `(pick one)` hint (or when clashing: `"These now clash. Keep one."` in danger red with icon/text).
         - Visible **`Clear`** button (`type="button"`, `aria-label={"Clear Group " + n}`, 44px min-height) in the group header whenever `pickedInGroup.length === 1` and `!saving`.
       - Inside each numbered group:
         - **Normal state (`pickedInGroup.length <= 1`):** each subject renders as a clickable card/row with a native `<input type="radio" name={"offerings-group-" + n} checked={checked} disabled={saving || blockedPick} onChange={() => chooseGroupSubject(subject.curriculumSubjectId)} aria-label={subject.code + " " + subject.name} />`.
         - **Clash state (`pickedInGroup.length >= 2`):** clashing picked subjects are highlighted with a **`Keep this one`** button (`aria-label={"Keep " + subject.code + " in Group " + n}`, 44px min-height) that calls `applyStudentGroupPick(..., action: 'keep')` to drop the other clashing pick(s) in that group; unpicked subjects in that clashing group remain visible below/disabled until the clash is resolved.
         - **Empty numbered group** (e.g. coordinator left Group 3 empty, or search filtered all rows out): when `!query`, show muted `"No subjects in this group."`; when `query` is active, hide empty groups so search results stay clean.
     - **`No class` section** (rendered when subjects have `subject.group === 'NONE'` or `subject.group === undefined` in legacy fixtures):
       - `<fieldset className="offerings-group offerings-group-noclass">` with `<legend>No class</legend>`.
       - Each subject uses a native `<input type="checkbox" checked={checked} disabled={saving || blockedPick} onChange={() => toggleNoClass(subject.curriculumSubjectId)} aria-label={subject.code + " " + subject.name} />`.
     - **`Not set` section** (rendered when subjects have `subject.group === null`):
       - `<section className="offerings-group offerings-group-notset" aria-label="Subjects without a group">`:
       - Subjects without a saved pick render **without any radio/checkbox input**, showing `"Not ready yet."`
       - If the student **already has a saved/draft pick** on a `Not set` subject (picked before `0020` or before `max_subjects` was lowered), render it as retained (`"Picked earlier · Not ready for new picks"`) with a **`Remove`** button so the student can keep it or remove it.
   - **Subject row content (`docs/themeguide.md` §5.1):**
     - Subject **name first** (`<strong>{subject.name}</strong>`, `--font-size-subject-name` 15px), **code second** (`<span className="offerings-subject-code">{subject.code}</span>`, `--font-size-subject-code` 13px muted), category pill (`offeringCategoryPillLabel`), credit hours (`{subject.creditHours} credits`, `tabular-nums`), `EligibilityStatus`, and `PrerequisiteDisplay` (no duplicate hidden desktop table column needed!).
2. **Swap net-change check (`Review Focus 3`):**
   - Selecting a radio in `Group N` or checkbox in `No class` delegates to `applyStudentGroupPick` (`packages/shared/src/offerings/groups.ts`), checking `limits` on the **net resulting draft** (`nextDraft`) rather than `draft.length + 1`.
3. **Clash banner & Review gate (§9):**
   - Compute `clashingGroupNos = clashingGroups(selected.map(s => ({ group: s.group ?? 'NONE' })))`; `hasClash = clashingGroupNos.size > 0`.
   - When `hasClash` (or after a stale reload): render top alert banner (`role="alert"`, `.offerings-clash-banner`) naming any subject whose group moved on reload (e.g. `"SECJ2203 moved to Group 1. These now clash — keep one before reviewing."`, or `"Two of your picks are now in Group 1. Keep one before reviewing."`).
   - Disable `Review offerings` (both in the summary aside and in the phone sticky bar) and `Confirm and save` while `hasClash`, displaying `"Keep one subject per group before reviewing."` right beside/above the disabled button (`docs/themeguide.md` §8.1).
4. **Draft-preserving reload on `409 PICK_GROUP_CLASH` or `409 OFFERING_NO_GROUP` (`Review Focus 3`):**
   - In `save()`'s `catch` block:
     - Handle `error.code === 'PICK_GROUP_CLASH' || error.code === 'OFFERING_NO_GROUP'` separately from `REFRESH_CODES`:
       - Call `client.refresh?.()` and `const fresh = await client.load()` directly (do NOT bump `attempt`, which would overwrite `draft` with `persistedIds`!).
       - Compare previous `data.subjects` with `fresh.subjects` for IDs in `draft` to record moved/unset subject codes (`movedNotice`, e.g. `"SECJ2203 moved to Group 1."` or `"SECJ2203 no longer has a group."`).
       - Filter `draft` only to subjects still present in `fresh.subjects` (and drop any newly-unset subject that wasn't already in `fresh.selection?.curriculumSubjectIds` if `OFFERING_NO_GROUP`), set `data(fresh)`, set `mode('select')`, `setConfirmed(false)`, and show the durable banner + toast!
5. **Phone sticky bottom bar (`<= 740px`, §9):**
   - In `'select'` mode when `!closed` and `data.subjects.length > 0`, render `.offerings-mobile-bar` (`position: sticky; bottom: 0` or fixed within `.offerings` on `max-width: 740px`, hidden above `740px`):
     - Shows `{selected.length}{limits ? ` / ${limits.maxSubjects}` : ''} subjects · {totalCredits} credits` (or `"Resolve clash"` warning when `hasClash`) and the **`Review`** button (`disabled={hasClash || (!data.subjects.length && !saved.length)}`).
     - Ensure sufficient bottom padding on `.offerings` at `<= 740px` so the last subject card and footer controls are never obscured.
6. **Review step, Saved view & Summary aside (§9):**
   - Show each selected subject's group pill (`Group 1`, `No class`, `Not set`) in `.offerings-selected-list` (summary aside) and `.offerings-review-list` (Review & Saved modes).

- [ ] **Step 1: Implement** the grouped list, clash state, stale reload, review group pills, and phone sticky bar in `OfferingsPage.tsx` and `offerings.css`.
- [ ] **Step 2: Run** `npm run typecheck` and `npm run typecheck:offerings`. **Expected:** PASS.
- [ ] **Step 3: Commit:** `feat(offerings-web): grouped radio/checkbox list, clash resolution, and phone bar (FR-C9, S4-P004-027)`

---

### Task 4.3: System Advice & Recommendations group display + Offerings & Integration Playwright suites

**Files:**
- Modify:
  - `apps/web/src/features/offerings/OfferingsAdvicePanel.tsx`
  - `apps/web/src/features/recommendations/RecommendationsPage.tsx`
  - `tools/offerings/demo/fixtures.ts`
  - `apps/web/src/features/offerings/testing/rich-fixtures.ts`
  - `apps/web/src/features/offerings/testing/eligibility-fixtures.ts`
  - `apps/web/src/features/offerings/testing/advice-fixtures.ts`
  - `apps/web/src/features/offerings/testing/ui-harness.tsx`
  - `tools/offerings/test-ui.mjs`
  - `tools/integration/test-ui.mjs`

**UI & Test Details:**
1. **`OfferingsAdvicePanel.tsx` & `RecommendationsPage.tsx` (§6.5, §9):**
   - In `OfferingsAdvicePanel.tsx`, show `<span className="offerings-group-pill">{offeringGroupLabel(s.group, 'student')}</span>` next to each advised subject in `Suggested subjects` whenever `s.group !== undefined && s.group !== null`.
   - Update `HOW_STEPS` step 2 in `OfferingsAdvicePanel.tsx` (and its assertion in `tools/offerings/test-ui.mjs` line 717) only if helpful — or keep `HOW_STEPS` verbatim unless updated in tests; check `tools/offerings/test-ui.mjs` line 717 (`assert.deepEqual(..., HOW_STEPS)`) and update both in lockstep if adding `"At most one subject from each group."`!
   - In `RecommendationsPage.tsx` (`OptionTable`), show the group pill (`Group 1`, `No class`) beside the subject code when `s.group !== undefined && s.group !== null`.
2. **Fixtures & UI test updates (`tools/offerings/test-ui.mjs`, `tools/integration/test-ui.mjs`):**
   - Assign realistic `group` values (`1`, `2`, `3`, `'NONE'`) in `demoContext`, `richOfferingFixture`, `eligibilityFixture`, and `readyAdvice` (`DEMO101` Group 1, `DEMO102` Group 2, `DEMO202` Group 3).
   - Add dedicated scenarios in `apps/web/src/features/offerings/testing/ui-harness.tsx`:
     - `groups`: Group 1 (2 subjects), Group 2 (2 subjects), Group 3 (1 subject), No class (Project I `SECJ3032`), Not set (`DEMO304` with `group: null`), limits `{ maxSubjects: 3, maxCredits: 10 }`;
     - `group-clash`: student's saved picks `['101', '102']` are both in `Group 1` after a coordinator move;
     - `group-not-set-saved`: student already saved `DEMO304` before it became `group: null`;
     - `stale-group-clash`: `save()` rejects once with `409 PICK_GROUP_CLASH` while the next `load()` moves `DEMO201` from `Group 2` into `Group 1`.
   - Update existing `tools/offerings/test-ui.mjs` helper `subject(page, code)` to locate either `radio` or `checkbox` (`page.locator('input[type="radio"], input[type="checkbox"]').and(page.getByLabel(new RegExp('^' + code + ' ')))`), and replace the obsolete `.offerings-subject-table` / `.offerings-table-scroll` 5-column assertions (lines 204–289, 581–594) with grouped-list fieldset/legend assertions.
   - Add comprehensive Playwright checks in `tools/offerings/test-ui.mjs`:
     - grouped list shows `"Pick one from each group. Same group, same class time."`, `<fieldset>` legends `Group 1..3` + `No class`, and `"Not ready yet."` with no input on `Not set`;
     - picking a second radio in `Group 1` swaps the first; `Clear` clears `Group 1`; swapping at `3 of 3` subjects checks net change and succeeds without false limit error;
     - `No class` checkbox never clashes and counts toward `3 of 3` limit;
     - `group-clash`: red group with `"These now clash. Keep one."`, disabled `Review offerings` with reason, clicking `"Keep this one"` resolves the clash and enables Review;
     - `stale-group-clash`: `409 PICK_GROUP_CLASH` on save reloads fresh groups, **preserves the draft**, returns to selection, names the moved subject in the banner, and lets the student resolve & save;
     - `group-not-set-saved`: retained `Not set` pick stays visible and saveable, and once removed cannot be re-picked;
     - Review step, Saved view, and System advice show each subject's group (`Group 1`, `Group 2`, `Group 3`);
     - `320px` and `375px` phone checks: sticky bottom bar visible with count + Review, zero horizontal overflow, dark mode check, and `assertReadable` passing on every scenario.

- [ ] **Step 1: Update fixtures and add the new Playwright checks** in `tools/offerings/test-ui.mjs`.
- [ ] **Step 2: Implement** group pills in `OfferingsAdvicePanel.tsx` and `RecommendationsPage.tsx`, plus the `ui-harness.tsx` scenarios.
- [ ] **Step 3: Run** `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:offerings` and `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:integration`. **Expected:** all PASS.
- [ ] **Step 4: Run** `npm run lint:offerings`, `npm run typecheck:offerings`, `npm run test:offerings`, and `npm run build:offerings`. (Note: verify whether `lint:offerings` is clean or only has any pre-existing baseline findings.)
- [ ] **Step 5: Commit:** `feat(web): show offering groups in System advice, Recommendations, and offerings UI suite (S4-P004-027)`

---

## Phase 5: SRS Amendment, Documentation, Full Verification & Safe Rollout

### Task 5.1: SRS amendment, guides, rule-advice spec note & change record

**Files:**
- Create: `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`
- Modify:
  - `docs/cachingguide.md`
  - `docs/integration-copy-paste.md`
  - `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`
  - `README.md`
  - `docs/changes/S4-P004-027-offering-subject-groups.md`

**Details:**
1. **`docs/requirements/srs-amendment-2026-12-17-offering-groups.md`** (matching the format of `docs/requirements/srs-amendment-2026-12-03-subject-requests.md`):
   - Source decisions: product owner, 17 & 22 December 2026 (`FC-Jadual-Kuliah-Semester-I-2627-DEGREE-261009_Complete.pdf` and `2026-12-17-offering-subject-groups-design.md`).
   - Target document: next SRS/SDD revision after `UTMSPACE_SRS_SDD_v2.9 (17 Dec).docx`.
   - Requirements table:
     - **FR-H19 (UC23, Priority M/S, Owner P004):** coordinator puts each approved subject in a group (`1` to `academic_semester.max_subjects`) or `No group (no class)`, can move it while decisions are open (with student impact warning), sees a non-blocking warning when a group lacks a Core or non-Core subject or when approved subjects have no group set, and sees unresolved student `Clash` badges on Student Registrations and Registered lists.
     - **FR-C9 (UC08–UC10 / UC11–UC12, Priority M/S, Owner P002, built by P004):** students see approved subjects under their groups, pick at most one subject per numbered group (`409 PICK_GROUP_CLASH`, `409 OFFERING_NO_GROUP`), pick `No class` subjects without clashing while counting them toward total semester subject and credit limits, resolve clashes if a coordinator moves a picked subject, and never receive clashing pairs from System advice or recommendations.
   - Traceability rows & Appendix B entry.
2. **`docs/cachingguide.md`:**
   - Update Rule 8: document the bump from `p002-context-v6-approved-offerings` to `p002-context-v7-offering-groups` (for `OfferingSubject.group`) and document that `409 PICK_GROUP_CLASH` and `409 OFFERING_NO_GROUP` clear the 5-minute offerings snapshot and reload fresh server offerings **while keeping the student's unsaved selection draft** so the clash can be resolved in place.
3. **`docs/integration-copy-paste.md`:**
   - Note the additive `group?: OfferingGroup` field on `/api/semester-offerings` `OfferingSubject` and `/api/semester-offerings/advice` `RecommendedSubject`, plus the new coordinator dry-run route `GET /api/coordinator/offering-decisions/{subjectId}/move-impact`.
4. **`docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`:**
   - Add a short note in §4.4 (Action cell) and §5.1 (Trace dialog foot) that since offering subject groups (`S4-P004-027`) ship first, the rule-advice panel's and trace dialog's **Approve** button must open the group menu (`Group 1..N` / `No group (no class)`) rather than saving a groupless approval, per `2026-12-17-offering-subject-groups-design.md` §6.5.
5. **`README.md` & `docs/changes/S4-P004-027-offering-subject-groups.md`:**
   - Add the `S4-P004-027` summary row to `README.md`.
   - Record actual files changed, decisions/deviations, exact test counts and command outputs, and changelog summary in Stages 2–4 of `docs/changes/S4-P004-027-offering-subject-groups.md`.

- [ ] **Step 1: Write/update the documentation files.**
- [ ] **Step 2: Verify `git status -s` to confirm no unrelated dirty files were overwritten or staged.**
- [ ] **Step 3: Commit:** `docs: S4-P004-027 offering subject groups SRS amendment, guides, and change record`

---

### Task 5.2: End-to-End Verification Gate & Safe Rollout Sequence

- [ ] **Step 1: Run all static, unit, DB tooling, and bundle checks:**
  ```powershell
  npm.cmd run db:review
  npm.cmd run test:db-tooling
  npm.cmd run lint:db
  npm.cmd run typecheck
  npm.cmd run typecheck:offerings
  npm.cmd run lint
  npm.cmd run lint:offerings
  npm.cmd test
  npm.cmd run test:offerings
  npm.cmd run test:integration
  npm.cmd run build
  npm.cmd run build:local
  npm.cmd run build:offerings
  npm.cmd run check:cloudflare
  ```
- [ ] **Step 2: Run all Playwright browser & readability suites:**
  ```powershell
  $env:PLAYWRIGHT_CHANNEL="chrome"
  npm.cmd run test:ui
  npm.cmd run test:ui:coordinator
  npm.cmd run test:ui:admin
  npm.cmd run test:ui:offerings
  npm.cmd run test:ui:integration
  ```
- [ ] **Step 3: Run Stage 3 Independent Review** in a fresh conversation or separate review subagent (per `AGENTS.md` high-risk DB migration + multi-role workflow policy) against `docs/changes/S4-P004-027-offering-subject-groups.md`, `2026-12-17-offering-subject-groups-design.md`, and the actual diff and test evidence.

### Safe Rollout Plan (for human operator / deployment)

1. **Timing:** Prefer shipping while no target semester's student selection window is `OPEN` (during `PLANNING` or after `CLOSED`).
2. **Database migration first:** Apply `0020_offering_groups.sql` to the target Neon branch using the explicit target JSON file (`npm.cmd run db:migrate -- --target <approved-target.json>` followed by `npm.cmd run db:verify -- --target <approved-target.json>`).
   - Existing `APPROVED` rows in `offering_decision` safely receive `group_no = NULL` (**Not set**); no data is guessed or backfilled automatically.
   - Existing `offering_decision_audit` rows retain `before_group = NULL, after_group = NULL` and satisfy the updated `offering_decision_audit_change_rule`.
   - Pre-existing student picks in `semester_offering` remain intact; students who already picked a `Not set` subject keep that pick even if they edit other picks.
3. **Application deploy:** Deploy the Cloudflare Worker and web bundle (`npm.cmd run deploy:cloudflare`). The bumped `p002-context-v7-offering-groups` cache marker ensures any open student tabs ignore older 5-minute `sessionStorage` snapshots immediately after reload.
4. **Coordinator post-deploy action:** Coordinators see `"N subjects need a group. Students can't pick them yet."` on **Overview** and **Offering Forecast**, and use **`Set group ▾`** on each `Not set` approved subject before (or while) selection opens.
5. **Rollback strategy (if needed before group moves are recorded):** Revert the Worker/web deploy first (older code ignores `group_no`, `before_group`, `after_group`). Only drop the 3 additive columns and restore `CHECK (before_status <> after_status)` if zero `APPROVED -> APPROVED` group-move audit rows exist in `offering_decision_audit` (if move rows exist, keep the relaxed constraint and nullable columns in place as harmless historical audit columns).
