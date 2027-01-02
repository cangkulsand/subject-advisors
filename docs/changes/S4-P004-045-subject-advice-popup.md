# S4-P004-045 — Shorter subject advice popup
2027-01-02 | P004 | UC20 | APPROVED

## 1. Plan

Remove the Unverified definition and the standalone capacity or no-class line from the coordinator’s subject popup. Go directly from the four counts to “Why this recommendation?” so the heading pairs with “Why this group?”. Keep the definition in Advice Rules, the reasons in the deciding rule and all warnings. Check the mobile popup, keyboard behaviour, readability and no-class offering flow. No rule, data or deployment changes. Codex substitutes for the unavailable workflow models.

## 2. Implementation

In RuleResults.tsx, removed both explanatory paragraphs and their unused references. Renamed the first heading to “Why this recommendation?”. Kept the four student counts, deciding rule and warnings. Advice Rules still defines Unverified. Updated tools/coordinator/test-ui.mjs to check the heading follows the four counts and the Project I rule explains its no-class status once before offering it.

## 3. Review

Independent Codex review passed. All 10 focused Rule advice browser checks passed with readability checks. Inspected the 375 px popup. Type checking, lint and git diff --check passed.

## 4. Changelog

2027-01-02 | READY_FOR_REVIEW | Removed the separate definition and class capacity line below the four counts. Renamed the rule section to “Why this recommendation?”. Approved for release with the other coordinator advice update.

2027-01-02 | APPROVED | User requested deployment. Independent release review passed. The shared Neon development database passed verification with no pending migrations.
