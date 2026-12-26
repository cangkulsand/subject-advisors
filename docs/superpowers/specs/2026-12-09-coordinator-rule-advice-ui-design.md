# Coordinator rule-based advice: UI design

- **Date:** 2026-12-09
- **Sprint:** 3. Replaces the AI advice panel on Subjects Offered (spec `2026-11-30-coordinator-ai-advice-design.md`).
- **Model:** `docs/proposals/2026-12-05-coordinator-rule-based-advice.docx`. No AI anywhere in this feature.
- **Status** — Implemented locally in [S4-P004-032](../../changes/S4-P004-032-numbered-offering-advice.md) with R9 and R10 enabled, the on-demand robot and the Sharhan credit. The original sprint split below is historical.
- **Mockup:** `rule-advice-mockup.html` (session scratchpad; static, fictional data, light and dark, desktop and 375px). Add `?only=light-trace` (or `light-panel`, `light-rules`, `light-states`, `dark-…`) to see one section.

## 1. Scope

Sprint 3 rules: gates R1 to R5, decisions R6, R7, R8, R11, classes R12 to R15, order R16 (levels 1, 2, Offer, 6, 7), warnings W1 to W4, settings T1 = 2 and T4 = 30%. R9, R10, T2, T3 are shown only on the rules page, marked **Coming later**.

Three screens:

| Screen | Where it lives | Who |
|---|---|---|
| Advice panel | Subjects Offered, above the subjects card (same slot as today's panel) | Coordinator, admin using View as |
| "Why?" trace | Dialog opened from a panel row | Same |
| Advice Rules | Its own page: `/coordinator/advice-rules` and `/admin/advice-rules` | Coordinator and admin |

**Why the rules view is a page, not a dialog.** The admin menu has no Subjects Offered, so a dialog opened from the panel would never reach an admin. A page has a URL that can be cited in the report, and it is where the settings become editable later. The panel and the trace each link to it (**Rules**, **All rules**); the forecast scope is in the URL, so Back returns to the same forecast and the coordinator can run **Advise me** again. One component (`AdviceRulesPage`) serves both routes.

Menu changes:
- Coordinator (`CoordinatorRoutes.tsx`): new single-link group after Subjects Offered: **Advice Rules**, `/coordinator/advice-rules`. Add the title to `pages`.
- Admin (`AdminShell.tsx`): new link at the end of **Academic setup**: **Advice Rules**, `/admin/advice-rules`.
- Icon: new `rules` path in `staff-navigation.tsx` (a checklist: `M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2`).

## 2. Design decisions

1. **One ordered list, not three lanes.** The model gives one order (R16). Rows are grouped under four plain headings in that order.
2. **Advice on demand (owner decision, 26 December 2026).** Keep **Advise me**. Each click opens the panel and requests one rule calculation. Keep the blue gradient, ⓘ explanation, robot and mint loading bar. Show **Powered by Sharhan’s rule engine** below the result.
3. **Rule IDs stay out of the panel.** They appear as a small muted tag at the end of each line in the trace and on the rules page only.
4. **The apply button is named by what it saves.** **Approve** or **Don't offer**. Once the saved decision matches, the button is replaced by the saved status. "Needs a check" has no apply button; it gets **Show in table**.
5. **The trace is a dialog.** It needs room for the numbers and about 15 lines; inline expansion would bury the list at 30+ subjects.
6. **Sentences are built from rule id + numbers.** The API sends ids and values; the wording lives in one shared module so tests and the comparison study use the same text.
7. **Symbols (E, U, MIN) never show.** Plain words only: eligible, uncertain, near graduation, waiting on a prerequisite, minimum, break-even, normal, exception.

## 3. Names

| Model | UI label | Filter chip | Badge class | Colour | Icon |
|---|---|---|---|---|---|
| OFFER | Offer | Offer | `is-offer` | `--coord-success-text` on `--coord-success-bg` | check |
| OFFER AS EXCEPTION | Offer as exception | Exception | `is-exception` | `--coord-indigo-text` on `--coord-indigo-bg` | flag |
| COORDINATOR MUST CHECK | Needs a check | Needs a check | `is-check` | `--coord-warning-text` on `--coord-warning-bg` | question circle |
| DO NOT OFFER | Do not offer | Do not offer | `is-none` | `--coord-neutral-strong` on `--coord-neutral-bg` | minus circle |

Saved status keeps today's labels: Pending, Approved, Not offered.

Order headings in the panel (R16):

| Level | Heading | Trace wording `{levelText}` |
|---|---|---|
| 1 | Students near graduation | exception for students near graduation |
| 2 | Students near graduation (same heading; level 1 rows come first) | offer, with students near graduation |
| Offer (3 + 4) | Offer | offer |
| 6 | Needs a check | needs a check |
| 7 | Do not offer | do not offer |

## 4. Advice panel

### 4.1 Layout

```
[hand] System advice [ⓘ]                 [Rules] [Advise me] [v]
( All 7 ) ( Offer 2 ) ( Exception 1 ) ( Needs a check 2 ) ( Do not offer 2 )

Students near graduation
Software Construction   [Offer as exception]  2 near graduation, 6 eligible (minimum 10)   [Approve] Why?
SECJ4383                1 class of 6          (!) Below break-even (15)
Programming Technique I [Offer]               52 eligible, minimum 10                      Approved  Why?
SECJ1013                2 classes of 26
Offer
...
```

Desktop row: four columns: subject (name, then code) · decision badge with classes under it · reason with warning chips under it · actions (right-aligned).
Phone (760px and below): the row stacks: name, code, badge + classes on one line, reason, warning chips, then the action button full width with **Why?** beside it. Filter chips scroll sideways on one line.

### 4.2 Parts and existing classes

| Part | Build from |
|---|---|
| Card | `section.admin-card.coordinator-advice`, `aria-labelledby` as today |
| Head | `coordinator-advice-head`, `coordinator-advice-mark` (keep the hand icon), `coordinator-advice-toggle` (collapse, remembered in `sa.coordinator.adviceOpen`) |
| Rules link | `AppLink` styled as a quiet button, to the workspace's rules page |
| Filter chips | New `coordinator-advice-filter`: buttons with `aria-pressed` in a `role="group"` labelled "Show". Pill shape like `coordinator-state-chips`, 40px tall. Single choice; **All** is the default |
| Group heading | New `coordinator-advice-group` (`h3`, 13px, weight 650, muted, bottom border) |
| Row | `ul > li[data-subject]`; subject is the existing `coordinator-advice-subject` button (`coordinator-advice-name`, `coordinator-advice-code`), still calling `onPick` |
| Decision badge | New `coordinator-advice-badge is-…` (13px; `admin-pill` is 12px and would fail the readability guard) |
| Classes | New `coordinator-advice-classes` (14px, weight 600, tabular numbers) |
| Reason | `coordinator-advice-meta` |
| Warning chip | `coordinator-advice-flag` (exists; raise to 13px) with the existing `AlertIcon` |
| Approve | `admin-button` |
| Don't offer / Show in table | secondary outline button (as dialog Cancel buttons) |
| Saved status | New `coordinator-advice-saved` (text with a check icon for Approved) |
| Why? | text button, `aria-haspopup="dialog"` |
| Loading | Reuse `AdviceLoading` with the robot, mint progress bar and live status. Disable repeat runs until the response arrives. |
| Credit | `coordinator-advice-credit` with “Powered by Sharhan’s rule engine” once per result |
| Toasts, confirm dialog | existing `ToastStack`, `ActionDialog` in `ForecastsPage` |

Remove: lanes (`coordinator-advice-lane*`), `FillBar`, the summary paragraph, `AiLabel` and `coordinator-advice-ai` and the inline `details` "Why".

### 4.3 Copy

| Element | Text |
|---|---|
| Heading | System advice |
| Link | Rules |
| Collapse button (label) | Hide advice / Show advice |
| Chips | All {total} · Offer {n} · Exception {n} · Needs a check {n} · Do not offer {n} |
| Classes | `{classes} classes of {size}` · `1 class of {size}` · uneven split: `2 classes of 27 and 26` · none: show nothing |
| Buttons | Approve · Don't offer · Show in table · Why? |
| Saved status | Approved · Not offered |
| More | Show all {total} |
| Filter with no rows | No subjects here. |
| Error | Advice could not be loaded. [Retry] |

**Row reason** (one line; the rule that decided):

| Rule | Template |
|---|---|
| R1 | Excluded by the admin |
| R2 | Does not run in {targetType} semesters |
| R3 | No students need it |
| R4 | No class size rule · No class type set · Two class size rules conflict |
| R5 | Only uncertain students ({uncertain}) |
| R6 | {eligible} eligible, minimum {minimum} |
| R7 | {nearGraduation} near graduation, {eligible} eligible (minimum {minimum}) |
| R8 | {eligible} eligible + {uncertain} uncertain could reach the minimum of {minimum} |
| R11 | {shortBy} short of the minimum ({eligible} of {minimum}) |

`{targetType}` is `normal` or `short`.

**Warning chips:**

| Warning | Chip |
|---|---|
| W1 | Below break-even ({breakEven}) |
| W2 | {percent}% uncertain |
| W3 | {blocked} waiting on a prerequisite |
| W4 | Saved as {status} |

### 4.4 Action cell

`advised` = Approved for Offer and Offer as exception, Not offered for Do not offer, none for Needs a check.

| Saved status | Advice | Shows |
|---|---|---|
| Pending | Offer / exception | **Approve** · Why? |
| Pending | Do not offer | **Don't offer** · Why? |
| Same as advised | any | saved status text (Approved with a check, or Not offered) · Why? |
| Differs from advised (W4) | Offer / exception | chip "Saved as Not offered" + **Approve** · Why? |
| Differs from advised (W4) | Do not offer | chip "Saved as Approved" + **Don't offer** · Why? |
| any | Needs a check | **Show in table** · Why? (no W4) |
| Page read-only | any | saved status text · Why? (no buttons) |

- The button calls the page's existing `request(row, status)`, so the withdraw confirmation, the toast (`{code} approved.` / `{code} not offered.`), stale handling and the audit entry all stay as they are. While a save runs the buttons are `aria-disabled`, as in `DecisionToggle`.
- **Offering subject groups note (`S4-P004-027`):** because offering subject groups shipped first, the **Approve** button here must open the group menu (`Group 1..N` / `No group (no class)`) rather than saving a groupless approval, per `docs/superpowers/specs/2026-12-17-offering-subject-groups-design.md` §6.5.
- W4 is worked out in the browser from the row's current status, so it updates the moment a decision saves, with no new request.
- Undo stays in the subjects table. **Show in table** and the subject name both filter the table to that subject (today's `onPick`).

### 4.5 States

| State | Behaviour |
|---|---|
| Before first run | Show **Advise me**. No automatic calculation. |
| Loading | “Checking demand and class sizes…” then “Still working…” after five seconds. Keep the robot visible for at least 1.5 seconds on success, measured from the click. Skip the extra wait on errors and reduced motion. Use `aria-busy` on the header and keep the live status outside it. Preserve the last result during refresh. |
| Error | `admin-form-error` line with **Retry**; the rest of the page still works |
| No subjects in the forecast | Panel not rendered (as today) |
| No class size rule | Needs a check, reason from R4, no classes, no W1 or W3 |
| Only uncertain students | Needs a check, reason "Only uncertain students (4)", plus chip "100% uncertain" |
| Long subject name | Wraps (`overflow-wrap: anywhere`); the code stays on its own line |
| 30+ subjects | First 10 rows of the current filter, then **Show all {total}**. Changing the filter resets to 10 |
| Collapsed | Head only; body `inert` |
| Scope changes | Abort the previous run, clear stale results and wait for **Advise me** |
| Page read-only | Panel still shows, without apply buttons (open question 3) |

## 5. "Why?" trace

### 5.1 Layout

`ReadOnlyDialog` (title row with `DialogHead`, sticky Close). Width up to 680px; full screen on phones.

1. **Title:** subject name; code under it, muted.
2. **Result:** decision badge, classes text.
3. **Numbers:** four tiles: Eligible · Uncertain · Near graduation · Waiting on a prerequisite (two per row on phones). Under them one line: `Class size: minimum {minimum} · break-even {breakEven} · normal {normalMaximum} · exception {exceptionMaximum}`, or `No class size rule`. Leave "· exception …" out when it is empty.
4. **Steps:** five short sections, each an ordered list. Headings: **Can it be decided?** · **Decision** · **Classes** · **Order** · **Warnings**.
5. **Foot:** **All rules** link on the left; the same apply button or saved status as the row on the right. *(Note: since `S4-P004-027` offering subject groups shipped first, an **Approve** action in the trace dialog foot must also open the group menu `Group 1..N` / `No group (no class)` rather than approving without a group.)*

Each step line: marker · sentence (with the decision badge when the line decided) · rule tag.

| Marker | Meaning | Screen-reader prefix |
|---|---|---|
| Filled circle with check, line on a soft background, bold | Rule matched | "Yes:" |
| Hollow circle | Checked, did not match | "No:" |
| Orange alert icon | Warning raised | "Warning:" |
| Dashed circle, muted | Not checked (an earlier rule decided) | none; the text says "Not checked" |

Rules skipped after the first match in a section collapse into one line: `Not checked` with their tags (`R8 R11`). If a gate rule decided, the Decision section is one line: `Not needed`. R9 and R10 never appear in a trace in Sprint 3.

Rule tag: new `coordinator-rule-tag` (monospace, 13px, muted, 1px outline). Not a link.

### 5.2 Trace sentences

| Rule | Matched | Not matched |
|---|---|---|
| R1 | Excluded by the admin | Not excluded by the admin |
| R2 | Does not run in {targetType} semesters | Runs in {targetType} semesters |
| R3 | No eligible or uncertain students | {eligible} eligible, {uncertain} uncertain |
| R4 | No class size rule · No class type set · Two class size rules conflict | Class size rule found: minimum {minimum}, normal {normalMaximum} |
| R5 | No eligible students, {uncertain} uncertain | {eligible} eligible |
| R6 | {eligible} eligible, minimum {minimum}: enough for a class | {eligible} eligible, minimum {minimum}: not enough |
| R7 | {nearGraduation} students near graduation would be delayed | No students near graduation |
| R8 | {eligible} eligible + {uncertain} uncertain = {possible}, minimum {minimum}: could reach the minimum | {eligible} eligible + {uncertain} uncertain = {possible}, minimum {minimum}: still not enough |
| R11 | {shortBy} short of the minimum of {minimum} | (never; it is the fallback) |
| R12 | {eligible} students, {normalMaximum} per class: {classes} classes | (shown only for Offer) |
| R13 | {eligible} fit in {fewer} classes of up to {exceptionMaximum}: one class fewer | {eligible} do not fit in {fewer} classes of up to {exceptionMaximum} · Already one class · No exception class size |
| R14 | Exception: 1 class of {eligible} | (shown only for Offer as exception) |
| R15 | No classes | (shown only for the other two decisions) |
| R16 | Listed {rank} of {total}: {levelText} | |
| W1 | {smallestClass} in a class, break-even {breakEven}: may not cover its cost | {smallestClass} in a class, break-even {breakEven} |
| W2 | {uncertain} of {possible} possible students uncertain ({percent}%, warns at {uncertainWarningPercent}%) | same sentence |
| W3 | {blocked} waiting on a prerequisite, warns at {minimum} | same sentence |
| W4 | Saved as {status}, advice is {decision} | Saved as {status}, same as the advice · No saved decision yet |

Singular forms: "1 student near graduation", "1 class". A matched line in the first two sections also carries the decision badge.

Worked example (Software Construction, 6 eligible, 2 near graduation, rule 10 / 15 / 40 / 45): gates all "No"; `6 eligible, minimum 10: not enough` (R6); **`2 students near graduation would be delayed` [Offer as exception]** (R7); `Not checked` (R8 R11); **`Exception: 1 class of 6`** (R14); **`Listed 1 of 7: exception for students near graduation`** (R16); warning `6 in a class, break-even 15: may not cover its cost` (W1).

## 6. Advice Rules page

`PageHeading` title **Advice Rules**, text **How the system advises which subjects to offer.** Read-only: no inputs, no buttons. Cards (`admin-card`), top to bottom:

**Settings** (four tiles; 2 per row on phones):

| Tag | Name | Value | Unit | State |
|---|---|---|---|---|
| T1 | Near graduation | 2 | semesters left or fewer | active |
| T4 | Uncertain warning | 30% | of possible students | active |
| T2 | Smallest exception class | 50% | of the minimum | Coming later |
| T3 | Bottleneck subject | 2 | later subjects unlocked | Coming later |

**Rule cards.** Each has a title, a small mode pill on the right, and rule rows: tag · condition · result. On phones the result drops under the condition.

| Card | Mode pill | Rows (tag · condition → result) |
|---|---|---|
| Can it be decided? | First match decides | R1 Excluded by the admin → Do not offer · R2 Does not run in this type of semester → Do not offer · R3 No eligible or uncertain students → Do not offer · R4 No usable class size rule → Needs a check · R5 Only uncertain students → Needs a check |
| Decision | First match decides | R6 Eligible students reach the minimum → Offer · R7 Below the minimum, and a student near graduation needs it → Offer as exception · R8 Below the minimum, but uncertain students could fill the class → Needs a check · R9 Compulsory subject that unlocks later subjects → Offer as exception (Coming later) · R10 Runs only in short semesters → Offer as exception (Coming later) · R11 Anything else → Do not offer |
| Classes | Always runs | R12 Offer → Eligible ÷ normal class size, rounded up, split evenly · R13 Offer, and everyone fits the exception size → One class fewer · R14 Offer as exception → 1 class · R15 Do not offer, or needs a check → No classes |
| Order (tag R16 in the title row) | none | Numbered list: Exceptions for students near graduation · Offer, with students near graduation · Offer · Needs a check · Do not offer. Line under it: Ties: more near graduation, then more eligible, then subject code. |
| Warnings | Never change the decision | W1 A class is below break-even → May not cover its cost · W2 {uncertainWarningPercent}% or more of possible students are uncertain → Check student records · W3 Students waiting on a prerequisite reach the minimum → Demand will rise · W4 The saved decision differs from the advice → Possible mistake |
| Terms | none | Eligible: Need the subject and passed its prerequisites. · Uncertain: May need it, but their records are incomplete. · Near graduation: Eligible, with {nearGraduationSemesters} semesters left or fewer. · Waiting on a prerequisite: Need it, but have not passed a prerequisite. · Minimum, break-even, normal, exception: The four numbers of the class size rule. |

"Coming later": dashed outline pill; the whole row or tile at 72% opacity. Decision results reuse the panel badge. Each rule row has `id="rule-R7"` so a URL can point at it. New classes: `advice-rules-settings`, `advice-rules-list`, `advice-rules-mode`, plus the shared badge and tag.

States: the page renders from shared constants (section 9), so it has no loading or error state in Sprint 3.

## 7. Responsive

- Breakpoint: the staff breakpoint, `@media (max-width: 760px)` (the mockup uses container queries only so both widths fit on one page).
- 375px: nothing scrolls sideways except the filter chips. Row actions: the main button grows, **Why?** stays at its text width. Dialog is full screen with the sticky `DialogHead`.
- Controls are 44px tall (`--control-min-height`); filter chips 40px, as the table's segmented control.
- All text is 13px or larger: `--font-size-label` for tags, badges, chips and headings; 14 to 15px for sentences; `--font-size-metric` for the number tiles.

## 8. Dark mode

Staff pages have no dark theme today (`staff-navigation.tsx`: "staff pages have no dark colours yet"), and `coordinator.css` has light values only. The new components therefore use tokens only (`--color-*`, `--coord-*`), with no hex literals and no `#fff` backgrounds, so they follow a dark theme when one arrives. Proposed dark values, used in the mockup:

| Token | Dark |
|---|---|
| `--coord-success-text` / `-bg` / `-border` / `-strong` | `#a6d0b1` / `#23352a` / `#35523f` / `#2f7d4f` |
| `--coord-warning-text` / `-bg` / `-border` | `#e5c285` / `#3b3021` / `#5a4a2c` |
| `--coord-orange-text` / `-bg` | `#f0b48a` / `#44291a` |
| `--coord-indigo-text` / `-bg` | `#c9c6fa` / `#2b2850` |
| `--coord-neutral-strong` / `-bg` / `-soft` | `#d6ccd0` / `#35262c` / `#35262c` |

The rest come from `.student-dark` in `student-shell.css`. Adding the dark block to the staff shell is outside this feature (open question 4).

## 9. Accessibility

- Colour never stands alone: every decision badge has an icon and text; warnings have an icon; trace markers have a hidden text prefix.
- Panel: `section` labelled by its heading; group headings are `h3`; rows are list items. Filter chips are toggle buttons (`aria-pressed`) in a labelled group. The result count is announced through a polite status region when the filter changes ("2 subjects").
- Button names include the subject: `Approve SECJ4383`, `Don't offer SECJ2203`, `Show SECP1513 in the table`, `Why Offer as exception for SECJ4383`.
- Trace: `ReadOnlyDialog` already moves focus to Close, closes on Escape and returns focus to the opener. Steps are ordered lists; the rule tag reads after the sentence.
- Save feedback uses the existing toasts. After an apply button is replaced by the saved status, focus moves to that row's **Why?** button so keyboard users keep their place.
- Rules page: one `h1`, each card an `h2`; rule rows are list items; "Coming later" is text, not opacity alone.
- Motion respects `prefers-reduced-motion`. Keep the status readable without animation.
- Contrast: the light pairs are the existing coordinator pill pairs. The proposed dark pairs have not been measured; check them for 4.5:1 before use. Focus ring `--color-focus`, 3px.

## 10. Data the screens need

Wording is built in the browser from ids and numbers. Suggested shared module: `packages/shared/src/forecasting/rule-advice.ts` (rules, catalogue and sentence templates together, so every rule's test also covers its text).

### 10.1 Advice (panel and trace, one request)

`GET` the existing offering-advice route, same scope query. The trace comes with it, so **Why?** opens with no second request (30 subjects × about 16 steps is small).

```ts
type AdviceDecision = 'OFFER' | 'OFFER_EXCEPTION' | 'CHECK' | 'DO_NOT_OFFER';
type RuleId = 'R1' | … | 'R16';  type WarningId = 'W1' | 'W2' | 'W3' | 'W4';

interface RuleAdvice {
  targetSemesterId: number;
  targetType: 'NORMAL' | 'SHORT';
  calculatedAt: string;
  settings: { nearGraduationSemesters: number; uncertainWarningPercent: number };   // T1, T4
  counts: Record<AdviceDecision, number>;
  subjects: RuleAdviceSubject[];            // already in R16 order
}
interface RuleAdviceSubject {
  subjectId: number; subjectCode: string; subjectName: string;
  status: OfferingDecisionStatus;           // saved decision at the time of the read
  facts: {
    eligible: number; uncertain: number; nearGraduation: number; blocked: number;
    classRule: { minimum: number; breakEven: number; normalMaximum: number; exceptionMaximum: number | null } | null;
    classRuleProblem: 'NO_CLASS_TYPE' | 'NO_RULE' | 'CONFLICT' | null;   // set when R4 matched
  };
  decision: AdviceDecision;
  decidedBy: RuleId;                        // R1…R8 or R11: picks the row reason
  classSizes: number[];                     // [] | [6] | [26, 26] | [27, 26]
  level: 1 | 2 | 3 | 6 | 7;                 // R16; 3 is "Offer" (3 + 4 merged)
  shortBy: number | null;                   // R11
  warnings: WarningId[];                    // W1 to W3 from the server; W4 is derived in the browser
  trace: Array<{ id: RuleId | WarningId; stage: 'A' | 'B' | 'C' | 'D' | 'E'; outcome: 'MATCHED' | 'NOT_MATCHED' | 'SKIPPED' }>;
}
```

Every placeholder in sections 4 and 5 comes from `facts`, `classSizes`, `level`, `shortBy`, `settings`, `targetType` and the row's position: `possible` = eligible + uncertain; `percent` = round(100 × uncertain ÷ possible); `smallestClass` = min(classSizes); `fewer` = classes before R13 − 1; `rank` and `total` from the array.

The `ai`, `summary`, `summaryAi` and `notes` fields go away. Errors use the existing error shape; there is no "unavailable" state any more.

### 10.2 Rules page

No endpoint in Sprint 3. The page reads two shared constants:

```ts
ADVICE_RULES: Array<{ id: RuleId | WarningId; stage: 'A' | 'B' | 'C' | 'D' | 'E'; active: boolean }>   // R9, R10: active false
ADVICE_SETTINGS: { T1: { value: 2, active: true }, T2: { value: 50, active: false }, T3: { value: 2, active: false }, T4: { value: 30, active: true } }
```

When settings become editable, a `GET` returning the same shape replaces the constants and the page gains a loading state.

## 11. Open questions for the owner

1. **Resolved on 26 December 2026.** Keep **Advise me** and the animated loading state. The coordinator result credits Sharhan’s rule engine.
2. **Panel title.** Kept as "System advice" (today's heading). "Advice" alone is shorter.
3. **Read-only pages.** Today the panel hides when the page is not editable. This design shows it without apply buttons, so the rules can still be inspected after selection closes. Confirm.
4. **Dark mode.** Staff pages have no dark theme. The design is token-only and proposes dark values, but turning dark mode on for staff is a separate task. In or out of Sprint 3?
5. **Apply all.** Not included. A single "Apply all" for every Offer and Do not offer row would be fast but makes it easy to approve without reading. Wanted?
6. **W4 for "Needs a check".** Not shown there, because the advice has no side to differ from. Confirm.
7. **"Offer as exception" colour.** Indigo, to keep amber for "Needs a check" and orange for warnings. Confirm, or prefer the brand burgundy.
8. **Admin menu place.** Under Academic setup. Alternative: its own top-level link.
9. **Rule IDs in the panel.** Hidden there, shown in the trace and on the rules page. If the report needs screenshots of the panel with IDs, a small tag after each row reason is a one-line change.
