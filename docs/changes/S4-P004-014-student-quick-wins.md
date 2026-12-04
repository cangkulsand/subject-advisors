# S4-P004-014: Student screens batch 1: bugs, one title per page, plain copy, calmer notes, shorter menu

- **Status:** MERGED to `main` and deployed to prod on 2026-12-04.
- **Owner request (2026-12-04):** "student screen..ask fable to do a review..and suggestion of improvment, consider modern ui/ux … consider remove unncessery over explain label things". Two fable reviews were combined into three batches, and the owner chose "do batch 1". Progress and Recommendations stay hidden from the menu ("leave them for now").

## What changed

**Bugs**
- **Plan → Dependencies:** the link lines, legend samples and selection outline had no colour, because the pathway colour variables only existed on the Pathway page. They now apply inside the Study Plan too.
- **Dark mode:**
  - Plan semester headers and Move dialog targets use dark tints with lighter accents.
  - The pathway status colours are dark.
  - The shared table toolbar (search, menus, tabs) and the records undo bar follow the theme. These rules are scoped to the student shell, so staff screens are untouched.
- **Theme:** follows the device setting when the student hasn't chosen one.

**Shell and menu**
- **Labels:** short, ordered by task: Records, Offerings, Plan, Pathway, Graduation, Profile. Graduation has its own icon.
- **Removed:**
  - the page search and Ctrl K;
  - the "MENU" label;
  - the breadcrumb;
  - hover-to-expand on the compact sidebar, which made the page jump.
- **Phones:**
  - Theme and account sit in the header; the "…" button is gone.
  - The workspace switcher (multi-role users) moves into the account menu.
  - The brand name shrinks instead of overflowing.

**One title per page.** No eyebrow or intro line above or below the h1. Records and Offerings now have an h1.

**Calmer notes.** Routine "not official" notes are one muted footnote (`.student-footnote`), not an amber box:
- Graduation, Plan, Pathway and Profile use it.
- "Not yet eligible" uses the warning colours instead of red.

**Copy, by screen**
- **Graduation:**
  - "90 / 120 credits".
  - "No outstanding fees" and "MUET certificate".
  - The date shows only once confirmed; "not confirmed" is gone.
- **Plan:**
  - Move dialog:
    - the title is "Move {subject name}", with the lead "Now in …";
    - the bottom Cancel is gone (× closes);
    - "No other semester fits.", "{n} unavailable".
  - What-ifs: "Postpone", "Fail", "Withdraw".
  - Card notes: "Moved", "Failed · retake", "Retake", "Elective · 1 of 3".
  - Change chips: "{subject} → {semester}".
  - Semester panels:
    - "3/3 subjects · 9/10 credits" with a "Full" badge, and an "Estimate" badge;
    - "Nothing to take yet", "Not open yet", "Drop a subject here".
  - Comparison: "Effect of your changes" with "Your plan" / "With changes"; "Can't compare yet".
  - Out-of-date: one banner, "Plan is out of date.", in place of the banner, toast and second notice.
  - "Change not saved."
  - "How this plan is made": the footnote "Advice only. Not a registration." with a closed "About this plan".
  - The chip × has a 44px hit area, and the title and refresh stay on one row on phones.
- **Dependencies view:**
  - No heading or lead; "Dashed = moved" shows only when something moved.
  - "Table"; columns Needs / With / Semester / Was.
- **Pathway:**
  - No map heading or count; the help text is for screen readers only.
  - Legend: Required, Recommended, Corequisite, Done.
  - "Unselect node" is removed; Escape or tapping the node again clears the selection.
  - Details lead with the subject name: "Needs", "Credits counted", "Note:", "None".
  - Status lines without "Sprint 1" jargon; only Locked explains itself.
  - "Demo data"; the curriculum version is dropped.
  - The empty state is "No subjects yet" with Add records.
  - Buttons are 44px.
- **Records:**
  - The help line above the tabs is gone.
  - Elective groups show "Elective E1" with a "2 of 4 chosen" chip instead of "— Pilih 4 daripada 5"; empty groups are hidden.
  - Undo: "DEMO101 cleared" with "Undo".
  - "Duplicate records" / "Other saved records".
  - Details dialog:
    - the title is "Edit {subject name}";
    - labels "Grade", "Reason" and "Remarks";
    - the status and exemption notes are gone.
  - Credit card: "Credits", with no "SUMMARY" eyebrow, "1 subject", and shorter "unavailable" lines.
  - Error messages end in "Ask the admin."
- **Profile:**
  - Shorter alerts.
  - Field help: "From your matric number.", "Can't be changed after saving.", "Locked while subject selection is open.", "For example SX232315ECJHF04."
  - Removed: the email line and the two "administrator controls…" lines.
  - "Work hours per week" / "Study hours per week".
  - Footnote: "Self-reported, not verified."
- **Offerings:**
  - The "Edit academic profile" link at the top is gone.
  - A "Closes {date}" chip; the subject count shows only while searching.
  - The "Other / unknown" explanation is gone.
  - Short empty and state texts ("No next semester yet.", "Not open yet.", "Opens {date}.", "No matches", "No picks yet").
  - "Withdrawn by coordinator: codes".
  - "Couldn't connect. Try again."
  - AI advice: "AI is offline. Showing standard advice."
- **Progress and Recommendations (hidden):** only the eyebrow and intro line are removed.

## Not changed, on purpose
- **Semester labels** ("2026/2027 – Semester 3 (Short Semester)") come from a shared label used by coordinator screens and AI advice, under an owner decision of 2026-11-16.
- **"Recorded subjects by category" on Offerings:** existing tests treat it as a required feature. Removing it is the owner's call.

## Tests

New or updated checks:
- Integration:
  - one h1 per page, no breadcrumb or eyebrow;
  - nav order and labels;
  - no page search, no hover reflow, header controls on phones;
  - the theme follows the device;
  - dark search box and semester headers;
  - dependency line colours;
  - all copy updates.
- `INTEGRATION_CHECK` and `P001_CHECK` / `P001_SKIP` filters were added to the integration and p001 runners.
- Pathway, p001, offerings and unit (`plan-view`) expectations follow the new copy.

Results:
- integration 83 (one check removed with the page search, one added for the device theme), offerings 68, pathway 9, auth 13;
- p001 62 (run with `P001_SKIP` on "saved grade editing stays outside", which already fails on `main`);
- coordinator 81, admin 84;
- `npm test` 2290;
- lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found no critical issues and two important ones, both fixed:
- **Dark mode:** a keyboard-focused toolbar menu option was light grey with light text. `:focus-visible` now gets the dark background. No student screen uses a toolbar menu yet, so no browser test covers it.
- **First profile setup:** it no longer said the programme and intake year are permanent. It now does ("Programme and intake year: Can't be changed after saving."), and the programme and intake fields reference that line. Test written first and watched fail.

Minor fixes from the same review:
- The elective heading reads "Elective E1, 2 of 4 chosen" to screen readers (it was run together), and the plan panel reads "… credits Full".
- The out-of-date banner says "Plan is out of date. Your changes weren't saved."
- Offerings no longer renders an empty save-state line.
- The plan title and actions wrap again on phones.
- The account-menu switcher selector is fixed.

Deferred minors:
- heading levels skip (h1 → h3) on Pathway, Plan → Dependencies and the Offerings empty states;
- duplicate landmark names ("Study Plan" main and section; the Dependencies section and table regions);
- "5 of 4 chosen" is possible when a student over-picks;
- "Recommended · Recommended" in pathway details;
- the Offerings `heading` ref is still unattached (this predates the batch).
