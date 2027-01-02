# S4-P004-046 — Show subjects awaiting a decision in Advise me
2027-01-02 | P004 | UC20, UC23 | APPROVED

## 1. Plan

Show pending subjects and approved scheduled subjects that still need a valid group. Hide approved subjects with groups, offered subjects without classes and decisions marked Not offered. Keep pending Do not offer recommendations visible. Use the same subset for advice totals, filters, ranking positions, pagination and comparison copies. Show a completion message when all subjects have decisions. Keep Demand forecast, Smart Groups inputs and saved assignments intact.

Check the existing and changed decisions, the final pending row, keyboard focus, no-class subjects, missing groups, mobile readability, comparison and saved group constraints. Codex substitutes for unavailable workflow models. No API change or deployment.

## 2. Implementation

RuleResults now filters advice using the most recent saved decision rows before counting, paginating, ranking or copying results. Saving a decision removes the row and moves keyboard focus to the next available result. Returning a decision to Pending brings the row back. Advice Rules explains the scope. SmartGroupsDialog and useGroupSuggestions keep updated decisions when a coordinator cancels a draft. The full forecast and assignment engine are unchanged.

## 3. Review

The full coordinator run passed 108 browser checks with readability guards. Independent Codex review identified a case where cancelling the review after recalculation could restore older saved decisions. Fixed this and reran all six Smart groups browser checks, including the new cancellation regression. The independent recheck passed. Inspected the mobile advice results. The unit suite passed 2,444 tests with 67 skipped. Type checking, lint, git diff --check and the Cloudflare dry run passed. The existing bundle size warning remains.

## 4. Changelog

2027-01-02 | READY_FOR_REVIEW | Advise me shows pending subjects and scheduled approvals missing a group. Existing assignments still inform clash calculations. Approved for release with the other coordinator advice update.

2027-01-02 | APPROVED | User requested deployment. Independent release review passed. The shared Neon development database passed verification with no pending migrations.
