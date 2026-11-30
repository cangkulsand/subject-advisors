# SRS/SDD v2.8 amendment: Coordinator AI advice (2026-11-30)

- **Source decision:** the product owner, 2026-11-30. This is P004's AI item for Sprint 4, next to FR-A6 (P001) and FR-C6 (P002).
- **Target document:** `UTMSPACE_SRS_SDD_v2.8 (30 Nov).docx`. To be applied as SRS v2.9, keeping v2.8 unchanged.
- **Status:** built as S4-P004-001.

## New requirement FR-H15 (M6)

| Index | Functional requirement | Priority | Use case |
| --- | --- | --- | --- |
| FR-H15 | The system shall give the coordinator AI advice on Class Offering Forecast. Subjects needed by near-graduation students come first, then subjects that fill a class, then subjects that could wait. The advice does not change decisions and sends no student identities to the AI service. | S | UC23 |

**Rules (in force):**
- The system decides each subject's group, class count and fill against the capacity rule. The AI only words the advice.
- When the AI service is unavailable, the page shows rules-written advice.
- The button is disabled after selection closes.

## Traceability row

| FR | Use case | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| FR-H15 | UC23 | P004 (M6) | S | Built in Sprint 4 (S4-P004-001) |

## Appendix B entry

- **Title:** Coordinator AI advice (30 November).
- **Where:** FR-H15; sprint plan Sprint 4 P004 cell; traceability.
- **Previous:** coordinators decided from the forecast counts alone.
- **Replacement:** a "Get AI advice" button groups subjects (near-graduation first, then full classes, then could wait) and adds one or two plain sentences per subject. It is advice only.
- **Reason and evidence:** product owner decision of 30 November 2026. The provider is OpenRouter, using Claude Haiku 5.5 with GPT-6 Luna as fallback. Only counts and subject facts are sent. Implemented as S4-P004-001.
