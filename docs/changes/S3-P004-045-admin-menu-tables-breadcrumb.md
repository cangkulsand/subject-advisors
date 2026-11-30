# S3-P004-045 / 046: Menu names, numbered and searchable setup tables, pill breadcrumb

- **Status:** merged to `main` and deployed to dev and prod on 2026-11-30. No migration, no API change.
- **Owner:** P004, at the owner's request.

## Changes

**Menu names** (S3-P004-045). The page titles and in-app messages changed too. Addresses are unchanged.

| Before | After |
| --- | --- |
| Academic Structure | **Faculties & Programmes** |
| Academic Semesters | **Semesters** |
| Subjects & Prerequisites | **Curriculum & Subjects**, the same name coordinators see |

**Numbered, searchable setup tables** (S3-P004-045):
- **Which tables:**
  - Learning Centres
  - Faculties & Programmes (faculties, departments, programmes, curricula)
  - Coordinators
  - Semesters
  - The Curriculum & Subjects subject list
- **No. column:** each table has a narrow first column that counts the rows shown.
- **Search:** each table uses the shared table toolbar search (`SetupSearch` in `academic-ui.tsx`) and shows "N of M items" while searching. The subject list already had search; it gained the No. column.

**Moving between levels** (S3-P004-046, following the owner's Daily UI breadcrumb reference):
- **Breadcrumb:** pill-shaped, with a home pill that goes to Faculties. The current level is outlined in the brand colour.
- **Sibling menu:** a level that has siblings shows ▾. It lists the other faculties, the departments of the same faculty, or the programmes of the same department, and jumps straight to one. It opens on click or keyboard, and Escape or a click outside closes it.
- **Rows open the next level:** click anywhere on a row except its buttons, or use the › link at the end ("Open <name>"). The old code links are gone.
- **Names, not codes:** faculties and departments show by name everywhere (tables, breadcrumb, summary, button labels, move messages). Their codes stay in the Edit forms. Programmes keep their code.

**Clickable rows highlight** (S3-P004-048), on the Faculties & Programmes rows:
- **On hover or keyboard focus:**
  - The row turns a light burgundy tint, which differs from the beige header.
  - A burgundy bar appears on its left edge.
  - The › turns burgundy and slides slightly right.
- **While pressing:** the tint is slightly stronger.
- **Motion:** changes fade in over 0.16 s, and there is no sliding when the device is set to reduce motion.
- **Test:** a new browser check confirms the hover colour differs from both the resting row and the header.

**Count under the table** (S3-P004-049): the count line above each setup table ("2 curricula", "1 programme") moved below it in the DataTables style:
- **Normally:** "Showing 1 to 2 of 2 curricula".
- **While searching:** "Showing 1 to 1 of 1 faculty (filtered from 2 total)".

It applies to every setup table and the Curriculum & Subjects subject list. Only the search box stays above. The helper is `table-count.ts`, which has a unit test.

## Review

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | 2165 passed, 67 skipped |
| `npm run test:ui:admin` | 80 PASS, including the layout checks at 320, 375 and 768px and the readability guard |
| `npm run test:ui:coordinator` | 67 PASS |
| `node tools/p001-sprint2/test-uc24-ui.mjs` | All checks pass until the 200% zoom check, which also fails on `main` |

No separate whole-branch review was run (UI-only change).
