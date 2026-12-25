// Fictional HTTP fixtures exercise real admin pages; database rules are tested separately.
import assert from 'node:assert/strict';
import { academicStore } from './academic-fixtures.mjs';
const reasonLabel = 'Reason (recorded in the audit log)';
const reason = 'Fictional browser verification.';
const routes = [['learning-centres', 'Learning Centres', 'Add learning centre'], ['faculties', 'Faculties & Programmes', 'Add faculty'], ['semesters', 'Semesters', 'Add semester'], ['coordinator-assignments', 'Coordinators', 'Add coordinator']];
// S3-P004-038: the drill-down levels below the Faculties root, checked for layout with the pages above.
const levels = [['faculties/1', 'Faculties & Programmes', 'Add department'], ['faculties/1/departments/1', 'Faculties & Programmes', 'Add programme'], ['faculties/1/departments/1/programmes/1', 'Faculties & Programmes', 'Add curriculum']];
async function save(dialog) { await dialog.getByLabel(reasonLabel).fill(reason); await dialog.getByRole('button', { name: 'Save', exact: true }).click(); }
async function confirm(page, title, action) {
  const dialog = page.getByRole('dialog', { name: title, exact: true }); await dialog.waitFor();
  assert.equal(await dialog.getByRole('button', { name: action, exact: true }).isDisabled(), true);
  await dialog.getByLabel(reasonLabel).fill(reason); await dialog.getByRole('button', { name: action, exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
}
export async function academicUiChecks({ check, mock, base }) {
  await check('menu names: Faculties & Programmes, Semesters, Curriculum & Subjects (S3-P004-045)', async page => {
    await mock(page); await page.goto(base + '/admin/faculties');
    const nav = page.getByRole('navigation').first();
    for (const name of ['Learning Centres', 'Faculties & Programmes', 'Coordinators', 'Semesters', 'Curriculum & Subjects']) await nav.getByRole('link', { name, exact: true }).waitFor();
    for (const old of ['Academic Structure', 'Academic Semesters', 'Subjects & Prerequisites']) assert.equal(await nav.getByRole('link', { name: old, exact: true }).count(), 0, old);
    await page.getByRole('heading', { name: 'Faculties & Programmes', exact: true }).first().waitFor();
  });
  await check('clickable rows highlight on hover in a colour different from the table header (S3-P004-048)', async page => {
    await mock(page); await page.goto(base + '/admin/faculties');
    const table = page.getByRole('region', { name: 'Faculties', exact: true }); await table.waitFor();
    const row = table.locator('tbody tr').first(), cell = row.locator('td').nth(1);
    const header = await table.locator('thead th').first().evaluate(el => getComputedStyle(el).backgroundColor);
    const before = await cell.evaluate(el => getComputedStyle(el).backgroundColor);
    await cell.hover(); await page.waitForTimeout(250);
    const after = await cell.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.notEqual(after, before, 'the row changes colour on hover'); assert.notEqual(after, header, 'the hover colour differs from the header');
    assert.match(await row.locator('td').first().evaluate(el => getComputedStyle(el).boxShadow), /inset/, 'accent bar on the left');
  });
  await check('setup tables are numbered and searchable (S3-P004-045)', async page => {
    await mock(page);
    for (const [path, label, query, shown, all] of [['faculties', 'Faculties', 'other', 'Showing 1 to 1 of 1 faculty (filtered from 2 total)', 'Showing 1 to 2 of 2 faculties'], ['semesters', 'Academic semesters', 'short', 'Showing 1 to 1 of 1 semester (filtered from 3 total)', 'Showing 1 to 3 of 3 semesters'], ['learning-centres', 'Learning centres', 'zzz', 'Showing 0 to 0 of 0 learning centres (filtered from 1 total)', 'Showing 1 to 1 of 1 learning centre'], ['coordinator-assignments', 'Coordinator assignments', 'TEST', 'Showing 1 to 1 of 1 assignment', 'Showing 1 to 1 of 1 assignment']]) {
      await page.goto(base + '/admin/' + path);
      const table = page.getByRole('region', { name: label, exact: true }); await table.waitFor();
      assert.equal((await table.locator('thead th').first().innerText()).trim(), 'No.', path);
      assert.equal((await table.locator('tbody tr').first().locator('td').first().innerText()).trim(), '1', path);
      // DataTables-style count below the table (S3-P004-049); nothing above it but the search.
      const footer = page.locator('.admin-table-count'); assert.equal(await footer.innerText(), all, path);
      assert.ok(await footer.evaluate(el => !!(el.compareDocumentPosition(document.querySelector('.admin-table-scroll')) & Node.DOCUMENT_POSITION_PRECEDING)), path + ' count is below the table');
      await page.getByLabel('Search', { exact: true }).fill(query);
      await page.getByText(shown, { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
      assert.equal(await page.getByLabel('Search', { exact: true }).inputValue(), '');
    }
  });
  for (const [path, title, opener] of routes) {
    await check(title + ': loading, failure/retry, empty and forbidden', async page => {
      const state = await mock(page, { delay: 250, fail: true }); await page.goto(base + '/admin/' + path);
      await page.getByText('Loading academic setup…', { exact: true }).waitFor();
      await page.getByRole('alert').filter({ hasText: 'Fixture service unavailable' }).waitFor();
      assert.equal(await page.getByRole('button', { name: opener, exact: true }).isDisabled(), true);
      state.fail = false; state.empty = true; delete state.academic;
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await page.getByText(path === 'learning-centres' ? 'No learning centres configured.' : path === 'faculties' ? 'No faculties configured.' : path === 'departments' ? 'No departments configured.' : path === 'semesters' ? 'No semesters configured.' : path === 'programmes' ? 'No programmes configured.' : 'No coordinator assignments configured.', { exact: true }).waitFor();
      assert.equal(await page.locator('.admin-card').count(), 1);
      await page.unroute(/\/api\//); const forbidden = await mock(page, { roles: ['COORDINATOR'] });
      await page.goto(base + '/admin/' + path + '?test-session=forbidden');
      await page.getByRole('alert').filter({ hasText: 'does not have access' }).waitFor();
      assert.equal((forbidden.requests ?? []).filter(r => r.path.startsWith('/api/admin')).length, 0);
    });
  }
  for (const [path, noun, codeLabel, nameLabel] of [['learning-centres', 'learning centre', 'Centre code', 'Centre name'], ['faculties', 'faculty', 'Faculty code', 'Faculty name']]) {
    await check(noun + ': modal focus, reason, create/edit, soft deactivate/reactivate and server failure', async page => {
      const state = await mock(page); await page.goto(base + '/admin/' + path);
      const opener = page.getByRole('button', { name: 'Add ' + noun, exact: true }); await opener.waitFor(); await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Add ' + noun, exact: true }); await dialog.waitFor();
      assert.equal(await dialog.getByLabel(codeLabel).evaluate(el => el === document.activeElement), true);
      assert.equal(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); assert.equal(await opener.evaluate(el => el === document.activeElement), true);
      await opener.click(); await dialog.getByLabel(codeLabel).fill('NEW'); await dialog.getByLabel(nameLabel).fill('Fictional new ' + noun);
      await page.screenshot({ path: '.wrangler/admin-review/academic-' + path + '-dialog-desktop.png', fullPage: true });
      await dialog.getByLabel(reasonLabel).fill('   '); assert.equal(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
      state.mutationError = { status: 409, code: 'CONFLICT', message: 'Fictional duplicate code.' }; await save(dialog);
      await dialog.getByRole('alert').filter({ hasText: 'Fictional duplicate code.' }).waitFor(); assert.equal(await dialog.isVisible(), true);
      delete state.mutationError; await save(dialog); await dialog.waitFor({ state: 'hidden' }); await page.getByText('Fictional new ' + noun, { exact: true }).waitFor();
      // Faculties are named by name, not code (S3-P004-046); learning centres keep their code.
      const byName = noun === 'faculty';
      await page.getByRole('button', { name: 'Edit ' + (byName ? 'Fictional new ' + noun : 'NEW'), exact: true }).click();
      const edit = page.getByRole('dialog', { name: 'Edit ' + noun, exact: true }); await edit.getByLabel(nameLabel).fill('Fictional updated ' + noun); await save(edit); await edit.waitFor({ state: 'hidden' });
      const row = page.getByRole('row').filter({ hasText: 'Fictional updated ' + noun }); await row.getByText('Active', { exact: true }).waitFor();
      await row.getByRole('button', { name: 'Deactivate ' + (byName ? 'Fictional updated ' + noun : 'NEW') }).click(); await confirm(page, 'Deactivate ' + noun, 'Deactivate'); await row.getByText('Inactive', { exact: true }).waitFor();
      await row.getByRole('button', { name: 'Reactivate ' + (byName ? 'Fictional updated ' + noun : 'NEW') }).click(); await confirm(page, 'Reactivate ' + noun, 'Reactivate'); await row.getByText('Active', { exact: true }).waitFor();
      assert.ok(state.bodies.every(b => b.body.reason === reason)); assert.ok(state.bodies.every(b => b.method !== 'DELETE'));
      await page.screenshot({ path: '.wrangler/admin-review/academic-' + path + '-desktop.png', fullPage: true });
    });
  }
  // S3-P004-038: one Academic Structure drill-down replaces the Faculties, Departments and Programmes pages.
  const structure = page => ({
    crumbs: page.getByRole('navigation', { name: 'Academic structure path', exact: true }),
    region: name => page.getByRole('region', { name, exact: true }),
  });
  await check('academic structure: rows open each level, pill breadcrumb with sibling menus, names not codes for faculties and departments (S3-P004-046)', async page => {
    await mock(page); const { crumbs, region } = structure(page); await page.goto(base + '/admin/faculties');
    const faculties = region('Faculties'); await faculties.waitFor();
    assert.deepEqual((await faculties.locator('thead th').allInnerTexts()).map(t => t.trim()).slice(0, 2), ['No.', 'Name'], 'no Code column for faculties');
    const testRow = faculties.locator('tbody tr').filter({ hasText: 'Fictional faculty' }).first();
    await testRow.getByText('1 department', { exact: true }).waitFor();
    assert.equal(await faculties.getByText('TEST', { exact: true }).count(), 0, 'no faculty code shown');
    await testRow.locator('td').nth(1).click(); await page.waitForURL(base + '/admin/faculties/1');
    const departments = region('Departments'); await departments.getByText('Fictional department', { exact: true }).waitFor();
    assert.equal(await departments.getByText('Fictional other department').count(), 0);
    assert.equal(await departments.getByText('DEPT', { exact: true }).count(), 0, 'no department code shown');
    await departments.getByRole('link', { name: 'Open Fictional department', exact: true }).click(); await page.waitForURL(base + '/admin/faculties/1/departments/1');
    const programmes = region('Programmes'); await programmes.getByText('TEST', { exact: true }).waitFor();
    assert.equal(await programmes.getByText('LEGACY').count(), 0);
    await programmes.locator('tbody tr').first().locator('td').nth(2).click(); await page.waitForURL(base + '/admin/faculties/1/departments/1/programmes/1');
    const curricula = region('Curriculums'); await curricula.getByRole('button', { name: 'Edit TEST 2026', exact: true }).waitFor();
    assert.equal(await curricula.locator('tbody tr').count(), 1);
    assert.deepEqual((await crumbs.locator('.admin-crumb-pill').allInnerTexts()).map(t => t.trim()), ['Fictional faculty', 'Fictional department', 'TEST']);
    assert.equal(await crumbs.locator('[aria-current="page"]').innerText(), 'TEST');
    // The faculty crumb lists its siblings; Escape closes the menu; picking one jumps there.
    await crumbs.getByRole('button', { name: 'Other faculties', exact: true }).click();
    const menu = crumbs.getByRole('list', { name: 'Other faculties' }); await menu.waitFor();
    await page.keyboard.press('Escape'); await menu.waitFor({ state: 'detached' });
    await crumbs.getByRole('button', { name: 'Other faculties', exact: true }).click();
    await crumbs.getByRole('list', { name: 'Other faculties' }).getByRole('link', { name: 'Fictional other faculty', exact: true }).click(); await page.waitForURL(base + '/admin/faculties/2');
    await page.goBack(); await page.waitForURL(base + '/admin/faculties/1/departments/1/programmes/1'); await curricula.waitFor();
    await page.reload(); await curricula.getByRole('button', { name: 'Edit TEST 2026', exact: true }).waitFor();
    await page.screenshot({ path: '.wrangler/admin-review/academic-structure-programme-desktop.png', fullPage: true });
    await crumbs.getByRole('link', { name: 'Faculties', exact: true }).click(); await page.waitForURL(base + '/admin/faculties'); await faculties.waitFor();
  });
  await check('academic structure: add at each level sends the parent without asking; summary edit and deactivate (S3-P004-038)', async page => {
    const state = await mock(page); const { region } = structure(page); await page.goto(base + '/admin/faculties/1');
    await page.getByRole('button', { name: 'Add department', exact: true }).click();
    const department = page.getByRole('dialog', { name: 'Add department', exact: true }); await department.waitFor();
    assert.equal(await department.getByLabel('Faculty', { exact: true }).count(), 0);
    await department.getByLabel('Department code').fill('NEWD'); await department.getByLabel('Department name').fill('Fictional new department'); await save(department); await department.waitFor({ state: 'hidden' });
    assert.deepEqual(state.bodies.at(-1).body, { departmentCode: 'NEWD', departmentName: 'Fictional new department', facultyId: 1, reason });
    await region('Departments').getByText('Fictional new department', { exact: true }).waitFor();
    await page.goto(base + '/admin/faculties/1/departments/1');
    await page.getByRole('button', { name: 'Add programme', exact: true }).click();
    const programme = page.getByRole('dialog', { name: 'Add programme', exact: true }); await programme.waitFor();
    assert.equal(await programme.getByLabel('Department', { exact: true }).count(), 0); assert.equal(await programme.getByLabel('Level', { exact: true }).count(), 0);
    await programme.getByLabel('Programme code').fill('NEWP'); await programme.getByLabel('Programme name').fill('Fictional new programme'); await save(programme); await programme.waitFor({ state: 'hidden' });
    assert.deepEqual(state.bodies.at(-1).body, { programmeCode: 'NEWP', programmeName: 'Fictional new programme', level: null, departmentId: 1, reason });
    await region('Programmes').getByText('NEWP', { exact: true }).waitFor();
    await page.goto(base + '/admin/faculties/1/departments/1/programmes/1');
    await page.getByRole('button', { name: 'Add curriculum', exact: true }).click();
    const curriculum = page.getByRole('dialog', { name: 'Add curriculum', exact: true }); await curriculum.waitFor();
    assert.equal(await curriculum.getByLabel('Programme', { exact: true }).count(), 0);
    await curriculum.getByLabel('Version').fill('2027'); await curriculum.getByLabel('Total credits').fill('130'); await curriculum.getByLabel('Effective year').fill('2027'); await save(curriculum); await curriculum.waitFor({ state: 'hidden' });
    assert.equal(state.bodies.at(-1).body.programmeId, 1); assert.equal(state.bodies.at(-1).body.curriculumVersion, '2027');
    const created = region('Curriculums').getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit TEST 2027', exact: true }) }); await created.getByText('130', { exact: true }).waitFor();
    // Summary actions act on the record whose level is open.
    await page.getByRole('button', { name: 'Edit TEST', exact: true }).click(); const edit = page.getByRole('dialog', { name: 'Edit programme', exact: true });
    await edit.getByLabel('Programme name').fill('Fictional renamed programme'); await save(edit); await edit.waitFor({ state: 'hidden' });
    assert.deepEqual(state.bodies.at(-1).body, { programmeName: 'Fictional renamed programme', reason });
    await page.locator('.admin-structure-summary').getByText('Fictional renamed programme', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Deactivate TEST', exact: true }).click(); await confirm(page, 'Deactivate programme', 'Deactivate');
    await page.locator('.admin-structure-summary').getByText('Inactive', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add curriculum', exact: true }).isDisabled(), true);
    await page.getByText('Reactivate this programme to add curricula.', { exact: true }).waitFor();
    assert.ok(state.bodies.every(b => b.body.reason === reason)); assert.ok(state.bodies.every(b => b.method !== 'DELETE'));
  });
  await check('academic structure: inactive parent disables add with a note; children still open (S3-P004-038)', async page => {
    const state = await mock(page); academicStore(state).faculties[0].isActive = false; const { region } = structure(page);
    await page.goto(base + '/admin/faculties/1'); await region('Departments').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add department', exact: true }).isDisabled(), true);
    await page.getByText('Reactivate this faculty to add departments.', { exact: true }).waitFor();
    await region('Departments').getByRole('link', { name: 'Open Fictional department', exact: true }).click(); await page.waitForURL(base + '/admin/faculties/1/departments/1');
    // The database refuses a programme under an inactive faculty, so an active department of an inactive faculty cannot add one either.
    await region('Programmes').waitFor(); assert.equal(await page.getByRole('button', { name: 'Add programme', exact: true }).isDisabled(), true);
    await page.getByText('Reactivate Fictional faculty to add programmes.', { exact: true }).waitFor();
  });
  await check('academic structure: department moved to another faculty from its page follows it; mismatched and unknown addresses show not found (S3-P004-038)', async page => {
    const state = await mock(page); academicStore(state).departments.push({ departmentId: 3, departmentCode: 'NEWD', departmentName: 'Fictional movable department', facultyId: 1, isActive: true });
    const { crumbs, region } = structure(page);
    // Moved from the faculty's list: the row leaves and the notice names the new faculty.
    await page.goto(base + '/admin/faculties/1'); await region('Departments').getByRole('button', { name: 'Edit Fictional department', exact: true }).waitFor();
    academicStore(state).departments.push({ departmentId: 5, departmentCode: 'LISTD', departmentName: 'Fictional listed department', facultyId: 1, isActive: true }); await page.reload();
    await region('Departments').getByRole('button', { name: 'Edit Fictional listed department', exact: true }).click(); const fromList = page.getByRole('dialog', { name: 'Edit department', exact: true });
    await fromList.getByLabel('Faculty', { exact: true }).selectOption('2'); await save(fromList); await fromList.waitFor({ state: 'hidden' });
    await page.getByText('Moved Fictional listed department to Fictional other faculty.', { exact: true }).waitFor(); assert.equal(await region('Departments').getByText('Fictional listed department').count(), 0);
    await page.goto(base + '/admin/faculties/1/departments/3');
    await page.getByRole('button', { name: 'Edit Fictional movable department', exact: true }).click(); const edit = page.getByRole('dialog', { name: 'Edit department', exact: true });
    await edit.getByLabel('Faculty', { exact: true }).selectOption('2'); await save(edit); await edit.waitFor({ state: 'hidden' });
    await page.waitForURL(base + '/admin/faculties/2/departments/3');
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Academic structure path"]')?.textContent?.includes('Fictional other faculty'));
    assert.deepEqual((await crumbs.locator('.admin-crumb-pill').allInnerTexts()).map(t => t.trim()), ['Fictional other faculty', 'Fictional movable department']);
    for (const stale of ['/admin/faculties/1/departments/2', '/admin/faculties/99', '/admin/faculties/1/departments/1/programmes/2']) {
      await page.goto(base + stale); await page.getByRole('alert').filter({ hasText: 'This record is not here any more.' }).waitFor();
      assert.equal(await page.getByText('Fictional other department').count(), 0); assert.equal(await page.getByText('Fictional legacy programme').count(), 0);
    }
    await page.getByRole('link', { name: 'Back to Faculties', exact: true }).click(); await page.waitForURL(base + '/admin/faculties');
  });
  await check('academic structure: old addresses redirect and the menu has one Faculties & Programmes link (S3-P004-038)', async page => {
    await mock(page); const { region } = structure(page);
    for (const old of ['departments', 'programmes']) { await page.goto(base + '/admin/' + old); await page.waitForURL(base + '/admin/faculties'); await region('Faculties').waitFor(); }
    const nav = page.getByRole('navigation', { name: 'Administration navigation' });
    await nav.getByRole('link', { name: 'Faculties & Programmes', exact: true }).waitFor();
    for (const gone of ['Faculties', 'Departments', 'Programmes']) assert.equal(await nav.getByRole('link', { name: gone, exact: true }).count(), 0);
    await page.goto(base + '/admin/faculties/1/departments/1'); await region('Programmes').waitFor();
    assert.equal(await nav.getByRole('link', { name: 'Faculties & Programmes', exact: true }).getAttribute('aria-current'), 'page');
    assert.equal(await page.getByRole('heading', { name: 'Faculties & Programmes', exact: true, level: 1 }).count(), 1);
  });
  await check('academic structure: move a programme between departments, plain message when a coordinator assignment blocks it (S3-P004-038)', async page => {
    const state = await mock(page), data = academicStore(state); const { region } = structure(page);
    data.departments.push({ departmentId: 3, departmentCode: 'OLDD', departmentName: 'Fictional inactive department', facultyId: 1, isActive: false });
    data.faculties.push({ facultyId: 3, facultyCode: 'OLDF', facultyName: 'Fictional inactive faculty', isActive: false });
    data.departments.push({ departmentId: 4, departmentCode: 'ORPH', departmentName: 'Fictional department of an inactive faculty', facultyId: 3, isActive: true });
    await page.goto(base + '/admin/faculties/1/departments/1'); await region('Programmes').waitFor();
    await page.getByRole('button', { name: 'Move TEST', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move programme · TEST', exact: true }); await dialog.waitFor();
    assert.deepEqual(await dialog.getByLabel('Department', { exact: true }).locator('option').allInnerTexts(), ['Choose…', 'Fictional other department · Fictional other faculty']);
    await dialog.getByLabel('Department', { exact: true }).selectOption('2'); await dialog.getByText('Faculty will be set to Fictional other faculty.').waitFor();
    await save(dialog);
    await dialog.getByRole('alert').filter({ hasText: 'TEST has an active coordinator assignment. End it in Coordinators before moving the programme to another faculty.' }).waitFor();
    data.assignments[0].endedAt = '2026-11-02T00:00:00Z'; await save(dialog); await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Moved TEST to Fictional other department.', { exact: true }).waitFor();
    assert.equal(await region('Programmes').count() + await page.getByText('No programmes in this department yet.', { exact: true }).count(), 1);
    assert.equal(await page.locator('tbody').getByText('TEST', { exact: true }).count(), 0); // the moved programme left this department
    assert.equal(data.programmes[0].departmentId, 2); assert.deepEqual(state.bodies.at(-1).body, { departmentId: 2, reason });
    // Moving the open programme from its own page follows it to its new address.
    await page.goto(base + '/admin/faculties/2/departments/2/programmes/1'); await page.getByRole('button', { name: 'Move TEST', exact: true }).click();
    await dialog.getByLabel('Department', { exact: true }).selectOption('1'); await save(dialog); await dialog.waitFor({ state: 'hidden' });
    await page.waitForURL(base + '/admin/faculties/1/departments/1/programmes/1');
  });
  await check('academic structure: programmes with no department are listed on the root and can be moved in (S3-P004-038)', async page => {
    await mock(page); const { region } = structure(page); await page.goto(base + '/admin/faculties');
    const orphans = page.getByRole('region', { name: 'Programmes with no department', exact: true });
    await orphans.getByText('1 programme has no department. Move it into a department so it appears in the structure.', { exact: true }).waitFor();
    await orphans.getByText('LEGACY · Fictional legacy programme', { exact: true }).waitFor();
    await orphans.getByRole('button', { name: 'Move LEGACY', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move programme · LEGACY', exact: true }); await dialog.getByLabel('Department', { exact: true }).selectOption('1'); await save(dialog); await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Moved LEGACY to Fictional department.', { exact: true }).waitFor();
    assert.equal(await orphans.count(), 0);
    await page.goto(base + '/admin/faculties/1/departments/1'); await region('Programmes').getByText('LEGACY', { exact: true }).waitFor();
  });
  await check('academic structure: reused codes give plain messages before sending, own code is not a duplicate, server fallback (S3-P004-038)', async page => {
    const state = await mock(page); await page.goto(base + '/admin/faculties/1');
    const posts = () => (state.bodies ?? []).filter(b => b.method === 'POST').length;
    await page.getByRole('button', { name: 'Add department', exact: true }).click(); const add = page.getByRole('dialog', { name: 'Add department', exact: true });
    await add.getByLabel('Department code').fill('DOTHER'); await add.getByLabel('Department name').fill('Fictional duplicate'); await save(add);
    await add.getByRole('alert').filter({ hasText: 'DOTHER is already used by Fictional other department. Choose a different code.' }).waitFor(); assert.equal(posts(), 0);
    await add.getByLabel('Department code').fill('dother'); await save(add); await add.waitFor({ state: 'hidden' }); assert.equal(posts(), 1);
    await page.getByRole('button', { name: 'Edit Fictional department', exact: true }).click(); const edit = page.getByRole('dialog', { name: 'Edit department', exact: true });
    await edit.getByLabel('Department name').fill('Fictional renamed department'); await save(edit); await edit.waitFor({ state: 'hidden' });
    await page.goto(base + '/admin/faculties');
    await page.getByRole('button', { name: 'Add faculty', exact: true }).click(); const faculty = page.getByRole('dialog', { name: 'Add faculty', exact: true });
    await faculty.getByLabel('Faculty code').fill(' OTHER '); await faculty.getByLabel('Faculty name').fill('Fictional duplicate'); await save(faculty);
    await faculty.getByRole('alert').filter({ hasText: 'OTHER is already used by Fictional other faculty. Choose a different code.' }).waitFor(); await page.keyboard.press('Escape');
    await page.goto(base + '/admin/faculties/1/departments/1');
    await page.getByRole('button', { name: 'Add programme', exact: true }).click(); const programme = page.getByRole('dialog', { name: 'Add programme', exact: true });
    await programme.getByLabel('Programme code').fill('LEGACY'); await programme.getByLabel('Programme name').fill('Fictional duplicate'); await save(programme);
    await programme.getByRole('alert').filter({ hasText: 'LEGACY is already used by Fictional legacy programme. Choose a different code.' }).waitFor();
    state.mutationError = { status: 409, code: 'PROGRAMME_CODE_TAKEN', message: 'Another programme already uses this code. Choose a different code.' };
    await programme.getByLabel('Programme code').fill('NEWP'); await save(programme);
    await programme.getByRole('alert').filter({ hasText: 'Another programme already uses this code. Choose a different code.' }).waitFor(); delete state.mutationError; await page.keyboard.press('Escape');
    await page.goto(base + '/admin/faculties/1/departments/1/programmes/1');
    await page.getByRole('button', { name: 'Add curriculum', exact: true }).click(); const curriculum = page.getByRole('dialog', { name: 'Add curriculum', exact: true });
    await curriculum.getByLabel('Version').fill('2026'); await curriculum.getByLabel('Total credits').fill('130'); await save(curriculum);
    await curriculum.getByRole('alert').filter({ hasText: 'This programme already has curriculum version 2026. Choose a different version.' }).waitFor(); await page.keyboard.press('Escape');
    await page.goto(base + '/admin/learning-centres');
    await page.getByRole('button', { name: 'Add learning centre', exact: true }).click(); const centre = page.getByRole('dialog', { name: 'Add learning centre', exact: true });
    await centre.getByLabel('Centre code').fill('TEST'); await centre.getByLabel('Centre name').fill('Fictional duplicate'); await save(centre);
    await centre.getByRole('alert').filter({ hasText: 'TEST is already used by Fictional learning centre. Choose a different code.' }).waitFor();
    assert.equal(posts(), 2); // 'dother', and NEWP refused by the server; no duplicate was sent
    await page.keyboard.press('Escape'); await centre.waitFor({ state: 'hidden' });
  });
  for (const width of [1440, 375]) await check('programmes: Students by intake column lists each intake year, not set and no students at ' + width + ' (S3-P004-037)', async page => {
    const state = await mock(page); await page.setViewportSize({ width, height: 900 }); await page.goto(base + '/admin/faculties/1/departments/1/programmes/1');
    const table = page.getByRole('region', { name: 'Curriculums', exact: true }); await table.waitFor();
    if (width === 1440) assert.ok((await table.getByRole('columnheader').allInnerTexts()).includes('Students by intake'));
    const first = table.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit TEST 2026', exact: true }) });
    assert.deepEqual(await first.locator('.admin-intakes li').allInnerTexts(), ['2027 intake: 12', '2026 intake: 225', 'Not set: 3']);
    assert.equal(await first.locator('td[data-label="Students by intake"]').count(), 1);
    // A new curriculum has no students yet.
    await page.getByRole('button', { name: 'Add curriculum', exact: true }).click(); const add = page.getByRole('dialog', { name: 'Add curriculum', exact: true }); await add.waitFor();
    await add.getByLabel('Version').fill('2028'); await add.getByLabel('Total credits').fill('130');
    await save(add); await add.waitFor({ state: 'hidden' });
    const created = table.getByRole('row').filter({ has: page.getByRole('button', { name: 'Edit TEST 2028', exact: true }) });
    assert.deepEqual(await created.locator('.admin-intakes li').allInnerTexts(), ['No students']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no horizontal page scroll at ' + width);
    assert.ok(state.requests.some(request => request.path === '/api/admin/academic-setup/curricula'));
    await table.scrollIntoViewIfNeeded();
    await page.screenshot({ path: '.wrangler/admin-review/academic-programmes-intakes-' + width + '.png', fullPage: true });
  }, width);
  await check('semesters: overlapping dates are refused in the dialog; an unusual length only warns and still saves (S3-P004-051)', async page => {
    const state = await mock(page); await page.goto(base + '/admin/semesters');
    await page.getByRole('button', { name: 'Edit 2026/2027 · Semester 2', exact: true }).click(); const second = page.getByRole('dialog', { name: 'Edit semester', exact: true });
    await second.getByLabel('Start date', { exact: true }).fill('2027-03-01'); await second.getByLabel('End date', { exact: true }).fill('2027-08-01');
    await second.getByText('22 weeks · longer than usual', { exact: true }).waitFor();
    // S4-P004-027: lowering maxSubjects below highestApprovedGroup (3) warns without blocking save.
    await second.getByLabel('Maximum subjects', { exact: true }).fill('2');
    await second.getByText('Subjects are already approved up to Group 3. Higher groups will become Not set.', { exact: true }).waitFor();
    await save(second); await second.waitFor({ state: 'hidden' });
    assert.equal(state.bodies.at(-1).body.endDate, '2027-08-01', 'a warning does not block saving');
    assert.equal(state.bodies.at(-1).body.maxSubjects, 2, 'lowering maxSubjects warning does not block saving');
    const sent = state.bodies.length;
    await page.getByRole('button', { name: 'Edit 2026/2027 · Semester 3', exact: true }).click(); const third = page.getByRole('dialog', { name: 'Edit semester', exact: true });
    await third.getByLabel('Start date', { exact: true }).fill('2027-07-15'); await third.getByLabel('End date', { exact: true }).fill('2027-08-30');
    // S4-P004-008: the problem shows under the field as soon as the dates change, and Save stays off.
    await third.getByText('These dates overlap 2026/2027 – Semester 2 (1 Mar 2027 to 1 Aug 2027).', { exact: true }).waitFor();
    assert.equal(await third.getByLabel('Start date', { exact: true }).getAttribute('aria-invalid'), 'true');
    await third.getByLabel(reasonLabel).fill(reason);
    assert.equal(await third.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
    assert.equal(state.bodies.length, sent, 'nothing is sent');
    await third.getByLabel('Start date', { exact: true }).fill('2027-08-02'); await third.getByLabel('End date', { exact: true }).fill('2027-08-31');
    await save(third); await third.waitFor({ state: 'hidden' });
  });
  await check('semesters: dates in the past are refused in the dialog; the pickers start at today', async page => {
    const state = await mock(page); await page.goto(base + '/admin/semesters');
    await page.getByRole('button', { name: 'Add semester', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Add semester', exact: true });
    assert.equal(await dialog.getByLabel('Start date', { exact: true }).getAttribute('min'), '2026-11-01');
    assert.equal(await dialog.getByLabel('Selection opens', { exact: true }).getAttribute('min'), '2026-11-01T00:00');
    await dialog.getByLabel('Academic year (YYYY/YYYY)', { exact: true }).fill('2023/2024'); await dialog.getByLabel('Semester number', { exact: true }).selectOption('2');
    await dialog.getByLabel('Maximum subjects', { exact: true }).fill('3'); await dialog.getByLabel('Maximum credits', { exact: true }).fill('12');
    await dialog.getByText('2023/2024 has already ended. Choose a current or later academic year.', { exact: true }).waitFor();
    await dialog.getByLabel(reasonLabel).fill(reason);
    assert.equal(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
    assert.equal((state.bodies ?? []).length, 0, 'nothing is sent');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  });
  await check('semesters: a start date fills the end date and selection window; typed dates are kept; problems show under their field (S4-P004-008)', async page => {
    const state = await mock(page); await page.goto(base + '/admin/semesters');
    await page.getByRole('button', { name: 'Add semester', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Add semester', exact: true });
    const field = label => dialog.getByLabel(label, { exact: true });
    await field('Academic year (YYYY/YYYY)').fill('2026/2027'); await field('Semester number').selectOption('2');
    await field('Maximum subjects').fill('3'); await field('Maximum credits').fill('12');
    assert.equal(await field('End date').getAttribute('max'), '2027-08-31', 'the picker stops at 31 Aug');
    assert.equal(await field('End date').getAttribute('min'), '2026-11-01');
    await field('Start date').fill('2027-02-20');
    assert.equal(await field('End date').inputValue(), '2027-06-25');
    assert.equal(await field('Selection opens').inputValue(), '2027-01-23T09:00');
    assert.equal(await field('Selection closes').inputValue(), '2027-02-13T23:59');
    await dialog.getByText('18 weeks', { exact: true }).waitFor();
    await page.screenshot({ path: '.wrangler/admin-review/academic-semesters-autofill-desktop.png', fullPage: true });
    // A typed end date is kept when the start moves; the automatic selection window follows the start.
    await field('End date').fill('2027-07-31'); await field('Start date').fill('2027-03-01');
    assert.equal(await field('End date').inputValue(), '2027-07-31');
    assert.equal(await field('Selection opens').inputValue(), '2027-02-01T09:00');
    await field('Selection closes').fill('2027-03-05T10:00');
    await dialog.getByText('Subject selection must close before the semester starts (1 Mar 2027).', { exact: true }).waitFor();
    assert.equal(await field('Selection closes').getAttribute('aria-invalid'), 'true');
    await dialog.getByLabel(reasonLabel).fill(reason);
    assert.equal(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true);
    await field('Selection closes').fill('2027-02-22T23:59');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    const body = state.bodies.at(-1).body;
    assert.equal(body.startDate, '2027-03-01'); assert.equal(body.endDate, '2027-07-31');
    assert.equal(body.selectionOpensAt, '2027-02-01T01:00:00.000Z'); assert.equal(body.selectionClosesAt, '2027-02-22T15:59:00.000Z');
  });
  await check('semesters: nullable current, validated create/edit dates, set/switch/advance current and inline error', async page => {
    const state = await mock(page); await page.goto(base + '/admin/semesters');
    await page.getByRole('group', { name: 'Current semester', exact: true }).getByText('Not configured', { exact: true }).waitFor(); assert.equal(await page.getByRole('group', { name: 'Current semester' }).getByText('Not configured', { exact: true }).count(), 1); assert.equal(await page.getByRole('group', { name: 'Next semester' }).getByText('Not configured', { exact: true }).count(), 1); assert.equal(await page.getByRole('button', { name: 'Advance to next semester' }).count(), 0);
    await page.getByRole('button', { name: 'Add semester', exact: true }).click(); const dialog = page.getByRole('dialog', { name: 'Add semester', exact: true });
    await page.screenshot({ path: '.wrangler/admin-review/academic-semesters-dialog-desktop.png', fullPage: true });
    await dialog.getByLabel('Academic year (YYYY/YYYY)', { exact: true }).fill('invalid'); await dialog.getByLabel('Semester number', { exact: true }).selectOption('1');
    await dialog.getByLabel('Maximum subjects', { exact: true }).fill('4'); await dialog.getByLabel('Maximum credits', { exact: true }).fill('12'); await save(dialog);
    await dialog.getByRole('alert').waitFor(); assert.equal((state.bodies ?? []).length, 0);
    await dialog.getByLabel('Academic year (YYYY/YYYY)', { exact: true }).fill('2027/2028'); await save(dialog); await dialog.waitFor({ state: 'hidden' });
    assert.equal(state.bodies.at(-1).body.startDate, null); assert.equal(state.bodies.at(-1).body.endDate, null);
    await page.getByRole('button', { name: 'Edit 2027/2028 · Semester 1', exact: true }).click(); const edit = page.getByRole('dialog', { name: 'Edit semester', exact: true });
    await edit.getByLabel('Start date', { exact: true }).fill('2027-09-01'); await edit.getByLabel('End date', { exact: true }).fill('2027-12-31'); await save(edit); await edit.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 1', exact: true }).click();
    const current = page.getByRole('dialog', { name: 'Set current semester', exact: true }); state.mutationError = { status: 409, code: 'CONFLICT', message: 'Fictional current update failed.' };
    await current.getByLabel(reasonLabel).fill(reason); await current.getByRole('button', { name: 'Set current', exact: true }).click(); await current.getByRole('alert').filter({ hasText: 'Fictional current update failed.' }).waitFor();
    delete state.mutationError; await current.getByRole('button', { name: 'Set current', exact: true }).click(); await current.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Advance to next semester' }).click(); await confirm(page, 'Set current semester', 'Set current');
    assert.equal(academicStore(state).semesters.find(s => s.isCurrent).semesterId, 2); assert.equal(academicStore(state).semesters.filter(s => s.isCurrent).length, 1);
    await page.getByRole('button', { name: 'Set current 2027/2028 · Semester 1', exact: true }).click(); await confirm(page, 'Set current semester', 'Set current');
    assert.equal(academicStore(state).semesters.find(s => s.isCurrent).semesterId, 4);
    await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 1', exact: true }).click(); await confirm(page, 'Set current semester', 'Set current');
    // Saving refreshes the list, which briefly unmounts the table; wait for the reloaded state before counting.
    await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 2', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 1', exact: true }).waitFor({ state: 'detached' });
    const add = page.getByRole('button', { name: 'Add semester', exact: true });
    const advance = page.getByRole('button', { name: 'Advance to next semester', exact: true });
    assert.equal(await add.locator('svg[aria-hidden="true"]').count(), 1);
    assert.equal(await page.locator('.admin-semester-current-row').count(), 1);
    assert.equal(await page.locator('.admin-semester-current-badge').innerText(), 'Current');
    assert.equal(await page.getByRole('button', { name: 'Edit 2026/2027 · Semester 1', exact: true }).count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 1', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 2', exact: true }).count(), 1);
    for (const button of [add, advance, page.getByRole('button', { name: 'Edit 2026/2027 · Semester 1', exact: true }), page.getByRole('button', { name: 'Set current 2026/2027 · Semester 2', exact: true })]) {
      const box = await button.boundingBox(); assert.ok(box && box.height >= 44);
      assert.ok(Number.parseFloat(await button.evaluate(el => getComputedStyle(el).fontSize)) >= 14);
    }
    // S3-P004-025: semester types and dates read in words, not database codes or ISO dates.
    const semesterText = await page.getByRole('region', { name: 'Academic semesters', exact: true }).innerText();
    assert.match(semesterText, /Regular/); assert.match(semesterText, /Short/); assert.doesNotMatch(semesterText, /NORMAL|SHORT|2027-09-01|— to —/);
    assert.match(semesterText, /Not set/); assert.match(semesterText, /Sept? 2027 to .*Dec 2027/);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: '.wrangler/admin-review/academic-semesters-desktop.png', fullPage: true });
    for (const width of [375, 800, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page should not overflow at ' + width + 'px');
    }
    await page.setViewportSize({ width: 375, height: 844 });
    const tableRegion = page.getByRole('region', { name: 'Academic semesters', exact: true });
    await tableRegion.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await page.getByRole('button', { name: 'Set current 2026/2027 · Semester 2', exact: true }).waitFor();
    await page.screenshot({ path: '.wrangler/admin-review/academic-semesters-375.png', fullPage: true });
  });
  await check('coordinators: eligible picker, search/empty, active reference filtering, duplicate, end history and add one programme (S3-P004-040)', async page => {
    const state = await mock(page), data = academicStore(state);
    data.faculties.push({ facultyId: 3, facultyCode: 'OLD', facultyName: 'Fictional inactive faculty', isActive: false });
    data.centres.push({ learningCentreId: 3, centreCode: 'OLD', centreName: 'Fictional inactive centre', isActive: false });
    await page.goto(base + '/admin/coordinator-assignments'); await page.getByRole('heading', { name: 'Coordinators', exact: true }).first().waitFor();
    await page.getByRole('navigation').getByRole('link', { name: 'Coordinators', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add coordinator', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add coordinator', exact: true }), picker = dialog.getByLabel('Coordinator account', { exact: true }); await picker.waitFor();
    await page.screenshot({ path: '.wrangler/admin-review/academic-assignments-dialog-desktop.png', fullPage: true });
    assert.equal(await picker.locator('option').count(), 3);
    assert.equal(await dialog.getByLabel('Faculty', { exact: true }).locator('option').count(), 3);
    const centres = dialog.getByRole('group', { name: 'Learning centres' });
    assert.equal(await centres.getByRole('checkbox').count(), 1, 'only active centres');
    const search = dialog.getByLabel('Find coordinator by name or email', { exact: true }); await search.fill('no-such-coordinator');
    await dialog.getByText('No eligible coordinators found.', { exact: false }).waitFor(); await search.fill('Account 2');
    await picker.locator('option[value="2"]').waitFor({ state: 'attached' }); await picker.selectOption('2');
    await dialog.getByLabel('Faculty', { exact: true }).selectOption('1');
    assert.equal(await dialog.getByLabel('Programme', { exact: true }).count(), 0, 'whole faculty is the default');
    await dialog.getByLabel('One programme', { exact: true }).check(); await dialog.getByLabel('Programme', { exact: true }).selectOption('1');
    await dialog.getByLabel(reasonLabel).fill(reason);
    assert.equal(await dialog.getByRole('button', { name: 'Save', exact: true }).isDisabled(), true, 'a centre is required');
    await centres.getByLabel('Fictional learning centre', { exact: true }).check();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await dialog.getByRole('alert').filter({ hasText: 'This coordinator already has this assignment at this learning centre.' }).waitFor();
    assert.equal(state.requests.filter(r => r.path === '/api/admin/users').every(r => r.search.includes('role=COORDINATOR') && r.search.includes('status=ACTIVE')), true);
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
    const assignmentsTable = page.getByRole('region', { name: 'Coordinator assignments', exact: true });
    await assignmentsTable.getByRole('link', { name: 'Fictional Account 2', exact: true }).waitFor(); await assignmentsTable.getByText('fixture2@example.invalid', { exact: true }).waitFor();
    const assignmentsText = await assignmentsTable.innerText(); assert.doesNotMatch(assignmentsText, /Account #|\d\d:\d\d:\d\d/);
    const endButton = page.getByRole('button', { name: 'End assignment for Fictional Account 2, TEST at Fictional learning centre', exact: true });
    assert.equal(await endButton.innerText(), 'End assignment');
    await endButton.click();
    await page.getByRole('dialog', { name: 'End coordinator assignment', exact: true }).getByText('End Fictional Account 2’s coverage of TEST at Fictional learning centre. Its history is kept.').waitFor();
    await confirm(page, 'End coordinator assignment', 'End assignment');
    assert.equal(await endButton.count(), 0); assert.ok(data.assignments[0].endedAt);
    await page.screenshot({ path: '.wrangler/admin-review/academic-assignments-desktop.png', fullPage: true });
  });
  await check('coordinators: a whole-faculty coordinator at two centres shows Whole faculty with its programme count, and one centre can be ended (S3-P004-040)', async page => {
    const state = await mock(page), data = academicStore(state);
    data.centres.push({ learningCentreId: 4, centreCode: 'PG', centreName: 'Fictional Penang', isActive: true });
    await page.goto(base + '/admin/coordinator-assignments'); await page.getByRole('button', { name: 'Add coordinator', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add coordinator', exact: true }), picker = dialog.getByLabel('Coordinator account', { exact: true });
    await dialog.getByLabel('Find coordinator by name or email', { exact: true }).fill('Account 2');
    await picker.locator('option[value="2"]').waitFor({ state: 'attached' }); await picker.selectOption('2');
    await dialog.getByLabel('Faculty', { exact: true }).selectOption('1');
    assert.equal(await dialog.getByLabel('Whole faculty (all its programmes, including new ones)', { exact: true }).isChecked(), true);
    const centres = dialog.getByRole('group', { name: 'Learning centres' });
    await centres.getByLabel('Fictional learning centre', { exact: true }).check(); await centres.getByLabel('Fictional Penang', { exact: true }).check();
    await dialog.getByLabel(reasonLabel).fill(reason); await dialog.getByRole('button', { name: 'Save', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
    const post = state.bodies.filter(b => b.path === '/api/admin/academic-setup/coordinator-assignments' && b.method === 'POST').at(-1);
    assert.deepEqual({ programmeId: post.body.programmeId, learningCentreIds: post.body.learningCentreIds }, { programmeId: null, learningCentreIds: [1, 4] });
    const table = page.getByRole('region', { name: 'Coordinator assignments', exact: true });
    const faculty = table.locator('tbody tr').filter({ hasText: 'Whole faculty' });
    assert.equal(await faculty.count(), 2);
    assert.match(await faculty.first().innerText(), /1 programme\b/);
    await page.getByRole('button', { name: 'End assignment for Fictional Account 2, whole faculty at Fictional Penang', exact: true }).click();
    await page.getByRole('dialog', { name: 'End coordinator assignment', exact: true }).getByText('End Fictional Account 2’s coverage of Fictional faculty (whole faculty) at Fictional Penang. Its history is kept.', { exact: false }).waitFor();
    await confirm(page, 'End coordinator assignment', 'End assignment');
    assert.equal(await page.getByRole('button', { name: /^End assignment for Fictional Account 2, whole faculty/ }).count(), 1);
  });
  for (const width of [320, 375, 768]) await check('academic pages single card, responsive tables/dialogs and focus at ' + width, async page => {
    await mock(page); await page.setViewportSize({ width, height: 844 });
    for (const [path, title, action] of [...routes, ...levels]) {
      await page.goto(base + '/admin/' + path); const opener = page.getByRole('button', { name: action, exact: true }); await opener.waitFor();
      await page.getByRole('table').first().waitFor(); assert.equal(await page.locator('.admin-card').count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const tableRegion = page.locator('.admin-table-scroll').first();
      assert.equal(await tableRegion.getAttribute('tabindex'), '0');
      if (width <= 600) {
        // S3-P004-025: rows stack with a label per value, so nothing needs a sideways scroll and every row button is on screen.
        assert.ok(await tableRegion.evaluate(el => el.scrollWidth <= el.clientWidth));
        assert.ok(await tableRegion.locator('td[data-label]').count() > 0);
        for (const button of await tableRegion.locator('tbody button').all()) { const b = await button.boundingBox(); assert.ok(b && b.x >= 0 && b.x + b.width <= width, 'row button off screen at ' + width); }
      } else {
        assert.ok(await tableRegion.evaluate(el => el.scrollWidth > el.clientWidth));
        await tableRegion.evaluate(el => { el.scrollLeft = el.scrollWidth; });
        assert.ok(await tableRegion.evaluate(el => el.scrollLeft > 0));
        await tableRegion.evaluate(el => { el.scrollLeft = 0; });
      }
      if (width === 375) await page.screenshot({ path: '.wrangler/admin-review/academic-' + path.replaceAll('/', '-') + '-mobile.png', fullPage: true });
      await opener.click(); const dialog = page.getByRole('dialog'); await dialog.waitFor();
      const box = await dialog.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 844);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 375 || width === 768) await page.screenshot({ path: '.wrangler/admin-review/academic-' + path.replaceAll('/', '-') + '-dialog-' + width + '.png', fullPage: true });
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' }); assert.equal(await opener.evaluate(el => el === document.activeElement), true);
      assert.equal(await page.getByRole('heading', { name: title, exact: true }).count(), 1);
    }
  }, width);
}
