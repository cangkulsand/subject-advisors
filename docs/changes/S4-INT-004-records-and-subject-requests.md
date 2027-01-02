# S4-INT-004 — Integrate P001 record grades and P002 subject requests
2027-01-02 | Integration | READY_FOR_REVIEW

## 1. Plan

Integrate the two development handoffs independently, preserving the local Unverified wording and Smart Groups. The inspected base was `51dd5a3`. Both branches were one commit ahead at inspection. Re-fetch before starting, recheck their heads and inspect any new differences. Codex prepared this plan in place of the unavailable planning model.

The owner approved the integration order on 2 January 2027 with the existing eligibility restrictions. The release at ee1e9c0 adds automatic projects and Normal-only faculty planning. Limit the student work to compatible interface changes. Add a read-only curriculum summary to the existing student GET. Keep the requestable list and all writes under the original rules. Do not expose passed, exempted, already offered, excluded, automatic or Short-only subjects as new request options. Preserve the new Projects & Industrial Training menu and selected scope. No deployment or shared data edits in this integration.

### Preparation

Keep unrelated working files out of the integration. Start from a clean integration worktree after securing the wording change separately. Record the base SHA, inspect path-level diffs and rerun the existing test baseline. Do not edit sample records, publish or deploy as part of a merge.

### P001 first

Review `P001-Sprint-4--Fixes-on-view-of-subject-gred-and-edit` at `9802afb`. The five-file change includes records UI, CSS, tests and a change record. Review with line-ending differences hidden and confirm the actual merge does not introduce wholesale reformatting. Verify the Grade column, Edit pencil, blank grades, retakes and conflicting records, read-only access, keyboard use and phone layout. Compare the displayed grades against the same academic outcome used by Status. Preserve the existing calculator, records API and validation. Make this an independently reversible integration.

### P002 second

Review `student-side-&-Coordinator-UC27-Subject-Requests` at `14e6c06`. Its only Git changes are two ZIPs. Inventory and validate archive entries in isolation. Compare each of the eight coordinator and fourteen student files against the common base and current tree. Integrate reviewed source changes as patches in separate commits with source attribution. Keep ZIP binaries out of the release tree. Never copy the archive over the repository.

1. Review the student UI against FR-C7 and keep the existing request eligibility policy. Clarify that accepting a request makes a subject available for selection. Students must still choose their subjects.
2. Check the student request API, shared contract, page, client and validation together. Preserve ownership, scope, valid semester window, duplicate prevention, read-only impersonation, consent and history. Document any changed API behaviour and update regression tests.
3. Review the coordinator dashboard and navigation separately. Keep the existing request dialog, decline/edit/undo, group controls, Smart Groups and Advise me. Limit reads to the selected scope, cancel outdated requests and keep personal data out of persistent caches. Confirm request-only subjects remain outside automatic offering decisions.
4. Manually combine the changes in `tools/coordinator/test-ui.mjs`. The uploaded copy still asserts the old label. Keep all new Unverified checks, the separate prerequisite case, Smart Groups coverage, shared toolbar use and mobile readability tests. Escalate contradictory product behaviour before choosing a side.

### Student read contract

The only in-repository consumer of GET /api/subject-requests is the student request client. Keep window, semester, requestable and requests. Add curriculumSubjects as read-only summaries of the authenticated student's subjects, with code, name, identifiers, credits, saved academic status, offering status and whether the student already asked. No names of other students or extra contact data. Only requestable can enable submission. Preserve the existing POST validation and 400 SUBJECT_NOT_REQUESTABLE, DELETE checks, no-store responses, permissions and scope. No migrations. A missing summary on an older server falls back to requestable. Recheck both mixed-client operation and ineligible requests.

### Acceptance and rollback

Run P001 records, coordinator, offerings and integration browser suites, the full unit suite, typecheck, lint, API and access checks, and the Cloudflare dry run. Check mobile and desktop views. Review each commit independently, including no unintended deletions or ZIP artifacts. Reverse the affected integration commit if needed. Require separate release instructions before pushing to production or deploying.

## 2. Implementation

P001 merged as a398346 with normalized line endings. All 64 record browser checks, 116 integration browser checks, 45 focused tests, type checking and lint passed. Independent review confirmed matching grades and preserved ambiguous and read-only cases. Base ee1e9c0. Rechecked both remote tips and 2,446 passing baseline tests. Validated all 22 ZIP entries and compared them with the common base and the latest release in an isolated worktree.

P002 came from the two archives at 14e6c06. Applied the reviewed source changes in two commits and omitted the archive binaries. The coordinator dashboard in 35b94e6 keeps the programme and centre selection, filters out automatic and Short-only subjects before reading details, and updates counts on decline, edit and undo. Students can search and filter their curriculum and see academic and offering status. Only subjects returned in requestable have a usable Request button. The server checks all submissions as before. A withdrawal waits for a fresh eligibility check. The new read-only curriculumSubjects field is optional for older servers. POST, DELETE, the database schema and the CGPA calculator are unchanged.

## 3. Review

Independent Codex review passed the record changes and the coordinator dashboard. Student review found that choosing the first subject discarded any text entered before selection. Reason and notes now unlock after selection. Added a browser regression check, serialized sending and withdrawing through refresh, and tied reads to the active page. Independent re-review passed. Used Codex in place of the unavailable named implementation and review models. Human review remains pending.

The final suite passed 2,456 tests with 70 skipped. The offerings suite passed 270 with 12 skipped. All 11 integration tooling tests passed. Browser checks passed for Records (64), Coordinator (113), Offerings (86) and Integration (116) with fictional fixtures and mocked services. Type checking, lint and the Cloudflare dry run passed with the existing bundle size warning. Postman workspace discovery was unavailable. Checked repository consumers and tested the shared contract, older responses, malformed metadata and ineligible submissions locally. No deployment or live database changes.

## 4. Changelog

2027-01-02 | S4-INT-004 | Integration, P001 and P002 | Records and UC27 | Changed, Tests, Docs | READY_FOR_REVIEW
