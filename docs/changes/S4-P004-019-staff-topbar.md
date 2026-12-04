# S4-P004-019: Staff top bar matches the student bar

- **Status:** MERGED to `main` and deployed to prod on 2026-12-04.
- **Owner request (2026-12-04):** "checkout navbar of coordinator and admin..it should be the same as student".
- **Owner choice:** no dark-mode button for staff. Staff pages have no dark colours yet, so that would be a separate job.

## What changed
The coordinator and admin top bar (`apps/web/src/features/admin/staff-navigation.tsx`, `admin.css`) now follows the student bar:
- **Layout:** it stays at the top while scrolling, at 77px tall. The menu button is on the left; the workspace switch and the account button are on the right.
- **Menu button:**
  - On desktop it is "Toggle sidebar": the sidebar shrinks to icons (90px) and back. In icon mode each link keeps its name for screen readers and shows a tooltip, as on the student sidebar.
  - On phones it is "Open navigation" and opens the existing drawer.
- **Account button:**
  - It shows the avatar and a short role, "Admin" or "Coordinator".
  - Its menu shows "<role> account", "Subject Advisors" and Sign out.
  - Escape or a click outside closes it.
  - On phones only the avatar shows, and the workspace switch moves into this menu.
- **Phones:**
  - The bar takes the menu colour: slate for admin and cream for coordinator, as before for admin.
  - The menu button, the brand and the avatar sit on one row.
- **Removed:**
  - the "System administrator" / "Academic coordinator" badge (the role is now on the account button);
  - the Sign out button in the bar (it is now in the account menu).
- **Unchanged:**
  - the sidebar groups and colours per role;
  - the 760px phone breakpoint;
  - the admin "View as" button.
- `StaffNavigationShell` takes `accountLabel` in place of `roleLabel`.

## Tests
- **New admin UI checks, 4:** desktop and phone, for both admin and coordinator. They cover:
  - the sticky bar;
  - the account button and its menu (Escape, click outside);
  - the workspace switch placement;
  - the sidebar shrinking to icons and back;
  - one row on phones;
  - no page overflow.
- **Updated:** the badge checks in the admin and coordinator suites now check the account button.
- **Results:**
  - admin 88, coordinator 90, auth 13;
  - integration 83 (one run failed once, and the rerun passed);
  - `npm test` 2297;
  - lint, typecheck and `check:cloudflare` pass.
## Review
A fresh reviewer found no critical issues and three important ones. All three are fixed, and the first two each have a test that failed first:
- **The workspace switch was cut off in the phone account menu.** An old 600px rule capped the select at 140px. The rule is removed, along with the dead badge rule beside it. The check now asserts that the select fills the menu.
- **Curriculum tabs slid under the sticky bar.** The tabs now stick at `--staff-topbar-height` (77px, or 72px on phones). The check asserts that sticky tabs start below the bar.
- **The README had been rewritten with CRLF endings.** It was restored from `main`, plus the one new row.

Deferred minors:
- Focus lands on the page body when the screen crosses 760px with the drawer open.
- Closing the account menu with Escape does not return focus to the account button (the student bar has the same gap).
- Opening the drawer leaves the account menu open behind it.
- The phone workspace switch loses its error message when the menu closes.
- `aria-controls` on the account button names the menu only while it is open (the same as the student bar).
- The checks write screenshots on every run, and nothing covers crossing the breakpoint.
