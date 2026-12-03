# SRS/SDD v2.8 amendment: Subject requests (2026-12-03)

- **Source decision:** the product owner, 2026-12-03.
- **Target document:** `UTMSPACE_SRS_SDD_v2.8 (30 Nov).docx`. To be applied as SRS v2.9, keeping v2.8 unchanged.
- **Status:** FR-H18 built as S4-P004-004. FR-C7 built as S4-P004-005.

## Requirements

| Index | Functional requirement | Priority | Use case |
| --- | --- | --- | --- |
| FR-C7 | The system shall let a student, while subject selection is open, ask their coordinator to offer a subject from their curriculum that is not on the next semester's approved list, and see the coordinator's answer. | S | UC08 |
| FR-H18 | The system shall show coordinators the subject requests for each subject on Forecasts, and let them decline a subject's requests with a remark that the students see. | S | UC20 |

**Rules (in force):**
- Requests are for the coordinator's target semester, the next regular semester. Short semesters are arranged outside the system.
- A subject can be requested when it is in the student's curriculum, not taken, can be offered, and is not approved.
- Approving the subject accepts its requests. A decline is one remark per subject and is visible to every requester. Approval wins over a decline.
- Students see only how many others asked, never who.

## Traceability rows

| FR | Use case | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| FR-C7 | UC08 | P002 | S | Built in Sprint 4 (S4-P004-005) |
| FR-H18 | UC20 | P004 | S | Built in Sprint 4 (S4-P004-004) |

## Appendix B entry

- **Title:** Subject requests (3 December).
- **Where:** FR-C7, FR-H18; sprint plan Sprint 4 P002 and P004 cells; traceability.
- **Previous:** a student who needed a subject missing from the approved list had no way to ask for it in the system.
- **Replacement:**
  - Students send a request with a reason and optional notes, and see its status: Waiting, Accepted, Declined or Not offered.
  - Coordinators see request counts on Forecasts and can decline with a message. Approving the subject accepts the requests.
- **Reason and evidence:** product owner decision of 3 December 2026. Implemented as S4-P004-004 (coordinator side) and S4-P004-005 (student side).
