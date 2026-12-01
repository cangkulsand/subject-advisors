# SRS/SDD v2.8 amendment: Student AI advice on Semester offerings (2026-11-30)

- **Source decision:** the product owner, 2026-11-30 (design) and 2026-12-01 (approval). This is P002's AI item for Sprint 4, next to FR-A6 (P001) and FR-H15 (P004).
- **Target document:** `UTMSPACE_SRS_SDD_v2.8 (30 Nov).docx`. To be applied as SRS v2.9, keeping v2.8 unchanged.
- **Status:** built as S4-P004-002 (by P004, for handover to P002).

## Requirement FR-C6

| Index | Functional requirement | Priority | Use case |
| --- | --- | --- | --- |
| FR-C6 | The system shall give students AI advice on the Semester offerings page about which of the next semester's approved subjects to take, based on their records and eligibility. Students still make their own picks. | S | UC08 |

**Rules (in force):**
- The system picks the advised subjects: only approved subjects the page marks Eligible, for the semester the page targets, never splitting a corequisite pair, ranked by earliest graduation. The AI only explains them.
- The advice is shown only while subject selection is open. "Select these" fills the pick list; the student still reviews and saves.
- No student identities are sent to the AI service. When it is unavailable, the page shows rules-written advice.

## Traceability row

| FR | Use case | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| FR-C6 | UC08 | P002 | S | Built in Sprint 4 (S4-P004-002) |

## Appendix B entry

- **Title:** Student AI advice on Semester offerings (30 November).
- **Where:** FR-C6; sprint plan Sprint 4 P002 cell; traceability.
- **Previous:** students saw each approved subject's eligibility but not which combination finishes soonest.
- **Replacement:** a "Get AI advice" panel shows the best set for next semester and its expected finish, one sentence per subject, subjects not to postpone and other options, with a "Select these" button. It is advice only.
- **Reason and evidence:** product owner decision of 30 November 2026. The provider is OpenRouter, using Claude Haiku 5.5 with GPT-6 Luna as fallback. Only subject facts are sent. Implemented as S4-P004-002.
