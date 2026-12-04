# Theme Guide — Academic Journey

> **Project:** AI-Powered Academic Advisory System for UTMSPACE Part-Time Students  
> **Design concept:** **Academic Journey Command Center** — calm academic productivity with purposeful, game-inspired pathway exploration  
> **Default appearance:** **Light mode only for the initial implementation**  
> **Frontend:** React + TypeScript + Vite + Tailwind CSS  
> **Audience:** FOUNDATION, Programmers 1–4, integration reviewers, and Codex  
> **Status:** Shared **UI implementation standard**, not a change to SRS/SDD functional requirements

---

## 1. Mandatory instructions for Codex

**Before modifying any frontend component, page, form, layout, styling, or visual interaction:**

1. Read this entire `themeguide.md`, `implementationguide.md`, and the relevant owner section of `sprint1.md` (or the current sprint file).
2. Inspect the existing frontend, installed Tailwind version, shared components, current CSS, and the working tree. **Do not reinstall, re-scaffold, or replace a working UI foundation.**
3. Follow `implementationguide.md` for **every change: PLAN → IMPLEMENTATION → REVIEW → CHANGELOG**. Add/maintain the required `docs/changes/<change-id>.md` record.
4. Apply the tokens, components, accessibility practices, and UX patterns in this guide. Reuse shared components instead of creating visually inconsistent duplicates.
5. Implement **only the programmer/use case selected by the user**. This guide grants permission to *style* work in scope; it does **not** authorize additional functionality or another programmer's tasks.
6. Never silently change shared design tokens, top-level layout, Tailwind configuration, navigation, or another owner's components. Ask the shared foundation owner to coordinate—or propose the smallest reviewed change and document its impact.
7. Never claim a design is responsive, accessible, reviewed, or tested without performing the relevant checks.

**Source-of-truth boundaries:** SRS/SDD controls *what the system does*; sprint files control *who implements which functionality*; `implementationguide.md` controls *how changes are managed*; this file controls *how the user interface looks and behaves*. Academic policies, eligibility, official offerings, and graduation predictions must not be invented for UI examples.

## 2. Design vision and student HCI principles

**Design promise:** Help working part-time students **understand their academic position, plan their next semester, and explore possible pathways** without requiring them to understand technical module names or remember complicated prerequisites.

The interface must be:

- **Calm and efficient:** clear visual hierarchy, generous spacing, restrained decoration, short paths to frequent actions.
- **Task-first:** expose *Overview*, *Academic Records*, *Semester Planner*, and *My Pathway* to students rather than `M1`, `M3`, or `UC17`.
- **Progressive:** show today's most relevant information first; reveal more detail when requested.
- **Honest:** distinguish self-reported records and coordinator-confirmed offerings ("Confirmed by coordinator") from official registration; distinguish actual progress, proposed plans, and hypothetical scenarios.
- **Accessible:** understandable without color alone; keyboard-friendly; labeled; readable on smaller screens.
- **Responsive:** optimized for phone and laptop; adult students may review their academic plan during short breaks.
- **Consistent across roles:** shared type, palette, spacing, and controls; coordinator/admin dashboards use denser professional tables, not gamified chrome.

### Three questions the UI should answer

| User question | UI response |
| --- | --- |
| **Where am I?** | Academic summary, credit status (when available), records status, unfinished setup. |
| **What can I do next?** | One obvious primary action such as *Complete profile* or *Enter semester offerings*. |
| **What happens if I change my plan?** | A distinct, clearly labeled **simulation** view when the relevant later-sprint functionality exists. |

**Do not** label preliminary student-reported information as university-confirmed, and do not describe a coordinator-confirmed offering as official registration or a guaranteed timetable (shown only as "Confirmed by coordinator"), display unsupported graduation guarantees, or imply that a saved plan is an official enrollment.

---

## 3. Primary light-mode color system (canonical)

Use **semantic tokens** rather than scattering hex values and arbitrary Tailwind colors throughout components.

### 3.1 Core colors

| Token | Hex | Purpose | Tailwind example |
| --- | --- | --- | --- |
| `app-bg` | `#FAF6EE` | Overall page background; warm cream | `bg-app-bg` |
| `surface` | `#FFFFFF` | Cards, forms, panels, navbar | `bg-surface` |
| `surface-subtle` | `#F0E9DA` | Hover zones, side panels, neutral badges | `bg-surface-subtle` |
| `heading` | `#1A1A1A` | Headings, high-emphasis text | `text-heading` |
| `body` | `#555555` | General content and secondary descriptions | `text-body` |
| `muted` | `#555555` | Secondary descriptions and form help | `text-muted` |
| `subtle` | `#70645E` | Low-emphasis metadata **only when contrast is adequate** | `text-subtle` |
| `outline` | `#DDD3C3` | Card borders, input borders, dividers | `border-outline` |
| `brand` | `#6B1D2F` | Shared navigation and primary actions | `bg-brand`, `text-brand` |
| `brand-hover` | `#521624` | Primary action hover/pressed state | `hover:bg-brand-hover` |
| `accent` | `#6B1D2F` | Links and brand emphasis | `text-accent` |
| `accent-hover` | `#521624` | Links and secondary emphasis hover | `hover:text-accent-hover` |
| `focus` | `#6B1D2F` | Visible keyboard focus ring on light surfaces | `focus-visible:ring-focus` |

**Current user-directed palette (2026-10-30):** Primary actions use burgundy
`#6B1D2F` with hover `#521624`, white text, and secondary actions use a
transparent/cream surface with a 1.5px burgundy border and burgundy text; hover
uses cream `#F0E9DA`. This supersedes the previous blue-action standard.
Explicit **Cancel** and destructive actions retain semantic red tokens
`--color-cancel` / `--color-cancel-hover`. Shared semantic tokens live in
`apps/web/src/app/student-shell.css`.

### 3.2 Feedback colors

| Meaning | Foreground | Background | Example |
| --- | --- | --- | --- |
| Success | `#166534` | `#F0FDF4` | Completed, changes saved |
| Warning | `#92400E` | `#FFFBEB` | Incomplete data, attention needed |
| Error / danger | `#B91C1C` | `#FEF2F2` | Invalid input, destructive action |
| Information | `#1D4ED8` | `#EFF6FF` | Advisory note, selected subject |
| Neutral | `#475569` | `#F1F5F9` | Locked, not yet started |

Statuses **always** include readable text and, where useful, an icon; color must not be the only signal. Check text-background contrast in real rendered states, including hover/disabled/focus.

**Semantic feedback and notifications:** Use green for success, blue for information,
amber for warnings, and red for danger/destructive consequences. Keep readable text
and a matching icon with each color; do not use the brand color to mean success.
The current user-directed burgundy brand applies to navigation, links, and primary
actions; semantic status colors retain their meanings above.

**Toast standard:** Place notifications in a fixed bottom-right stack. Show at most
three at once, keep the newest three when another arrives, and give every toast its
own five-second lifetime including its bounded exit. Animate entry with a 0.4-second
slide-in from the right and exit with a 0.3-second slide-out to the right. Include a
manual close button and a timer fallback so removal never depends on `animationend`;
respect `prefers-reduced-motion` while keeping dismissal reliable. Use concise copy,
for example “SECJ3104 marked as Taken”. Render message text safely. Use green only
for a confirmed successful operation, blue for information, amber for warnings and
red for danger. Toasts supplement the page: never put the only Undo action in a
toast, and keep save failures in durable, accessible error feedback.
React features should reuse `apps/web/src/components/feedback/useToastNotifications.ts`
and `ToastStack.tsx` instead of implementing separate toast queues or styles.

### 3.3 Colors must mean the same thing everywhere

- **Burgundy:** shared navigation, links, selected navigation state, and primary actions.
- **Blue:** inspectable informational emphasis where a feature semantically requires it; it is not the current default action color.
- **Green:** completed item or successful operation.
- **Amber:** warnings, unverified/incomplete details, conditional states.
- **Red:** validation errors and destructive consequences; never decorative.
- **Slate:** neutral, remaining, empty, or locked items.
- **Purple (limited to future simulations):** a visually distinct hypothetical change; not part of the default navigation palette.

The pathway node state color mappings in §10 override generic associations when representing academic states. Include a status label with each node.

---

## 4. Tailwind CSS integration and theme tokens

### 4.1 Version policy

- **New foundation:** prefer **Tailwind CSS v4 with the official Vite plugin** and CSS-first `@theme` configuration.
- **Existing application:** inspect `package.json`, CSS entry points, Vite config, and plugins. If Tailwind v3 is already installed, **keep the working setup** unless a version migration has been approved as a separate task. Recreate these tokens using `theme.extend.colors` in `tailwind.config` for v3.
- Do **not** mix v3 `@tailwind base/components/utilities` setup with v4's CSS-first `@import "tailwindcss"` in one new stylesheet.
- The Tailwind and React versions must be compatible with the existing app; do not pin speculative package versions in feature branches.

### 4.2 New Tailwind v4 + React/Vite foundation (FOUNDATION owner only)

Install at the **web app's** package boundary, following the repository's package manager/workspace conventions:

```bash
npm install tailwindcss @tailwindcss/vite
```

If the project uses pnpm/yarn or a workspace, use its existing package manager and proper workspace command. The existing React plugin should be retained:

```ts
// apps/web/vite.config.ts (illustrative; merge into existing plugins)
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
```

Create one web-app global CSS entry (for example `apps/web/src/styles/global.css`), imported **once** by the React entry point:

```css
@import "tailwindcss";

@theme {
  --color-app-bg: #faf6ee;
  --color-surface: #ffffff;
  --color-surface-subtle: #f0e9da;
  --color-heading: #1a1a1a;
  --color-body: #555555;
  --color-muted: #555555;
  --color-subtle: #70645e;
  --color-outline: #ddd3c3;
  --color-brand: #6b1d2f;
  --color-brand-hover: #521624;
  --color-accent: #6b1d2f;
  --color-accent-hover: #521624;
  --color-focus: #6b1d2f;
  --color-action: #6b1d2f;
  --color-action-hover: #521624;
  --color-nav-background: #6b1d2f;
  --color-nav-divider: #521624;
  --color-nav-inactive: #b88b96;
  --color-nav-active-indicator: #faf6ee;

  --color-success-text: #166534;
  --color-success-bg: #f0fdf4;
  --color-warning-text: #92400e;
  --color-warning-bg: #fffbeb;
  --color-danger-text: #b91c1c;
  --color-danger-bg: #fef2f2;
  --color-info-text: #1d4ed8;
  --color-info-bg: #eff6ff;

  --font-sans: Outfit, ui-sans-serif, system-ui, sans-serif;
}

:root {
  --color-progress-surface: linear-gradient(135deg, #0f172a 0%, #1e293b 58%, #334155 100%);
}

@layer base {
  html {
    font-family: var(--font-sans);
  }
  body {
    background: var(--color-app-bg);
    color: var(--color-body);
  }
}
```

**Resulting utilities** include `bg-app-bg`, `bg-surface`, `text-heading`, `text-muted`, `border-outline`, `bg-brand`, `hover:bg-brand-hover`, `text-accent`, `ring-focus`, `bg-warning-bg`, and `text-warning-text`.

**Font availability:** The existing web application uses `Outfit` with system fallbacks. Reuse the installed app font; avoid adding an unsolicited runtime dependency or external font request.

**Tailwind v3 note:** the CSS `@theme` block is a v4 example, not something to paste into v3. With v3, map the same token names/values in `tailwind.config` and keep the existing `@tailwind` directives.

### 4.3 Tailwind usage rules for all programmers

1. Prefer semantic utilities such as `text-heading`, `bg-surface`, and `border-outline` over raw values like `bg-[#F8FAFC]`.
2. Use shared primitives for repeated components instead of independently styling every card/button/input.
3. Use a `cn(...)`-style class helper **only if installed or agreed as part of shared setup**; never add a utility library to solve a one-off styling problem.
4. Use **literal class strings or static variants**, not runtime-built `bg-${status}-500`; dynamic Tailwind class construction can be omitted by the compiler.
5. Avoid arbitrary spacing/width values unless needed for the graph canvas or a documented exception.
6. No `!important` overrides or global CSS patches to work around a poorly composed component.
7. Third-party UI (Clerk, React Flow) should be themed via supported interfaces or scoped styles. Do not edit dependency files or destabilize its interaction/accessibility behavior.
8. Use existing icon tooling; prefer one consistent line-icon family (for example Lucide) **only if approved/installed**. Text labels must remain.
9. Do not introduce dark-mode classes or a theme switcher in Sprint 1. Dark mode may be planned as a later enhancement.

---

## 5. Typography and content hierarchy

| Element | Recommended Tailwind classes | Notes |
| --- | --- | --- |
| Page title | `text-2xl md:text-3xl font-semibold tracking-tight text-heading` | One clear page-level `<h1>` |
| Section title | `text-lg md:text-xl font-semibold text-heading` | Prefer sentence case |
| Card title | `text-base font-semibold text-heading` | Short and scannable |
| Body | `text-sm md:text-base leading-6 text-body` | Default readable content |
| Helper text | `text-sm leading-5 text-muted` | Form instructions and explanations |
| Metadata | `text-xs md:text-sm text-muted` | Noncritical timestamps/identifiers |
| Form label | `text-sm font-medium text-heading` | Always visible, never placeholder-only |
| Numerical KPI | `text-2xl md:text-3xl font-semibold tabular-nums text-heading` | Clearly label units |

**Writing style:** plain English in the initial implementation, with terms that students understand. Example: *Academic Records* rather than *AcademicRecord CRUD*. Keep labels consistent across modules. Localize later through a planned i18n approach rather than hardcoded inconsistent language switches.

Use short action labels: **Save profile**, **Update records**, **View offerings**, **Explore pathway**, **Sign out**. Error messages should state what happened and what the student can do next.

### 5.1 Typography and readability (mandatory)

Added by S2-INT-003 after users reported eye strain on dense tables. **This section is binding for every screen** (student, coordinator, admin, auth, landing, toasts, dialogs and module pages). The Tailwind classes in the table above are illustrative; where they differ from the minimums below, the minimums win.

**Single source of truth:** the tokens live once in `apps/web/src/app/typography.css` (`:root`). Feature CSS only consumes them with `var(--font-size-...)`. Never redefine a token in a feature stylesheet, and never type a raw `font-size` below the minimums.

| Token | Value | Applies to |
| --- | --- | --- |
| `--font-size-small` | 12px | Absolute minimum. Badges, pills, ids, captions, hints, `kbd`. Never body or table text |
| `--font-size-label` | 13px | Form labels, legends, definition terms (`dt`), secondary table actions |
| `--font-size-table-head` | 13px | Table column headers (`thead th`) - minimum |
| `--font-size-table` | 14px | Table body cells and row headers (`td`, `tbody th`) - minimum |
| `--font-size-control` | 14px | Inputs, selects, textareas, buttons, compact body text |
| `--font-size-body` | 15px | Default reading text, card paragraphs |
| `--font-size-subject-name` | 15px | Subject name (primary line) in tables and lists |
| `--font-size-subject-code` | 13px | Subject code (secondary line, muted) |
| `--font-size-metric` | 20px | Numbers in tables and metric tiles |
| `--line-height-table` | 1.5 | Table text |
| `--line-height-body` | 1.55 | Reading text |
| `--control-min-height` | 44px | Minimum height of every input, select and button |
| `--color-muted-text` | #555555 (dark theme: #bca2ac) | Muted text. 6.2:1 or better on every surface; WCAG AA needs 4.5:1 |

**Rules**

1. Nothing renders below 12px, including badges and pills. Table body text is at least 14px, table headers at least 13px, labels at least 13px, form controls at least 14px and 44px tall.
2. Inline chips inside table cells (pills, ids, `code`, buttons) may use `--font-size-small` (12px) but no less.
3. Subjects show the **name first** (`--font-size-subject-name`, heading colour) and the **code second** (`--font-size-subject-code`, `--color-muted-text`). Never lead with the code.
4. Numbers (credits, counts, percentages) are right-aligned with `font-variant-numeric: tabular-nums`.
5. Table line-height is `var(--line-height-table)`; cell padding is at least 14px vertical for dense data tables.
6. Muted text uses `--color-muted-text`, never a lighter grey. Do not lower contrast with opacity on text.
7. Wide tables scroll inside their own region (`overflow-x: auto`); the page must not scroll horizontally at 320px or 375px.
8. The interactive pathway graph may scale with its zoom control, but text that stays at a fixed size must respect the 12px minimum.

**Do / don't**

```css
/* Do */
.my-table td { font-size: var(--font-size-table); line-height: var(--line-height-table); }
.my-table th { font-size: var(--font-size-table-head); }
.my-field input { min-height: var(--control-min-height); font-size: var(--font-size-control); }
.my-code { font-size: var(--font-size-subject-code); color: var(--color-muted-text); }

/* Don't */
.my-table td { font-size: 11px; }              /* below the minimum */
.my-badge { font-size: .7rem; }                /* small rem/em hide the same mistake */
.my-note { color: #999; }                      /* fails AA contrast */
:root { --font-size-table: 12px; }             /* redefining a token in a feature file */
```

**New screens must use the tokens; never hard-code font sizes below the minimums.** Automated guard: `tools/ui/readability.mjs` (`assertReadable(page, label)`) fails a UI test if any visible text has a computed size below 12px, table body cells below 14px or table headers below 13px. It runs inside the admin, coordinator, integration, pathway and P001 Sprint 2 UI harnesses; call it in any new UI test. Set `READABILITY_COLLECT=1` to list all offenders instead of stopping at the first failure.

### 5.2 Table toolbar (mandatory)

Every data table that is filtered, searched or sorted uses the shared toolbar in `apps/web/src/components/table-toolbar/TableToolbar.tsx` (`TableToolbar`, `SegmentedFilter`, `SearchField`, `FilterMenu`, `ClearFilters`). Do not build a one-off filter bar; new tables must use the shared component. It follows the TailAdmin table toolbar in light mode with the burgundy brand. Record: S2-INT-004.

**Anatomy** (one row, `flex flex-wrap items-center gap-3`, order: tabs, menus, search)

| Part | Spec |
| --- | --- |
| Segmented tabs | The one primary status of the table, 2 to 4 options (All / Active / Suspended). Grey track (`#f3f4f6`, rounded 8px, 2px padding, 2px gap), equal-width buttons 40px tall, rounded 6px, 14px medium. Selected: white, dark text, subtle shadow. Unselected: muted text, darker on hover. Grows (`flex: 1`). `role="group"` with `aria-pressed` buttons |
| Search | Leading magnifier icon, 44px tall, rounded 8px, 1px `#d1d5db` border, white, subtle shadow. Focus: burgundy border and 3px burgundy 20% ring. About 280px from 641px wide; full width on its own last row on mobile. The visible label is the placeholder; the accessible label is a screen-reader span (`getByLabel` works) |
| Filter menu | Button with sliders icon and label, 44px tall, rounded 10px, `#d1d5db` border, 14px medium. Shows the selected value instead of "Filter" when one filter is set ("Filter: 2 selected" for several). Popover is 12rem wide, rounded 12px, border, large shadow, 6px padding, never wider than the viewport minus 32px. Group heading is uppercase muted text at 12px (the typography minimum); option rows are 40px tall, rounded 8px, hover and selected `#f3f4f6`, selected is medium weight |
| Sort menu | Same dropdown (`icon="sort"`, `showValue`, `noAll`) showing "Sort: value". The burgundy "changed" border shows only when the sort differs from its default (the first option, or `defaultValue`). On phones (≤640px) the "Sort: " prefix and the chevrons are visually hidden (the accessible name keeps them) and an idle Filter shows only its icon, so Filter and Sort share one row (S4-P004-013) |
| Clear filters | Underlined burgundy link, shown only while a filter or search is active |

**Behaviour and accessibility.** The menu button has `aria-haspopup="menu"` and `aria-expanded`; options are `menuitemradio` with `aria-checked` inside labelled groups. Arrow keys, Home and End move between options; Escape closes and returns focus to the button; Tab closes; an outside click or a selection closes. Selecting a filter resets the table to page 1. Server-side filters map straight onto the controls (do not change query semantics); filter client-side only when the whole data set is already loaded.

**Tabs or menu?** Tabs are for the single primary status with at most four options. Secondary filters (role, class type, flags) and sorting go in menus. If the primary status has more than four values, put the four most common in the tabs and the rest in a menu group (see the coordinator subjects table, "Other decisions").

**Guard.** `assertReadable` in `tools/ui/readability.mjs` also fails when a `.tt-search` or `.tt-menu-button` is under 44px or a `.tt-segment` is under 40px.

**Tables that currently use it:** admin Users & Access (tabs by access, role and invitation-status menu, search) and Audit Log (event-type tabs plus date fields), coordinator forecast Subjects (decision tabs, Filter and Sort menus, search), coordinator Student data snapshots and Forecasts list (source or status tabs, Sort menu, search; icon row actions) and the student offerings subject search. Tables with no filters today (semesters, faculties, learning centres, coordinator assignments, offering decisions, records) adopt the component the moment they gain filtering.


### 5.3 Modal close button (mandatory)

Every modal has a Close button shaped as an **X icon at the top right of its title row**, never only a text "Close" at the bottom. A user must be able to close a long modal without scrolling to its end. Record: S3-P004-018.

- **Component.** Put the title inside `DialogHead` from `apps/web/src/components/dialog/DialogHead.tsx`: `<DialogHead onClose={onCancel} disabled={busy}><h2 id={titleId}>Title</h2></DialogHead>`. A subtitle or code line can sit next to the heading inside it.
- **Look.** 44px square, transparent, 20px X stroke in muted text, light grey on hover, 3px focus ring. Accessible name "Close" through `aria-label` and the tooltip (`title`); no visible text.
- **Sticky.** The title row sticks to the top of the dialog while the content scrolls. The dialog sets `--dialog-pad` to its own padding so the row covers it (`.admin-reason-dialog` 24px, 20px on mobile; `.planning-dialog` 20px; `.progress-details` 24px).
- **Behaviour.** The X does exactly what Escape does: `onClose` or the dialog's Cancel. It is disabled while a save is in flight. Read-only dialogs (`ReadOnlyDialog`) have only the X and focus it on open; dialogs that record something keep their Cancel and confirm buttons at the bottom as well.
- **Used by:** coordinator `ActionDialog` and `ReadOnlyDialog` (View students, Pickers), admin `ReasonDialog`, `AddUserDialog` and academic setup `SetupForm`, the planning Move and confirm dialogs, and student subject details. The records detail editor already has its own top X (`p001-records-dialog__close`) and keeps it.

### 5.4 Icon buttons for repeated controls (mandatory)

Refresh, Previous page and Next page are **icon buttons**, not text buttons. Use `IconButton` (`icon="refresh" | "previous" | "next"`) and `PagerButtons` from `apps/web/src/components/icon-button/IconButton.tsx`. Record: S3-P004-018.

- 44px square, 1.5px outline, rounded 8px, 20px stroke icon; brand colour on hover; faded and not clickable when disabled.
- The text name stays as the `aria-label` and tooltip ("Refresh", "Refresh plan", "Previous", "Next", "Previous coordinators"), so screen readers and tests find the same name.
- Every pager uses `PagerButtons page={page} pages={pages} onPage={setPage}`; pass `noun` when one screen has two pagers.
- A refresh offered as the way out of an error or a warning ("Refresh plan" in the out-of-date notice, "Refresh current semester" after a failure) stays a text button, because there it is the message's call to action.


### 5.5 Staff page heading and menu (mandatory)

Admin and coordinator pages share one header pattern. Record: S3-P004-014, S3-P004-019.

- **Top bar:** the role badge (`admin-admin-badge`) only. No breadcrumbs and no "… WORKSPACE" eyebrow.
- **Page heading:** above the cards, never inside one (`admin-page-heading`). It holds the h1, one short muted sentence, and the page's main actions on the right (for example the Refresh icon and "Add user"). Setup pages get this from `SetupCard`'s `title`, `description` and `action`.
- **Cards:** no card title that repeats the page heading (for example "Users and invitations" under "Users & Access", or "Forecast data setup"). Give such a card an `aria-label` instead. A card keeps its own heading only when it is a distinct section of the page (for example "Curriculums" on Programmes, "Decisions and picks" on Offering History).
- **Sidebar menu:** plain links, with no "WORKSPACE" caption. Only a group of several related pages keeps a collapsible heading (admin "Academic setup"). A group with one link renders as that link alone.

---

## 6. Spacing, shape, and elevation

Use the default Tailwind spacing scale (4px base steps where appropriate):

| Usage | Default |
| --- | --- |
| Page horizontal padding | `px-4 sm:px-6 lg:px-8` |
| Main content width | `max-w-7xl mx-auto` |
| Standard section separation | `space-y-6 lg:space-y-8` |
| Standard card padding | `p-4 sm:p-6` |
| Card grid gap | `gap-4 lg:gap-6` |
| Form vertical field gap | `space-y-4` |
| Standard input/button minimum height | `min-h-11` (44px) |
| Card border/radius | `border border-outline rounded-xl` |
| Card shadow | `shadow-sm` only where it helps hierarchy |
| Buttons/inputs radius | `rounded-lg` |

Avoid heavy drop shadows, gradients, glassmorphism, glowing text, and decorative patterns on routine pages. **One visual accent at a time.**

---

## 7. Layout and navigation system

### 7.1 Shared application shell (FOUNDATION owner)

- **Desktop:** a clear sidebar navigation plus main content. A typical sidebar is `w-64`; content uses a consistent max width.
- **Mobile:** a compact header with an accessible menu; the main content becomes a single column. No permanently visible 256px sidebar.
- **Persistent layout:** navigation, header, user identity/menu, content region; optional breadcrumb where helpful.
- **Role-aware navigation:** student, Academic Coordinator, and System Administrator destinations should be visibly appropriate **and backed by server-side authorization**. Hiding an item is not a security boundary.
- **Sprint boundary:** show future modules only as clearly unavailable/coming-soon destinations **if the product deliberately calls for them**; no misleading clickable mock functions.

**Student-facing main navigation:**

1. **Overview** — current academic situation and next action.
2. **Academic Records** — profile and academic subject history.
3. **Semester Planner** — coordinator-confirmed offerings for the next semester (student picks) and later eligible choices/recommendations.
4. **My Pathway** — the prerequisite tree and, in later sprints, timeline and simulations.

**Coordinator/admin navigation:** professional, functional titles. Do not apply game UI metaphors to validation workflows, role management, audit data, or class forecast decisions.

**Current role navigation palette (user-directed 2026-10-30):** The student
sidebar and mobile navigation header use solid burgundy `#6B1D2F`, white brand and
active text, inactive labels/icons `#B88B96`, cream active indicators `#FAF6EE`,
and divider `#521624`. The requested inactive color has approximately **3.89:1**
contrast against the burgundy base, below the 4.5:1 normal-text target; retain the
specified color and document this known limitation rather than silently changing
it. Administrator navigation uses the existing Degree Progress card's dark slate
gradient with cream active item/indicator; its inactive links use `#ebe0e3`
and its group heading and captions `#d4b5be` (at least 5.5:1 across the
gradient, S3-P004-025). Coordinator navigation uses an inverse
cream surface with burgundy active text/indicator and dark readable inactive text;
this applies to navigation only and does not invert page/card surfaces. Do not use
the student inactive pink on the light coordinator navigation.

Primary actions across these roles use burgundy `#6B1D2F`, white text, and hover
`#521624`. Secondary actions are transparent or cream with a 1.5px burgundy
border/text and hover surface `#F0E9DA`. Keep actual action labels specific to the
workflow; examples like “BUY NOW” or “Learn More” only illustrate button roles.

### 7.2 Typical page skeleton

```tsx
export function ExamplePage() {
  return (
    <main className="min-h-screen bg-app-bg text-body">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-heading md:text-3xl">
            Academic Records
          </h1>
          <p className="text-sm text-muted">
            Maintain your self-reported academic history.
          </p>
        </header>
        <section aria-label="Academic records" className="rounded-xl border border-outline bg-surface p-4 shadow-sm sm:p-6">
          {/* Only the selected programmer's in-scope content belongs here. */}
        </section>
      </div>
    </main>
  );
}
```

If the shell already owns `<main>`, padding, or background, **do not nest another global shell** in feature pages. Use the existing shell and only render the page's content.

---

## 8. Standard components and states

**Shared component ownership:** FOUNDATION owns reusable design primitives, where available. Feature programmers import them; if a primitive is missing, request it or use small local markup without editing unrelated shared styles. P004's Clerk authentication work should consume the foundation's shell rather than unilaterally redesigning it.

| Component | Appearance and interaction |
| --- | --- |
| `Button` primary/action | Burgundy `--color-action` fill, white text, `--color-action-hover`, rounded-lg, visible focus, minimum 44px height |
| `Button` secondary | Transparent or white/cream background, 1.5px brand border and text, cream hover, visible focus |
| `Button` Cancel/destructive | Red `--color-cancel` fill for explicit Cancel; red foreground/confirm action for destructive consequences |
| `Card` | White, 1px neutral outline, rounded-xl, subtle shadow |
| `Input` / `Select` | Visible label, white fill, neutral outline, error/help text, focus ring |
| `Badge` / `StatusChip` | Soft fill, dark readable text, label and optional icon |
| `Alert` | Soft colored background, icon/heading/message, next-step guidance |
| `Modal` / `Drawer` | Keyboard-accessible, correctly labeled, focus-managed; use established primitives |
| `Table` | Clear headers, good numeric alignment, overflow handling on small screens |
| `Skeleton` | Reserved space appropriate to actual layout; `aria-busy` or equivalent for meaningful regions |
| `EmptyState` | Explicit zero-results explanation and helpful next action |

### 8.1 Primary button example

```tsx
<button
  type="submit"
  className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[var(--color-action)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-action-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
>
  Save profile
</button>
```

`disabled` controls must provide accessible context as needed: explain *why* a button is unavailable (for example, required fields missing). Do not rely on reduced opacity alone to communicate important states.

### 8.2 Labeled input example

```tsx
<div className="space-y-1.5">
  <label htmlFor="weekly-work-hours" className="block text-sm font-medium text-heading">
    Weekly working hours
  </label>
  <input
    id="weekly-work-hours"
    name="weeklyWorkHours"
    type="number"
    min={0}
    inputMode="numeric"
    aria-describedby="weekly-work-hours-help"
    className="block min-h-11 w-full rounded-lg border border-outline bg-surface px-3 py-2 text-sm text-heading outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-focus"
  />
  <p id="weekly-work-hours-help" className="text-sm text-muted">
    Enter an estimate of your typical weekly working hours.
  </p>
</div>
```

Add `aria-invalid`, field-specific descriptions, and semantic validation error text when the input is invalid; associate messages with the correct field. Browser minimum constraints are not a substitute for server validation.

### 8.3 Mandatory UI states

Every data-dependent feature should explicitly consider:

- **Loading** — meaningful skeleton/spinner text and stable layout.
- **Empty** — explain no information was found and suggest a relevant next action.
- **Validation error** — show an actionable message close to the invalid control.
- **Server/network error** — give a retry or safe recovery path.
- **Saved/success** — concise feedback that does not imply official verification.
- **Permission denied** — a clear access-denied view rather than a broken route.
- **Missing prerequisite/insufficient information** — explain uncertainty without inventing a rule.

Use real state management and truthful feedback; do not show success before a save has succeeded.

---

## 9. UX patterns by programmer and module

### P001 — Academic Profile and Subject Records (UC03, UC04)

- Use a **guided, concise form** with clear sections: programme/curriculum, employment commitments, weekly work/study availability.
- Show previously entered values; distinguish edit mode from read-only summaries when helpful.
- Academic record rows/cards should show subject code, name, status, and required exemption details.
- Use clear status words: **Completed, Exempted, Failed, Withdrawn**. Exemption-credit recognition is a distinct concept; do not infer awarded credits from a status badge.
- On mobile, records can become stacked cards. Keep editing controls obvious and accessible.

### P002 — Semester Offerings (UC08)

- Header should identify **academic year**, **semester 1/2/3**, and derived **semester type** (Normal/Short).
- Display only subjects confirmed by the coordinator for the student's programme, learning centre and the **next** semester (S2-P004-006). Show subject code, subject name, credit hours, prerequisite display and picked state.
- If nothing is confirmed, show "Offerings not yet confirmed by the coordinator" and disable picking.
- Show the coordinator's pick deadline. After it, show picks read-only with "Picking is closed".
- Show the remaining allowance (subjects and credits left against the semester limits) and hide subjects the student already passed. Prerequisites are a display aid only.
- The header semester is the target (next) semester set by the system current semester, not by the student.
- Students never see other students' picks.
- Coordinator view (Offering Decisions): per subject show the pick count and the list of pickers (name, matric number, current semester, credits completed, intake once recorded), seniority order by default with a name sort option, beside the forecast and the implied classes versus optimal 25. Label the ordering as a display aid; the coordinator decides. Treat names as personal data: no sharing outside the assigned coordinator view.
- Use search/filter only when useful; avoid dense multi-step screens for a short list.
- Label offerings **"Confirmed by coordinator"** in copy and badges (`CONFIRMED_OFFERING_LABEL`). Never imply official registration or a guaranteed timetable (`CONFIRMED_OFFERING_NOTICE`). The word "student-reported" no longer applies to offerings (it still applies to academic records).
- If no subjects are picked, explain that picking from the confirmed list is needed before later recommendations can be generated.
- Do not build eligibility or recommendation algorithms as part of this Sprint 1 UI.

### P003 — Interactive Academic Pathway (UC17)

- The tree may use **subtle game-inspired connected nodes**, but must remain a legitimate academic information visualization: legible codes, clear prerequisites, simple interactions.
- Provide zoom, pan, fit-to-view and a visible legend when supported by the feature scope.
- Each node needs subject code/name, visible status, and clear differentiation from other states.
- Required prerequisite connections should not resemble optional/advisory prior-knowledge relationships.
- Offer a **keyboard-friendly accessible list/tree fallback** if React Flow visualization is difficult to use.
- A selected node can reveal basic details within the UC17 prototype contract; do not prematurely implement the UC18 exploration engine, future semester schedule, or what-if simulator.

### P004 — Authentication (UC01, UC02)

- Signup/login pages should look trustworthy and familiar: minimal distraction, clear purpose, visible institution-email requirement for student signup.
- Use Clerk's supported appearance customization hooks where possible; do not rebuild authentication security or verification flows from scratch.
- Keep errors useful but avoid exposing secrets or whether privileged internal accounts exist.
- Confirm successful login with clear destination; student onboarding can direct to mandatory profile setup without implementing P001 forms.
- Authentication and role routing **must** be enforced by the backend; UI elements are not sufficient access control.

### Later sprint coordinator/admin UI

- Forecasts: readable tables, dataset dates, coverage warnings, version status and review actions.
- Administration: searchable role/access tables and unambiguous destructive or security-sensitive confirmations.
- Keep the same visual tokens but favor auditability and information density over decorative graphics.

---

## 10. Interactive pathway visual language

Status styles should be distinguishable by **label + shape/icon + color**, not color alone:

| Academic pathway state | Suggested style | Required textual label |
| --- | --- | --- |
| Completed | soft green, check icon | **Completed** |
| Exempted | soft cyan, certificate/check mark | **Exempted** |
| In progress | soft amber, progress indicator | **In progress** |
| Eligible | soft blue, solid accent edge | **Eligible** |
| Locked | subdued slate, lock icon | **Locked** |
| Recommended | soft teal, recommendation marker | **Recommended** |
| Remaining / not started | white/slate border, neutral text | **Not started** |
| Hypothetical (later sprint) | purple dashed border, explicit scenario banner | **Simulation** |

**Status priority:** statuses can overlap conceptually (for example, an eligible subject might be recommended). Represent the student's **actual academic status** as the base and supplementary recommendation as a separate chip/marker; do not erase one state in favor of another.

**Prerequisite edges:** mandatory = solid line; advisory prior-knowledge = dashed line (only where source data differentiates these); selected dependency = highlighted line. Use an accessible accompanying textual list.

**Interaction model:**

- Provide clear visible focus and selected states.
- Ensure keyboard access to subject details via accessible fallback even if canvas keyboard traversal has limitations.
- Do not make double-click or drag-and-drop the only way to inspect a subject.
- Prefer inspect-on-select to complex animations or hidden gestures.
- Support zoom without hiding the user's location in the graph; provide **Fit view**.
- Respect `prefers-reduced-motion`; avoid gratuitous pulse/glow effects.

In Sprint 1 UC17, graph status data must reflect actual available records and clearly labeled sample fixtures only in isolated demos/tests. Do not hardcode a fictitious transcript as a real student's progress.

---

## 11. Responsive behavior

**Mobile-first baseline:** 320px minimum practical viewport test, then test representative widths around 375px, 768px, 1024px, and 1440px. Breakpoints should respond to the actual content, not only device names.

| Area | Narrow screens | Wide screens |
| --- | --- | --- |
| Navigation | Compact menu/header | Persistent sidebar if useful |
| Page layout | Single-column stacked sections | 2–3 columns where meaningful |
| Forms | Single-column fields, full-width primary action | Logical 2-column groups only if scannability improves |
| Academic records | Stack records as cards or horizontal table scroll with headers preserved | Compact, readable table |
| Semester offerings | Searchable list/cards, large selection target | Table or multi-column list |
| Pathway | List fallback or simplified graph with obvious zoom controls | Full graph/canvas with details pane |
| Metrics | 1–2 per row with visible labels | 3–4 per row where space allows |

No horizontal **page-level** overflow. For a genuinely wide table or graph, provide a local scroll/pan container and a non-visual alternative as appropriate. Admin tables (`.admin-stack`: setup tables through `SetupTable`, Users & Access, access history) instead stack each row at 600px and below, with the column heading shown beside each value from the cell's `data-label`; give every cell of a new admin table a `data-label` (empty for an actions cell). Record: S3-P004-026. Buttons and selectable controls should have practical touch target sizes (use `min-h-11`; ensure sufficient width/spacing).

---

## 12. Accessibility and inclusive HCI requirements

Target **WCAG 2.2 AA** as a design goal; manually check critical screens and use automated tools as supporting evidence rather than a complete guarantee.

**Minimum review checklist:**

- [ ] Every input has a visible label and appropriate help/error association.
- [ ] Every control is operable via keyboard; focus indicators are obvious and not clipped.
- [ ] Text and essential UI elements have adequate contrast for their intended use.
- [ ] Status is not communicated by color alone; the label is readable by assistive technologies.
- [ ] Heading hierarchy, landmarks, table headers, and button names are semantic.
- [ ] Errors explain the action required; focus moves sensibly after form errors or route transitions.
- [ ] Accessible names are provided for icon-only actions such as zoom, menu, remove, and logout.
- [ ] At 200% browser zoom, content remains usable and text does not overlap or disappear.
- [ ] `prefers-reduced-motion` is respected for nonessential animations.
- [ ] React Flow provides an accessible textual list fallback, and its graph is not the only route to information.
- [ ] Asynchronous save/error states are communicated to assistive technologies where appropriate.

Do not remove focus outlines without supplying an equal-or-better visible focus style.

---

## 13. Shared files, naming, and owner coordination

**Illustrative structure** (adapt to the real repository; do not overwrite existing architecture):

```text
apps/web/src/
  styles/
    global.css                   # Tailwind import + semantic design tokens (FOUNDATION)
  components/ui/                 # Shared primitives (FOUNDATION)
    Button.tsx
    Card.tsx
    TextField.tsx
    StatusChip.tsx
    Alert.tsx
    EmptyState.tsx
  app/                           # Shared shell/nav (FOUNDATION)
  features/
    auth/                        # P004 (Clerk UI)
    profile/                     # P001
    records/                     # P001
    offerings/                   # P002
    pathway/                     # P003
```

**Change rules:**

- `global.css`, shared `components/ui`, root layout, and Tailwind/Vite configuration are FOUNDATION-owned.
- Feature owners should use the shared primitives and tokens, not duplicate them with slightly different hex values.
- If a shared token/component is missing, coordinate a small foundation PR rather than changing it concurrently in four branches.
- Keep feature CSS scoped if necessary (e.g. React Flow canvas); avoid generic global overrides like `.node`, `button`, or `input` that could affect other modules.
- Keep component names PascalCase; feature modules colocate their view, state, tests, and local helpers.
- Shared theme changes require impact review on **all four programmer-owned areas** and a per-change record following `implementationguide.md`.

---

## 14. UI review and definition of done

A frontend change is **ready for human review** when all applicable items below are satisfied:

### Plan
- [ ] Owner, selected sprint use case(s), and expected UI behavior recorded in `docs/changes/<id>.md`.
- [ ] Existing tokens, reusable primitives, and related screens inspected.
- [ ] Required loading/empty/error states and accessibility cases included in acceptance criteria.

### Implementation
- [ ] Uses **this light theme's semantic tokens** and approved shared components.
- [ ] Has correct responsive behavior at representative narrow and wide widths.
- [ ] Labels, statuses, copy, and data provenance are clear.
- [ ] All interactive elements have keyboard/focus/disabled/error behavior where applicable.
- [ ] Does not alter another programmer's functionality or implement later-sprint workflows.

### Review
- [ ] Actual lint, typecheck, test, and build results recorded (or explicit blockers).
- [ ] Relevant pages visually checked at mobile + desktop sizes; screenshots can be attached to the change record or PR where practical.
- [ ] Keyboard, labels, and color-contrast checks performed on key components.
- [ ] No horizontal page overflow, broken wrapping, misleading statuses, or clipped dialogs.
- [ ] Human approval marked **pending** until a human reviewer actually approves.

### Changelog
- [ ] Changed files, user-visible changes, technical notes, tests run, known limitations, and any shared-file impacts recorded.
- [ ] Any new reusable token or component is documented here and coordinated with the foundation owner.

**Do not mark a UI change complete merely because it looks polished in a screenshot.** Required functions, real interaction, error behavior, and security constraints remain defined by the sprint and implementation guides.

---

## 15. Recommended Codex prompt

**For a single developer, e.g. Programmer 4:**

```text
Read sprint1.md, implementationguide.md, and themeguide.md completely.
Implement ONLY Programmer 4 (P004) Sprint 1 tasks (UC01 and UC02).
Follow PLAN -> IMPLEMENTATION -> REVIEW -> CHANGELOG for every change.
Use the shared Tailwind light-mode theme and existing design components.
Do not change other programmers' modules or the shared design system without
coordination. Run the available tests and report actual results and blockers.
```

Replace `Programmer 4 (P004)` and `UC01 and UC02` with the relevant scope for other developers. The scope-selection instruction in `sprint1.md` remains authoritative.

---

## 16. Reference documentation

- Tailwind CSS (official): https://tailwindcss.com/docs/installation/using-vite
- Tailwind CSS theme variables: https://tailwindcss.com/docs/theme
- Tailwind CSS colors: https://tailwindcss.com/docs/colors
- Tailwind CSS v3-to-v4 upgrade guide: https://tailwindcss.com/docs/upgrade-guide
- WCAG 2.2 (W3C): https://www.w3.org/TR/WCAG22/

**Final design rule:** A student should immediately understand **where they are, what is actionable, what is uncertain, and what remains a hypothetical plan**. All programmers must reinforce that understanding with the same visual language.
