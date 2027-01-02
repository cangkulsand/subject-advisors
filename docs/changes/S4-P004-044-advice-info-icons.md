# S4-P004-044 — Coordinator advice info icons
2027-01-02 | P004 | UC20, UC23 | READY_FOR_REVIEW

## 1. Plan

Replace the visible Why? control in coordinator advice and group review with an information icon. Keep the subject-specific accessible name, tooltip, keyboard controls and 44 px target. Preserve the advice dialog and inline group explanation. Update the help text and browser checks. No change to the rules, approvals or student data. Release together with S4-P004-041 and S4-P004-043 after review and development database checks. Codex substitutes for the unavailable workflow models.

## 2. Implementation

Added the information glyph to the shared IconButton. In Advise me, each subject’s icon opens its existing explanation dialog. In Smart groups, it expands the explanation beside the group selector. The help text describes the new control. The 44 px button, subject-specific tooltip and accessible label work with touch, mouse and keyboard.

## 3. Review

Independent Codex review passed. All 107 coordinator browser checks passed, including keyboard toggling, Escape and focus return, mobile sizing and readability. Inspected desktop and phone screenshots. Type checking, lint and 2,444 unit tests passed with 67 skipped. The configured Neon development branch passed migration and verification with no pending migrations.

## 4. Changelog

2027-01-02 | S4-P004-044 | READY_FOR_REVIEW | Replaced the two visible Why? labels with information icons. Restore the prior controls and matching help and tests to roll back the presentation change.
