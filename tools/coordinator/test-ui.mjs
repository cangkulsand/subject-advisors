// Real coordinator screens (UC20 imports and the class offering forecast with offering decisions) in the actual application routes with TEST-ONLY Clerk and API fixtures.
// No credentials or database access. Screenshots go to .wrangler/coordinator-review/.
import { build } from 'esbuild';
import { unzipSync, strFromU8 } from 'fflate';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { assertReadable } from '../ui/readability.mjs';
import { adviceOf, createState, handle } from './fixtures.mjs';

process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
const output = await build({ entryPoints: ['tools/auth/local/main.tsx'], bundle: true, write: false, outdir: '.wrangler/coordinator-review', jsx: 'automatic', loader: { '.png': 'dataurl' }, alias: { '@clerk/react': resolve('apps/web/src/features/auth/testing/clerk-mock.tsx') }, define: { 'process.env.NODE_ENV': '"development"', 'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': '"TEST_ONLY_PUBLIC_KEY"' } });
const script = output.outputFiles.find(file => file.path.endsWith('.js')).text;
const css = output.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
const serve = process.argv.includes('--serve');
const engine = await build({ entryPoints: ['packages/shared/src/forecasting/rule-advice/engine.ts'], bundle: true, platform: 'node', write: false, format: 'esm' });
const { rank: rankAdvice } = await import('data:text/javascript;base64,' + Buffer.from(engine.outputFiles[0].contents).toString('base64'));
const serveState = createState({ rankAdvice, seed: 'run' });
const server = createServer(async (req, res) => {
  if (req.url === '/app.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(script); return; }
  if (req.url?.startsWith('/api/')) {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const headers = Object.fromEntries(Object.entries(req.headers).map(([key, value]) => [key, String(value)]));
    const result = handle(serveState, { method: req.method, url: new URL(req.url, 'http://127.0.0.1'), headers, body: raw });
    res.setHeader('Cache-Control', 'no-store');
    for (const [key, value] of Object.entries(result?.headers ?? {})) res.setHeader(key, value);
    if (result?.text !== undefined) { res.statusCode = result.status; res.end(result.text); return; }
    res.setHeader('Content-Type', 'application/json'); res.statusCode = result?.status ?? 404; res.end(JSON.stringify(result?.payload ?? { error: { code: 'NOT_FOUND', message: 'Not found.' } }));
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end('<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>Coordinator preview — fictional data</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>');
});
await new Promise(done => server.listen(serve ? 5177 : 0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + server.address().port;
if (serve) console.log('Fictional coordinator preview: ' + base + '/coordinator/forecasts?programmeId=5&learningCentreId=1&snapshot=1');
else {
  let browser, passed = 0;
  const shots = '.wrangler/coordinator-review/';
  await mkdir(shots, { recursive: true });
  async function mock(page, options = {}) {
    const state = createState({ ...options, rankAdvice });
    // CSV import is hidden in the product for now (S3-P004-020); these tests keep covering it unless a test passes csvImport: false.
    if (options.csvImport !== false) await page.addInitScript(() => { window.__SA_COORDINATOR_CSV_IMPORT__ = true; });
    await page.route(/\/api\//, async route => {
      const request = route.request(), url = new URL(request.url());
      if (state.delay && url.pathname.startsWith('/api/coordinator')) await new Promise(done => setTimeout(done, state.delay));
      const result = handle(state, { method: request.method(), url, headers: request.headers(), body: request.postData() ?? '' });
      if (!result) { await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found.' } }) }); return; }
      if (result.text !== undefined) { await route.fulfill({ status: result.status, headers: result.headers, body: result.text }); return; }
      await route.fulfill({ status: result.status, headers: result.headers, contentType: 'application/json', body: JSON.stringify(result.payload) });
    });
    return state;
  }
  async function check(name, body, width = 1440) {
    if (process.env.COORDINATOR_CHECK && !name.includes(process.env.COORDINATOR_CHECK)) return;
    const page = await browser.newPage({ viewport: { width, height: 960 } }); const errors = []; page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => { for (const fn of ['alert', 'confirm', 'prompt']) window[fn] = () => { throw new Error('window.' + fn + ' must not be used'); }; });
    page.on('dialog', async dialog => { errors.push('Unexpected window dialog: ' + dialog.type() + ' ' + dialog.message()); await dialog.dismiss(); });
    try { await body(page); await assertReadable(page, name); assert.deepEqual(errors, []); passed++; console.log('PASS ' + name); }
    catch (error) { console.error(name, errors, await page.locator('body').innerText().catch(() => '')); await page.screenshot({ path: shots + 'failure-' + passed + '.png', fullPage: true }).catch(() => {}); throw error; }
    finally { await page.close(); }
  }
  const scoped = '?programmeId=5&learningCentreId=1';
  const csvScoped = scoped + '&source=csv', bothScoped = scoped + '&source=both';
  const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const csv = (marker) => ({ name: 'cohort.csv', mimeType: 'text/csv', buffer: Buffer.from(marker + '\nexternal_reference,curriculum_version\n') });
  async function upload(page, marker, label = 'September cohort') {
    await page.getByLabel('Source label', { exact: true }).fill(label);
    await page.getByLabel('CSV file', { exact: true }).setInputFiles(csv(marker));
    await page.getByRole('button', { name: 'Upload and validate' }).click();
  }
  // S4-P004-027: each row has Approve (opens a portal group menu) and Not offered; Back to pending sits inside the group menu when approved.
  // S4-P004-013: the audit history is collapsed until opened.
  const openAudit = async page => { const toggle = page.getByRole('button', { name: 'Audit history', exact: true }); if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click(); };
  const decision = (page, code) => page.getByRole('region', { name: 'Subjects table', exact: true }).getByRole('group', { name: `Decision for ${code}`, exact: true });
  async function pickAction(page, code, label, group = 'Group 1') {
    const toggle = decision(page, code);
    if (label === 'Approved') {
      await toggle.locator('button.is-approved').click();
      await page.getByRole('menu', { name: `Choose group for ${code}`, exact: true }).getByRole('menuitemradio', { name: group, exact: true }).click();
      return;
    }
    if (label === 'Pending') {
      const removed = toggle.locator('button.is-removed[aria-pressed="true"]');
      if (await removed.count()) { await removed.click(); return; }
      await toggle.locator('button.is-approved').click();
      await page.getByRole('menu', { name: `Choose group for ${code}`, exact: true }).getByRole('menuitem', { name: 'Back to pending', exact: true }).click();
      return;
    }
    await toggle.getByRole('button', { name: label === 'Removed' ? 'Not offered' : label, exact: true }).click();
  }
  /** The chosen state of a row's decision ('Approved', 'Not offered') or 'Pending' when neither is chosen. */
  async function decisionOf(page, code) {
    const toggle = decision(page, code);
    if (await toggle.locator('button.is-approved[data-approved="true"], button.is-approved.is-not-set').count()) return 'Approved';
    if (await toggle.locator('button.is-removed[aria-pressed="true"]').count()) return 'Not offered';
    return 'Pending';
  }
  async function waitDecision(page, code, expected) {
    for (let i = 0; i < 50 && await decisionOf(page, code) !== expected; i++) await page.waitForTimeout(100);
    assert.equal(await decisionOf(page, code), expected, code);
  }
  /** Badge and count chips above the table (S4-P004-009). */
  const stateBar = page => page.locator('.coordinator-state');
  const groupTotals = page => page.locator('[data-group-tile] .coordinator-group-total')
    .evaluateAll(counters => counters.map(el => Number.parseInt(el.textContent, 10)));
  const reviewed = page => page.getByRole('progressbar', { name: 'Subjects reviewed' }).evaluate(el => el.value);
  const stateText = async page => (await stateBar(page).innerText()).replace(/\s+/g, ' ').trim();
  /** The decisions screen is ready when its subjects table and the decision set are loaded. */
  async function forecastReady(page) {
    await page.getByRole('region', { name: 'Subjects table', exact: true }).waitFor();
    await stateBar(page).waitFor();
  }
  const subjectCodes = page => page.locator('[aria-label="Subjects table"] tbody tr').evaluateAll(rows => rows.map(row => row.dataset.subject));
  async function uploadBoth(page, marker, label = 'Combined export') {
    await page.getByLabel('Source label', { exact: true }).fill(label);
    await page.getByLabel('CSV file', { exact: true }).setInputFiles(csv(marker));
    await page.getByRole('button', { name: 'Create combined snapshot' }).click();
  }
  const pickers = [
    { studentId: 31, studentName: 'Aisyah binti Ahmad', matricNo: 'A22EC0051', email: 'aisyah@graduate.utm.my' },
    { studentId: 32, studentName: 'Bakri bin Hassan', matricNo: null, email: 'student052@graduate.utm.my' },
    { studentId: 33, studentName: 'Chong Wei', matricNo: 'A22EC0053', email: 'chong@graduate.utm.my' },
  ];
  const forecastUrl = '/coordinator/forecasts' + scoped;
  const scopeBody = { programmeId: 5, learningCentreId: 1, targetSemesterId: 2 };
  try {
    browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined });

    await check('imports: scope pickers follow assignments, target semester is read-only, template downloads', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports?source=csv');
      await page.getByRole('heading', { name: 'Data Imports', exact: true }).first().waitFor();
      assert.equal(await page.getByRole('navigation', { name: 'Breadcrumb' }).count(), 0, 'no breadcrumb on staff pages');
      assert.equal(await page.getByText('COORDINATOR WORKSPACE', { exact: true }).count(), 0, 'no workspace eyebrow');
      const sidebar = page.locator('.admin-sidebar');
      assert.equal(await sidebar.getByText('WORKSPACE', { exact: true }).count(), 0, 'no WORKSPACE caption above the menu');
      assert.equal(await sidebar.getByText('Forecast planning').count(), 0, 'no Forecast planning group heading');
      assert.deepEqual((await sidebar.locator('nav .admin-nav-link').allInnerTexts()).map(text => text.trim()), ['Overview', 'Subjects Offered', 'Projects & Industrial Training', 'Subject Requests', 'Student Registrations', 'Offering History', 'Curriculum & Subjects'], 'the menu is plain links; Data Imports left the menu (S3-P004-032)');
      assert.equal(await page.getByText('Forecast data setup', { exact: true }).count(), 0, 'no repeated setup card title');
      // S4-P004-019: the role lives in the account button, as on the student bar.
      assert.equal(await page.locator('.admin-admin-badge').count(), 0, 'no role badge');
      assert.equal((await page.getByRole('button', { name: 'Coordinator account', exact: true }).innerText()).trim(), 'Coordinator');
      const programme = page.getByLabel('Programme', { exact: true }), centre = page.getByLabel('Learning centre', { exact: true });
      assert.equal(await centre.isDisabled(), true);
      assert.deepEqual(await programme.locator('option').allInnerTexts(), ['Select a programme', 'SECJ · Bachelor of Computer Science (Software Engineering)', 'SECRH · Bachelor of Computer Science (Computer Networks and Security)']);
      await programme.selectOption('5');
      assert.deepEqual(await centre.locator('option').allInnerTexts(), ['Select a learning centre', 'KL · UTMSPACE Kuala Lumpur', 'JB · UTMSPACE Johor Bahru']);
      await programme.selectOption('7');
      assert.deepEqual(await centre.locator('option').allInnerTexts(), ['Select a learning centre', 'KL · UTMSPACE Kuala Lumpur']);
      assert.equal(await page.getByRole('button', { name: 'Upload and validate' }).count(), 0);
      assert.equal(await page.getByRole('heading', { level: 2 }).filter({ hasText: 'Forecast scope' }).count(), 0, 'one setup card, no separate scope card');
      await centre.selectOption('1');
      await page.getByRole('region', { name: 'CSV import', exact: true }).waitFor();
      assert.ok(page.url().includes('source=csv'), 'the data source choice survives a scope change');
      const target = page.locator('output.coordinator-readonly-value');
      assert.equal(await target.innerText(), '2026/2027 · Semester 2');
      assert.equal(await page.getByLabel('Target semester').evaluate(element => element.tagName), 'OUTPUT');
      assert.ok(page.url().includes('programmeId=7') && page.url().includes('learningCentreId=1'));
      assert.equal(await page.getByRole('button', { name: /template/ }).count(), 1, 'only the coordinator template is offered');
      const coordinatorDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download template', exact: true }).click();
      assert.equal((await coordinatorDownload).suggestedFilename(), 'uc20-import-template-coordinator.csv');
      assert.ok(state.requests.some(request => request.path === '/api/coordinator/forecast-import-template' && request.search === '?format=coordinator'));
      await page.getByText('CSV up to 5 MB (maximum 20,000 rows).', { exact: true }).waitFor();
    });

    await check('imports: client validation, valid upload is accepted and listed', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports' + csvScoped);
      await page.getByRole('button', { name: 'Upload and validate' }).click();
      await page.getByText('Enter a short label for this data source.').waitFor();
      await page.getByText('Choose a CSV file to upload.').waitFor();
      assert.equal(await page.getByLabel('Source label', { exact: true }).evaluate(element => element === document.activeElement), true);
      assert.equal(await page.getByLabel('Source label', { exact: true }).getAttribute('aria-invalid'), 'true');
      await page.getByLabel('CSV file', { exact: true }).setInputFiles({ name: 'cohort.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
      await page.getByText('Choose a file with a .csv extension.').waitFor();
      assert.equal(state.bodies.length, 0);
      await page.getByRole('heading', { name: 'No snapshots yet' }).waitFor();
      await upload(page, 'VALIDFILE');
      await page.getByRole('status').filter({ hasText: 'Import accepted: 55 students from "September cohort".' }).waitFor();
      await page.getByRole('region', { name: 'Student data snapshots table' }).getByText('September cohort').waitFor();
      assert.equal(await page.getByText('No snapshots yet').count(), 0);
      assert.equal(await page.getByLabel('CSV file', { exact: true }).evaluate(element => element.files.length), 0);
      const post = state.bodies.find(item => item.path === '/api/coordinator/forecast-imports');
      assert.ok(post.headers['idempotency-key']); assert.ok(post.headers['content-type'].startsWith('multipart/form-data'));
      await page.screenshot({ path: shots + 'imports-desktop.png', fullPage: true });
    });

    await check('imports: one row for date, label and template; dropped file shows in the drop zone, Remove clears it', async page => {
      await mock(page); await page.goto(base + '/coordinator/imports' + csvScoped);
      await page.getByRole('region', { name: 'CSV import', exact: true }).waitFor();
      assert.equal(await page.getByText(/Latest snapshot|No snapshot for this scope/).count(), 0, 'no snapshot summary line in the setup card');
      assert.equal(await page.getByText(/Upload one CSV of your students/).count(), 0, 'no CSV description');
      assert.equal(await page.locator('output.coordinator-readonly-value').getAttribute('title'), 'Set by the system administrator');
      const top = selector => page.locator(selector).first().evaluate(element => Math.round(element.getBoundingClientRect().top));
      const dateTop = await top('.coordinator-upload-meta input[type="date"]'), labelTop = await top('.coordinator-upload-meta input[type="text"]'), templateTop = await top('.coordinator-template-cell button');
      assert.equal(dateTop, labelTop, 'source date and label share a row'); assert.ok(Math.abs(templateTop - dateTop) <= 2, 'Download template sits in the same row');
      const dataTransfer = await page.evaluateHandle(() => { const transfer = new DataTransfer(); transfer.items.add(new File(['x\n'], 'dropped.csv', { type: 'text/csv' })); return transfer; });
      await page.locator('.coordinator-dropzone').dispatchEvent('drop', { dataTransfer });
      await page.getByText('dropped.csv', { exact: true }).waitFor();
      await page.getByText(/Ready to validate/).waitFor();
      const wrong = await page.evaluateHandle(() => { const transfer = new DataTransfer(); transfer.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' })); return transfer; });
      await page.locator('.coordinator-dropzone').dispatchEvent('drop', { dataTransfer: wrong });
      await page.getByText('Choose a file with a .csv extension.').waitFor();
      assert.equal(await page.getByText('dropped.csv', { exact: true }).count(), 0, 'a rejected drop clears the earlier file');
      await page.getByLabel('CSV file', { exact: true }).setInputFiles(csv('VALIDFILE'));
      await page.getByText('cohort.csv', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Remove', exact: true }).click();
      assert.equal(await page.getByText('cohort.csv', { exact: true }).count(), 0);
      await page.waitForFunction(() => document.activeElement?.matches('input.coordinator-file-input'), null, { timeout: 2000 }); // focus returns to the file control
      await upload(page, 'VALIDFILE');
      await page.getByRole('status').filter({ hasText: 'Import accepted: 55 students from "September cohort".' }).waitFor();
      await page.setViewportSize({ width: 375, height: 900 });
      assert.equal(await noOverflow(page), true, 'no horizontal scroll at 375px');
      await page.getByLabel('CSV file', { exact: true }).setInputFiles(csv('VALIDFILE'));
      await page.screenshot({ path: shots + 'imports-file-mobile.png', fullPage: true });
    });

    await check('imports: CSV import and Both are hidden; only students in the system create a snapshot', async page => {
      await mock(page, { csvImport: false }); await page.goto(base + '/coordinator/imports' + scoped);
      await page.getByRole('region', { name: 'Students in the system', exact: true }).waitFor();
      assert.equal(await page.getByRole('radiogroup', { name: 'Data source' }).count(), 0, 'no data source choice');
      assert.equal(await page.getByText('CSV import', { exact: true }).count(), 0, 'no CSV import option');
      assert.equal(await page.getByRole('region', { name: 'CSV import', exact: true }).count(), 0, 'no CSV form');
      assert.equal(await page.getByRole('group', { name: 'Source' }).count(), 0, 'no source filter on the snapshot list');
      await page.getByText('Create a snapshot of the students in the system above.', { exact: true }).waitFor();
      await page.goto(base + '/coordinator/imports' + scoped + '&source=csv');
      await page.getByRole('region', { name: 'Students in the system', exact: true }).waitFor();
      assert.equal(await page.getByRole('region', { name: 'CSV import', exact: true }).count(), 0, 'an old ?source=csv link falls back to the system snapshot');
      await assertReadable(page, 'imports system only');
      await page.screenshot({ path: shots + 'imports-system-only-desktop.png' });
    });

    await check('imports: Delete snapshot confirms, removes the row and keeps the other snapshots (S3-P004-022)', async page => {
      const state = await mock(page, { seed: 'run', csvImport: false }); await page.goto(base + '/coordinator/imports' + scoped);
      const table = page.getByRole('region', { name: 'Student data snapshots table' }); await table.waitFor();
      const before = await table.locator('tbody tr').count();
      assert.ok(before >= 1, 'the seed has a snapshot');
      const target = state.imports[0], name = new RegExp(`^Delete snapshot ${target.sourceLabel}, `);
      // Review: snapshots with the same name are told apart by when they were accepted.
      await table.locator('tbody th[scope="row"]').first().getByText(/\d{4}/).waitFor();
      assert.equal(await table.getByText(/Import #/).count(), 0, 'no internal import number (S4-P004-010)');
      const button = table.getByRole('button', { name });
      assert.equal(await button.innerText(), '', 'Delete is an icon button');
      assert.equal(await button.getAttribute('title'), 'Delete snapshot');
      await button.click();
      const dialog = page.getByRole('dialog', { name: 'Delete snapshot' }); await dialog.waitFor();
      await dialog.getByText('Subject decisions you already made stay as they are.', { exact: false }).waitFor();
      assert.equal(await dialog.locator('textarea').count(), 0, 'no reason is asked');
      await dialog.getByRole('button', { name: 'Cancel' }).click(); await dialog.waitFor({ state: 'detached' });
      assert.equal(await button.evaluate(element => element === document.activeElement), true, 'Cancel returns focus to the Delete button');
      assert.equal(state.requests.filter(r => r.method === 'DELETE').length, 0, 'Cancel deletes nothing');
      await button.click(); await dialog.waitFor();
      await page.screenshot({ path: shots + 'imports-delete-dialog-desktop.png' });
      await dialog.getByRole('button', { name: 'Delete snapshot' }).click(); await dialog.waitFor({ state: 'detached' });
      await page.getByText(`Snapshot "${target.sourceLabel}" deleted.`).waitFor();
      const deletes = state.requests.filter(r => r.method === 'DELETE');
      assert.deepEqual(deletes.map(r => r.path), ['/api/coordinator/forecast-imports/' + target.importBatchId]);
      if (before > 1) await table.getByRole('button', { name, exact: true }).waitFor({ state: 'detached' });
      else await page.getByRole('heading', { name: 'No snapshots yet' }).waitFor();
      assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0, 'the deleted snapshot is gone from the list');
    });

    await check('imports: students in the system is the default, snapshot shows coverage, lists the source and feeds the forecast', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports' + scoped);
      const system = page.getByRole('region', { name: 'Students in the system', exact: true }); await system.waitFor();
      assert.equal(await page.getByRole('region', { name: 'CSV import', exact: true }).count(), 0, 'only the system card is shown by default');
      assert.equal(await page.getByLabel('Snapshot scope').count(), 0, 'the scope is not repeated inside the snapshot section');
      assert.equal(await page.getByLabel('Programme', { exact: true }).inputValue(), '5');
      assert.equal(await page.getByLabel('Learning centre', { exact: true }).inputValue(), '1');
      await page.getByRole('heading', { name: 'No snapshots yet' }).waitFor();
      await page.getByRole('button', { name: 'Create snapshot' }).click();
      await page.getByRole('heading', { name: 'Snapshot created' }).waitFor();
      const coverage = page.getByLabel('Snapshot coverage');
      assert.match(await coverage.innerText(), /Students found\s*52/); assert.match(await coverage.innerText(), /No records \(unknown history\)\s*3/); assert.match(await coverage.innerText(), /Withdrawn, counted as failed\s*4/);
      await page.getByText('Not included: 118 in other programmes, 0 at other learning centres, 6 without active student access.').waitFor();
      await page.getByText('Students are counted under the learning centre saved in their profile').waitFor();
      const post = state.bodies.find(item => item.path === '/api/coordinator/forecast-imports/system-snapshots');
      assert.deepEqual(post.body, scopeBody); assert.ok(post.headers['idempotency-key']);
      const table = page.getByRole('region', { name: 'Student data snapshots table' });
      await table.getByText('System students', { exact: true }).first().waitFor();
      assert.equal(await table.getByText('System students', { exact: true }).count(), 2); // label and source badge
      await page.screenshot({ path: shots + 'imports-system-desktop.png', fullPage: true });
      const toolbar = page.getByRole('search', { name: 'Filter and sort snapshots' });
      await toolbar.getByRole('button', { name: 'CSV', exact: true }).click();
      await page.getByRole('heading', { name: 'No snapshots match' }).waitFor();
      assert.equal(await table.count(), 0, 'the source filter hides the system snapshot');
      await toolbar.getByRole('button', { name: 'Clear filters' }).click();
      await table.getByText('System students', { exact: true }).first().waitFor();
      await toolbar.getByLabel('Search snapshots').fill('no such snapshot');
      await page.getByRole('heading', { name: 'No snapshots match' }).waitFor();
      await toolbar.getByLabel('Search snapshots').fill('system');
      await table.getByText('System students', { exact: true }).first().waitFor();
      const actions = page.getByRole('button', { name: /^Generate forecast from / }).first();
      assert.equal(await actions.innerText(), '', 'row actions are icon buttons');
      assert.ok((await actions.boundingBox()).height >= 44, 'icon buttons keep the 44px target');
      await page.getByRole('link', { name: /^View roster for / }).first().click();
      await page.getByRole('heading', { name: 'System students', level: 2 }).waitFor();
      await page.getByText('Based on student-entered records.').waitFor();
      await page.getByRole('heading', { name: 'Student roster' }).waitFor();
      await page.getByRole('link', { name: '← Back to snapshots' }).click();
      await page.getByRole('button', { name: 'Create snapshot' }).click();
      await page.getByText('have not changed since this snapshot').waitFor(); // replay (200)
      assert.equal(state.imports.length, 1);
      await page.getByRole('button', { name: 'Generate forecast' }).first().click();
      await page.getByRole('dialog', { name: 'Generate forecast' }).getByRole('button', { name: 'Generate forecast' }).click();
      await forecastReady(page);
      assert.ok(page.url().includes('snapshot=1'));
      await page.getByText(/^Updated /).waitFor();
      await page.screenshot({ path: shots + 'forecast-system-desktop.png', fullPage: true });
    });

    await check('imports: an empty system snapshot explains itself and CSV upload still works as the fallback', async page => {
      const state = await mock(page, { systemEmpty: true }); await page.goto(base + '/coordinator/imports' + scoped);
      await page.getByRole('button', { name: 'Create snapshot' }).click();
      await page.getByRole('alert').filter({ hasText: 'No students in the system match this programme and learning centre' }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Snapshot created' }).count(), 0);
      await page.getByRole('radio', { name: /CSV import/ }).check();
      await page.getByRole('region', { name: 'CSV import', exact: true }).waitFor();
      await upload(page, 'VALIDFILE');
      await page.getByRole('status').filter({ hasText: 'Import accepted: 55 students from "September cohort".' }).waitFor();
      const table = page.getByRole('region', { name: 'Student data snapshots table' });
      await table.getByText('CSV upload', { exact: true }).waitFor();
      assert.equal(state.imports.length, 1);
    });

    await check('imports: correction report grouped by severity, subset accepted only after acknowledgement, with If-Match', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports' + csvScoped);
      await page.getByLabel('Source label', { exact: true }).waitFor();
      await upload(page, 'BADROWS', 'Needs fixes');
      const report = page.getByRole('heading', { name: 'Validation report' }); await report.waitFor();
      assert.equal(await report.evaluate(element => element === document.activeElement), true);
      const summary = page.getByRole('list', { name: 'Validation summary' }).or(page.locator('dl[aria-label="Validation summary"]'));
      assert.ok((await summary.innerText()).includes('Rejected rows'));
      const errors = page.getByRole('region', { name: 'Errors table' }), warnings = page.getByRole('region', { name: 'Warnings table' });
      assert.equal(await errors.locator('tbody tr').count(), 2); assert.equal(await warnings.locator('tbody tr').count(), 1);
      assert.deepEqual(await errors.locator('thead th').allInnerTexts(), ['Row', 'Field', 'Message', 'Fix']);
      // S4-P004-010: plain field names and no internal codes.
      const errorText = await errors.innerText();
      assert.ok(errorText.includes('Subject code') && !errorText.includes('subject_code'), 'plain field name');
      assert.ok(!/\b[A-Z]+_[A-Z_]+\b/.test(errorText + await warnings.innerText()), 'no internal codes');
      assert.ok((await errors.locator('tbody tr').first().innerText()).includes('Subject code SECJ9999 is not in the curriculum.'));
      assert.ok((await errors.locator('tbody tr').first().innerText()).includes('Use a subject code from the curriculum, or remove the row.'));
      await page.screenshot({ path: shots + 'imports-report-desktop.png', fullPage: true });
      const opener = page.getByRole('button', { name: 'Accept valid subset' }); await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Accept the valid subset' }); await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Accept valid subset' }).click();
      await dialog.getByRole('alert').filter({ hasText: 'Tick the acknowledgement' }).waitFor();
      assert.equal(state.bodies.filter(item => item.path.endsWith('subset-acceptances')).length, 0);
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
      assert.equal(await opener.evaluate(element => element === document.activeElement), true);
      await opener.click();
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: 'Accept valid subset' }).click(); await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('status').filter({ hasText: 'Valid subset accepted' }).waitFor();
      await page.getByRole('region', { name: 'Student data snapshots table' }).getByText('Needs fixes').waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Validation report' }).count(), 0);
      const post = state.bodies.find(item => item.path.endsWith('subset-acceptances'));
      assert.equal(post.headers['if-match'], '"sha256:rev1"');
      assert.deepEqual(post.body, { programmeId: 5, learningCentreId: 1, targetSemesterId: 2, validationRevision: 'sha256:rev1', acknowledgeRejectedRows: true });
    });

    await check('imports: a coordinator export report shows the detected format and skip counts', async page => {
      await mock(page); await page.goto(base + '/coordinator/imports' + csvScoped); await page.getByLabel('Source label', { exact: true }).waitFor();
      await upload(page, 'COORDEXPORT', 'Coordinator export');
      await page.getByRole('heading', { name: 'Validation report' }).waitFor();
      const section = page.getByRole('region', { name: 'Coordinator export' }); await section.waitFor();
      const text = await section.innerText();
      for (const expected of ['Detected format: coordinator export', 'Rows read', '11204', 'Skipped: other programme', '8120', 'Skipped: other learning centre', '2450', 'Skipped: inactive students (status N)', 'Skipped: rows of inactive students', 'Skipped: in progress, not used yet', 'Older attempts dropped', 'Skipped: subject not in curriculum', 'ULRS1022 (120)', 'ULRF2XX2 (67)']) assert.ok(text.includes(expected), 'missing ' + expected);
      assert.ok(!text.includes('@'), 'no e-mail address is shown');
      const warnings = page.getByRole('region', { name: 'Warnings table' });
      await warnings.getByText(/187 row\(s\) were skipped/).waitFor();
      assert.ok(!(await warnings.innerText()).includes('COORDINATOR_SUBJECTS_SKIPPED'), 'no internal code (S4-P004-010)');
      await page.screenshot({ path: shots + 'imports-coordinator-report-desktop.png', fullPage: true });
    });

    await check('imports: a rejected file shows the report with no subset option', async page => {
      await mock(page); await page.goto(base + '/coordinator/imports' + csvScoped); await page.getByLabel('Source label', { exact: true }).waitFor();
      await upload(page, 'REJECTME', 'Wrong header');
      await page.getByRole('heading', { name: 'Validation report' }).waitFor();
      await page.getByText('File rejected', { exact: true }).waitFor();
      await page.getByText('The header row does not match the template.').waitFor();
      assert.equal(await page.getByRole('button', { name: 'Accept valid subset' }).count(), 0);
      await page.getByRole('button', { name: 'Dismiss report' }).click();
      await page.getByRole('heading', { name: 'Validation report' }).waitFor({ state: 'detached' });
      await page.getByRole('heading', { name: 'No snapshots yet' }).waitFor();
    });

    await check('imports: roster shows names as text and loads more students', async page => {
      await mock(page, { seed: 'import' }); await page.goto(base + '/coordinator/imports' + scoped);
      await page.getByRole('link', { name: /^View roster for September cohort, / }).click();
      await page.getByRole('heading', { name: 'September cohort', exact: true }).waitFor();
      const roster = page.getByRole('region', { name: 'Student roster table' });
      await roster.getByText('Aisyah <b>binti</b> Ahmad', { exact: true }).waitFor();
      assert.equal(await roster.locator('b').count(), 0);
      assert.equal(await roster.locator('tbody tr').count(), 50);
      assert.ok((await roster.locator('tbody tr').nth(2).innerText()).includes('Not provided'));
      await page.getByRole('button', { name: 'Load more students' }).click();
      await page.waitForFunction(() => document.querySelectorAll('[aria-label="Student roster table"] tbody tr').length === 55);
      assert.equal(await page.getByRole('button', { name: 'Load more students' }).count(), 0);
      await page.screenshot({ path: shots + 'import-roster-desktop.png', fullPage: true });
      await page.getByRole('link', { name: '← Back to snapshots' }).click();
      await page.getByRole('heading', { name: 'Student data snapshots' }).waitFor();
    });

    await check('generate forecast from an accepted import opens the decisions screen on that snapshot; a repeat opens the same one', async page => {
      const state = await mock(page, { seed: 'import' }); await page.goto(base + '/coordinator/imports' + scoped);
      const opener = page.getByRole('button', { name: /^Generate forecast from September cohort, / }); await opener.click();
      const dialog = page.getByRole('dialog', { name: 'Generate forecast' }); await dialog.waitFor();
      assert.ok((await dialog.innerText()).includes('not student registration'));
      await dialog.getByRole('button', { name: 'Cancel' }).click(); await dialog.waitFor({ state: 'hidden' });
      assert.equal(state.bodies.length, 0);
      await opener.click(); await dialog.getByRole('button', { name: 'Generate forecast' }).click();
      await forecastReady(page);
      assert.ok(page.url().includes('snapshot=1'));
      const post = state.bodies.find(item => item.path === '/api/coordinator/forecast-runs');
      assert.deepEqual(post.body, { programmeId: 5, learningCentreId: 1, targetSemesterId: 2, importBatchId: 1, demandAssumption: 'SUPPORTED_ELIGIBLE_POOL' });
      assert.ok(post.headers['idempotency-key']);
      await page.goBack(); await page.getByRole('button', { name: /^Generate forecast from September cohort, / }).click();
      await page.getByRole('dialog', { name: 'Generate forecast' }).getByRole('button', { name: 'Generate forecast' }).click();
      await forecastReady(page);
      assert.equal(state.runs.size, 1, 'a repeat reuses the same forecast');
    });

    await check('Subjects Offered: one blue header from the first selection through advice', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' });
      await page.goto(base + '/coordinator/forecasts');
      const header = page.locator('.coordinator-offered-header');
      const programme = header.getByLabel('Programme', { exact: true });
      const centre = header.getByLabel('Learning centre', { exact: true });
      const advise = header.getByRole('button', { name: 'Advise me', exact: true });
      await programme.waitFor();
      const background = () => header.evaluate(el => getComputedStyle(el).backgroundImage);
      const initial = await background();
      assert.match(initial, /gradient/);
      assert.ok(await centre.isDisabled());
      assert.ok(await advise.isDisabled());
      await header.screenshot({ path: shots + 'offering-header-initial.png' });
      await header.getByRole('button', { name: 'Rules', exact: true }).click();
      await page.getByRole('dialog', { name: 'Advice Rules' }).waitFor();
      await page.keyboard.press('Escape');
      await programme.selectOption('5');
      await centre.locator('option[value="1"]').waitFor({ state: 'attached' });
      assert.ok(await advise.isDisabled());
      assert.equal(await background(), initial);
      assert.ok(!state.requests.some(r => r.path.includes('forecast-live') || r.path.includes('offering-decisions')));
      await page.setViewportSize({ width: 375, height: 830 });
      assert.ok(await noOverflow(page));
      await header.screenshot({ path: shots + 'offering-header-partial-mobile.png' });
      await centre.selectOption('1');
      await forecastReady(page);
      assert.equal(await background(), initial);
      assert.ok(await advise.isEnabled());
      assert.equal(state.adviceHits ?? 0, 0);
      assert.ok(await noOverflow(page));
      await header.screenshot({ path: shots + 'offering-header-ready-mobile.png' });
      await page.setViewportSize({ width: 1440, height: 900 });
      await header.screenshot({ path: shots + 'offering-header-ready.png' });
      await advise.click();
      await header.locator('.coordinator-advice-result').waitFor();
      await programme.selectOption('');
      await page.locator('section[aria-label="Forecast scope"]').waitFor();
      assert.ok(await advise.isDisabled());
      assert.equal(await header.locator('.coordinator-advice-result').count(), 0);
      assert.equal(state.adviceHits, 1);
    });

    await check('Subjects Offered: ranking rules, keyboard focus and rule engine credit', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const info = page.getByRole('button', { name: 'How the advice works' });
      await info.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Advice Rules' });
      await dialog.waitFor();
      assert.deepEqual(await dialog.locator('li strong').allInnerTexts(), ['Offer', 'Offer as exception', 'Needs a check', 'Do not offer']);
      await dialog.getByText(/2 semesters of graduation/).waitFor();
      await dialog.getByText(/skips excluded and Short-only subjects. See Projects & Industrial Training/).waitFor();
      await dialog.getByText('Demand is too low and no exception applies.', { exact: true }).waitFor();
      await dialog.screenshot({ path: shots + 'advice-rules.png' });
      const jump = dialog.getByRole('button', { name: 'View grouping rules' });
      await jump.focus(); await page.keyboard.press('Enter');
      const grouping = dialog.locator('.ra-group-rules');
      assert.deepEqual(await grouping.locator('li b').allInnerTexts(), ['G1', 'G2', 'G3', 'G4']);
      assert.ok(await grouping.locator('summary').evaluate(el => el === document.activeElement));
      await grouping.getByText(/Balanced by subject mix only/).waitFor();
      await page.setViewportSize({ width: 375, height: 680 });
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await assertReadable(page, 'Smart groups rules, 375px');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.ok(await info.evaluate(el => el === document.activeElement));
      await page.setViewportSize({ width: 320, height: 680 });
      await info.click();
      await dialog.getByRole('button', { name: 'Rules', exact: true }).click();
      assert.deepEqual(await dialog.locator('.ra-primary summary b').allInnerTexts(), ['R1','R2','R3','R4','R5','R6','R7','R8']);
      assert.equal(await dialog.locator('.ra-warnings li').count(), 4);
      await grouping.locator('summary').click();
      await grouping.getByText(/Protect graduation plans/).waitFor();
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.equal(state.groupHits ?? 0, 0);
      await dialog.locator('summary').last().click();
      await dialog.getByText('W4', { exact: true }).waitFor();
      await dialog.getByText(/30% of potential students are marked Unverified/).waitFor();
      await dialog.getByText('Unverified students', { exact: true }).click();
      await dialog.getByText(/students marked Unverified could meet/).waitFor();
      await dialog.getByRole('button', { name: 'Settings' }).click();
      await dialog.getByText('50% of minimum').waitFor();
      await dialog.getByText(/available records do not yet confirm eligibility/).waitFor();
      assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
      await dialog.getByRole('button', { name: /Close/ }).click();
      assert.equal(state.adviceHits ?? 0, 0);
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 2000));
      const panel = page.locator('.coordinator-advice');
      const response = page.waitForResponse(r => r.url().includes('/forecast-live/advice'));
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await (await response).finished();
      await panel.getByText('Checking demand and class sizes…').waitFor();
      await page.clock.fastForward(1400);
      assert.ok(await panel.locator('.offerings-advice-wait').isVisible(), 'fast responses keep the robot visible');
      await page.clock.fastForward(150);
      await panel.getByText('Powered by Sharhan’s rule engine').waitFor();
      assert.equal(await panel.getByText(/^Powered by/).count(), 1);
      assert.equal(await panel.getByText(/OpenRouter|Cloudflare AI|Written by AI/).count(), 0);
      await page.clock.resume();
      await panel.screenshot({ path: shots + 'advice-credit.png', animations: 'disabled' });
    });
    await check('Smart groups distinguish manual review from registrations', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      state.decisions.set(102, { status: 'APPROVED', group: null });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      const row = panel.locator('[data-subject="SECJ1023"]');
      await row.getByText('Manual review · Locked').waitFor();
      await row.locator('[data-why]').click();
      await page.locator('.ra-trace').getByText('Locked · Manual review').waitFor();
      await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.equal(await panel.locator('.ra-draft').count(), 0);
      assert.equal(state.decisionAudit.length, 0);
    });
    await check('Smart groups discard delayed advice after Refresh', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.clock.install();
      await page.clock.pauseAt(new Date(Date.now() + 2000));
      const panel = page.locator('.coordinator-advice');
      const response = page.waitForResponse(r => r.url().includes('/forecast-live/advice'));
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await (await response).finished();
      assert.equal(await page.getByRole('button', { name: 'Smart groups', exact: true }).count(), 0);
      assert.equal(await panel.getByRole('button', { name: 'Approve', exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.clock.fastForward(2000);
      await panel.getByRole('button', { name: 'Advise me' }).waitFor();
      assert.equal(await panel.locator('.ra-draft').count(), 0);
      assert.equal(state.decisions.size, 0);
      await page.clock.resume();
    });
    await check('Smart groups inline advice, filters, shared review and confirmation', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open', exception: true });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      await button('Advise me').click();
      const pick = panel.getByLabel('Suggested group for SCSJ1013');
      await pick.waitFor();
      assert.equal(await button('Add to draft — SECD2523').innerText(), 'Add to draft');
      await panel.locator('[data-subject="SECD2523"] [data-why]').click();
      assert.equal(await page.locator('.ra-trace .ra-hit .ra-marker').count(), 1);
      await page.keyboard.press('Escape');
      await button('Add to draft — SECJ1013').waitFor();
      assert.equal(await button('Add to draft — SECJ1023').count(), 0);
      assert.equal(state.groupHits ?? 0, 0);
      await pick.selectOption('remove');
      await button('Add to draft — SCSJ1013').click();
      await pick.selectOption('3');
      await button('Unpin SCSJ1013').click();
      await pick.selectOption('2');
      await button('Add to draft — SECJ1013').click();
      await button('Exception 1').click();
      await button('Recalculate').click();
      await button('Approve').waitFor();
      await button('All 4').click();
      assert.equal(await pick.inputValue(), '2');
      assert.equal(await button('Add to draft — SECJ1023').count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Smart groups', exact: true }).count(), 0);
      await button('Approve').click();
      const modal = page.getByRole('dialog', { name: 'Smart groups' });
      await modal.getByText(/2 new approvals/).waitFor();
      assert.equal(await modal.getByLabel('Group for SCSJ1013').inputValue(), '2');
      const groupInfo = modal.getByRole('button', { name: 'Why Group 2 for SCSJ1013' });
      assert.equal(await groupInfo.innerText(), '');
      assert.equal(await groupInfo.locator('svg[aria-hidden="true"]').count(), 1);
      await groupInfo.focus(); await page.keyboard.press('Enter');
      assert.equal(await groupInfo.getAttribute('aria-expanded'), 'true');
      await modal.getByText('You pinned this group.').waitFor();
      await page.keyboard.press('Space');
      assert.equal(await groupInfo.getAttribute('aria-expanded'), 'false');
      assert.equal(await modal.getByText('You pinned this group.').isVisible(), false);
      await modal.getByText('Cancel').click();
      assert.equal(state.decisions.size, 0);
      assert.equal(await pick.inputValue(), '1');
      await button('Approve').click();
      await modal.getByText(/Estimates use eligibility only/).waitFor();
      await modal.getByText('Approve & apply').click();
      await modal.waitFor({ state: 'detached' });
      assert.equal(state.decisions.size, 1);
      assert.equal(state.adviceHits, 1);
      assert.equal(state.groupHits, 2);
    });
    await check('Offer group tabs follow the draft and cancel keeps current group placements', async page => {
      const state = await mock(page, { smartExample: true, phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      const tabs = panel.getByRole('group', { name: 'Suggested groups' });
      const tab = number => tabs.locator('[data-offering-group="' + number + '"]');
      const subjects = () => panel.locator('.ra-list li').evaluateAll(items => items.map(el => el.dataset.subject));
      const counts = () => tabs.locator('button span').allTextContents();
      const pick = panel.getByLabel('Suggested group for SECJ1013');
      await button('Advise me').click();
      await button('Offer 3').waitFor();
      assert.equal(await tabs.count(), 0);
      await button('Offer 3').click();
      assert.deepEqual(await counts(), ['1', '1', '1']);
      assert.deepEqual(await panel.locator('.ra-offers h3').allInnerTexts(), ['Group 1', 'Group 2', 'Group 3']);
      assert.deepEqual(await subjects(), ['SECJ1013', 'SCSJ1013', 'SECJ2203']);
      assert.deepEqual(await panel.locator('.ra-offer-head span').allTextContents(), ['Subject', 'Eligible', 'Group']);
      assert.equal(await panel.locator('.ra-classes').count(), 0);
      assert.equal(await button('Review groups').count(), 0);
      await assertReadable(page, 'Offer groups desktop');
      await panel.screenshot({ path: shots + 'offer-groups.png', animations: 'disabled', style: '.admin-topbar { visibility: hidden }' });
      await tab(1).focus(); await page.keyboard.press('Enter');
      assert.deepEqual(await subjects(), ['SECJ1013']);
      assert.equal(await panel.locator('.ra-offers h3').count(), 0);
      await pick.focus(); await pick.selectOption('3');
      await panel.getByText('No subjects in Group 1.').waitFor();
      assert.ok(await tab(1).evaluate(el => document.activeElement === el));
      assert.deepEqual(await counts(), ['0', '1', '2']);
      await tab(3).click();
      assert.deepEqual(await subjects(), ['SECJ1013', 'SECJ2203']);
      await button('Unpin SECJ1013').click();
      assert.deepEqual(await counts(), ['1', '1', '1']);
      await tab(1).click();
      await button('Why Offer for SECJ1013').click();
      await page.getByRole('dialog').getByText(/2 classes of 23/).waitFor();
      await page.getByRole('dialog').getByLabel('Suggested group for SECJ1013').selectOption('3');
      await page.keyboard.press('Escape');
      assert.ok(await tab(1).evaluate(el => document.activeElement === el), 'return from a moved row to its group filter');
      await button('All groups').click();
      await button('Why Offer for SECJ1013').click();
      await page.getByRole('dialog').getByLabel('Suggested group for SECJ1013').selectOption('2');
      await page.keyboard.press('Escape');
      assert.ok(await button('Why Offer for SECJ1013').evaluate(el => document.activeElement === el), 'follow the info button across sections');
      await button('Unpin SECJ1013').click();
      await pick.selectOption('remove');
      assert.deepEqual(await counts(), ['0', '1', '1', '1']);
      await tab(0).click();
      assert.deepEqual(await subjects(), ['SECJ1013']);
      await button('Add to draft — SECJ1013').click();
      assert.equal(await button('All groups').getAttribute('aria-pressed'), 'true');
      assert.equal(await tab(0).count(), 0);
      await pick.selectOption('2');
      await tab(2).click();
      assert.equal(state.groupHits ?? 0, 0);
      await button('Recalculate').click();
      await button('Approve').waitFor();
      assert.equal(await tab(2).getAttribute('aria-pressed'), 'true');
      assert.equal(await pick.inputValue(), '2');
      await button('Why Offer for SECJ1013').click();
      await page.locator('.ra-trace').getByText(/You pinned/).waitFor();
      await page.keyboard.press('Escape');
      const beforeCancel = await counts();
      await button('Approve').click();
      const modal = page.getByRole('dialog', { name: 'Approve 2 subjects?' });
      await modal.getByText('Group 2', { exact: true }).waitFor();
      await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
      assert.ok(await button('Approve').evaluate(el => el === document.activeElement));
      assert.equal(await pick.inputValue(), '2');
      await button('All groups').click();
      assert.deepEqual(await counts(), beforeCancel);
      await button('Cancel').click();
      assert.equal(await tabs.count(), 0);
      assert.equal((await subjects()).length, 3);
      assert.equal(state.adviceHits, 1);
      assert.equal(state.groupHits, 1);
      assert.equal(state.decisionAudit.length, 13);
    });
    await check('Offer group tabs approve only Group 2, then keep the remaining groups available', async page => {
      const state = await mock(page, { smartExample: true, phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      const tabs = panel.getByRole('group', { name: 'Suggested groups' });
      const modal = page.getByRole('dialog', { name: 'Approve 1 subject?' });
      await button('Advise me').click();
      await button('Offer 3').click();
      await button('Group 2, 1 subject').click();
      await button('Approve').click();
      await modal.getByText('Group 2', { exact: true }).waitFor();
      await modal.getByText('SCSJ1013', { exact: true }).waitFor();
      assert.doesNotMatch(await modal.innerText(), /SECJ1013|SECJ2203/);
      assert.equal(state.groupHits ?? 0, 0);
      await modal.screenshot({ path: shots + 'approve-group.png' });
      await modal.getByRole('button', { name: 'Confirm' }).click();
      await button('Offer 2').waitFor();
      await panel.getByText('No subjects in Group 2.').waitFor();
      assert.ok(await button('Approve').isDisabled());
      assert.deepEqual(await tabs.locator('button span').allTextContents(), ['1', '0', '1']);
      const writes = state.bodies.filter(r => r.path.endsWith('/group-apply'));
      assert.equal(writes.length, 1);
      assert.deepEqual(writes[0].body.subjectIds, [103]);
      assert.deepEqual(writes[0].body.pins, [{ subjectId: 103, group: 2 }]);
      assert.deepEqual(writes[0].body.changes, [{ subjectId: 103, group: 2, expectedStatus: 'PENDING' }]);
      assert.equal(state.decisions.get(103).group, 2);
      assert.ok(!state.decisions.has(101) && !state.decisions.has(107));
      await button('All groups').click();
      assert.equal(await panel.getByLabel('Suggested group for SECJ1013').inputValue(), '1');
      assert.equal(await panel.getByLabel('Suggested group for SECJ2203').inputValue(), '3');
      await button('Approve').click();
      const remaining = page.getByRole('dialog', { name: 'Approve 2 subjects?' });
      await remaining.getByText('All groups', { exact: true }).waitFor();
      await remaining.getByRole('button', { name: 'Confirm' }).click();
      await button('Offer 0').waitFor();
      assert.equal(state.decisions.get(101).group, 1);
      assert.equal(state.decisions.get(107).group, 3);
      assert.equal(state.decisionAudit.length, 16);
      assert.equal(state.adviceHits, 1);
    });
    await check('Offer group tabs exclude other decisions and unassigned offers from All groups', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      await button('Advise me').click();
      await button('Add to draft — SECD2523').click();
      await panel.getByLabel('Suggested group for SECJ1013').selectOption('remove');
      await button('Recalculate').click();
      await button('Approve').waitFor();
      await button('Offer 2').click();
      await button('Unassigned, 1 subject').click();
      assert.ok(await button('Approve').isDisabled());
      await button('All groups').click();
      await button('Approve').click();
      const modal = page.getByRole('dialog', { name: 'Approve 1 subject?' });
      await modal.getByText('SCSJ1013', { exact: true }).waitFor();
      await assertReadable(page, 'Offer approval on mobile');
      assert.ok(await noOverflow(page));
      await modal.getByRole('button', { name: 'Confirm' }).click();
      await button('Offer 1').waitFor();
      assert.deepEqual([...state.decisions.keys()], [103]);
      await button('Add to draft — SECJ1013').waitFor();
      await button('Needs a check 1').click();
      assert.equal(await panel.getByLabel('Suggested group for SECD2523').inputValue(), '2');
    }, 375);
    await check('Offer group tabs reject a changed placement before submitting an approval', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      await button('Advise me').click();
      await button('Offer 2').click();
      await button('Group 2, 1 subject').click();
      await button('Approve').click();
      state.decisions.set(103, { status: 'APPROVED', group: 3 });
      await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
      await page.getByText('Offerings changed. Run Advise me again.').waitFor();
      assert.equal(state.bodies.filter(r => r.path.endsWith('/group-apply')).length, 0);
      assert.equal(state.decisions.get(103).group, 3);
      assert.equal(state.decisionAudit.length, 0);
      assert.equal(await panel.locator('.ra-draft').count(), 0);
    });
    for (const earlierAction of ['approve Group 2', 'recalculate']) {
      await check('Offer group tabs reject a new exception after ' + earlierAction, async page => {
        const state = await mock(page, { seed: 'run', phase: 'open' });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(base + forecastUrl); await forecastReady(page);
        const panel = page.locator('.coordinator-advice');
        const button = name => panel.getByRole('button', { name, exact: true });
        const confirm = page.getByRole('dialog').getByRole('button', { name: 'Confirm' });
        await button('Advise me').click();
        await button('Offer 2').click();
        // The original advice still says Offer, but SECJ1013 now needs an exception.
        state.exception = true;
        if (earlierAction === 'approve Group 2') {
          await button('Group 2, 1 subject').click();
          await button('Approve').click();
          await confirm.click();
          await page.getByRole('dialog').waitFor({ state: 'detached' });
          assert.equal(state.decisions.get(103).group, 2);
          await button('Group 1, 1 subject').click();
        } else {
          await panel.getByLabel('Suggested group for SECJ1013').selectOption('3');
          await button('Recalculate').click();
        }
        await button('Approve').click();
        await confirm.click();
        await page.getByText('Offerings changed. Run Advise me again.').waitFor();
        assert.ok(!state.decisions.has(101));
        assert.equal(state.bodies.filter(r => r.path.endsWith('/group-apply')).length, earlierAction === 'recalculate' ? 0 : 1);
      });
    }
    await check('Offer group tabs include all pages on phones and leave other decisions alone', async page => {
      const state = await mock(page, { smartExample: true, phase: 'open' });
      // Bring ten fictional scheduled subjects back into the pending forecast.
      for (let id = 302; id < 312; id++) state.decisions.delete(id);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const button = name => panel.getByRole('button', { name, exact: true });
      await button('Advise me').click();
      await button('Offer 13').click();
      const tabs = panel.getByRole('group', { name: 'Suggested groups' });
      assert.deepEqual(await tabs.locator('button span').allTextContents(), ['5', '4', '4']);
      assert.equal(await panel.locator('.ra-list li').count(), 13);
      assert.equal(await panel.locator('.ra-more').count(), 0);
      await tabs.locator('[data-offering-group="2"]').click();
      assert.equal(await panel.locator('.ra-list li').count(), 4);
      assert.equal(await panel.locator('.ra-classes').count(), 0);
      assert.ok(await noOverflow(page));
      await assertReadable(page, 'Offer groups mobile');
      await panel.screenshot({ path: shots + 'offer-groups-mobile.png', animations: 'disabled', style: '.admin-topbar { visibility: hidden }' });
      await button('Exception 0').click();
      assert.equal(await tabs.count(), 0);
      await panel.getByText('No subjects here.').waitFor();
      await button('Offer 13').click();
      assert.equal(await button('All groups').getAttribute('aria-pressed'), 'true');
      await page.setViewportSize({ width: 320, height: 800 });
      await panel.getByLabel('Suggested group for SECJ1013').selectOption('remove');
      await tabs.getByRole('button', { name: 'Unassigned, 1 subject' }).click();
      assert.ok(await noOverflow(page));
      assert.ok(await tabs.locator('button').evaluateAll(buttons => buttons.every(el => el.scrollWidth <= el.clientWidth + 1)));
      assert.equal(state.adviceHits, 1);
      assert.equal(state.groupHits ?? 0, 0);
    }, 375);
    await check('Smart groups cancel keeps newer saved decisions after recalculation', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      const pending = panel.locator('[data-subject="SECD2523"]');
      await pending.getByRole('button', { name: 'Add to draft — SECD2523' }).waitFor();
      await panel.getByLabel('Suggested group for SCSJ1013').selectOption('3');
      state.decisions.set(104, { status: 'APPROVED', group: 1 });
      await panel.getByRole('button', { name: 'Recalculate' }).click();
      await pending.waitFor({ state: 'detached' });
      await panel.getByRole('button', { name: 'Approve', exact: true }).click();
      const modal = page.getByRole('dialog', { name: 'Smart groups' });
      await modal.getByRole('button', { name: 'Cancel', exact: true }).click();
      await modal.waitFor({ state: 'detached' });
      assert.equal(await pending.count(), 0);
      assert.equal(await panel.locator('.ra-draft').count(), 0);
      assert.equal(await panel.locator('.ra-list li').count(), 3);
      assert.equal(state.decisionAudit.length, 0);
    });
    await check('Smart groups across pages, cancel, pin, stale retry and one batch save', async page => {
      const state = await mock(page, { smartExample: true, phase: 'open', smartStale: true });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const modal = page.getByRole('dialog', { name: 'Smart groups' });
      const action = name => modal.getByRole('button', { name, exact: true });
      assert.equal(await reviewed(page), 11);
      await page.getByLabel('Search subjects', { exact: true }).fill('TEST310');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      for (const cancel of [true, false]) {
        await panel.getByRole('button', { name: 'Approve', exact: true }).click();
        await action('Back').click();
        await modal.getByRole('checkbox', { name: /SECJ1013/ }).uncheck();
        await action('Select recommended').click();
        await action('Preview groups').click();
        await modal.getByText('3 new approvals · 14 of 34 reviewed · 20 pending').waitFor();
        assert.equal(await reviewed(page), 11);
        assert.equal(state.decisionAudit.length, 13);
        if (cancel) {
          await assertReadable(page, 'Smart groups review');
          await modal.screenshot({ path: shots + 'smart-review.png' });
          await action('Cancel').click();
          assert.equal(await reviewed(page), 11);
          continue;
        }
        await modal.getByLabel('Group for SECJ1013', { exact: true }).selectOption('3');
        assert.equal(await action('Approve & apply').count(), 0);
        await action('Recalculate').click();
        await action('Approve & apply').click();
        await action('Refresh preview').click();
        await modal.getByRole('button', { name: 'Refresh preview', disabled: false }).waitFor();
        assert.equal(await action('Approve & apply').count(), 0);
        await action('Refresh preview').click();
        await action('Preview groups').click();
        await action('Approve & apply').click();
        await page.locator('progress[value="14"]').waitFor();
        assert.equal(state.decisionAudit.length, 16);
        assert.equal(state.decisions.get(101).group, 3);
      }
    });
    await check('Smart groups mobile missing group and keyboard cancel', async page => {
      const state = await mock(page, { seed: 'import', noClassSubject: true });
      state.decisions.set(101, { status: 'APPROVED', group: null });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'Advise me' }).click();
      const trigger = page.locator('.coordinator-advice').getByRole('button', { name: 'Approve', exact: true });
      await trigger.click();
      const modal = page.getByRole('dialog', { name: 'Smart groups' });
      await modal.getByRole('button', { name: 'Back', exact: true }).click();
      await modal.getByText('Needs a group').waitFor();
      await modal.getByRole('checkbox', { name: /SCSJ1013/ }).uncheck();
      assert.equal(await modal.getByText(/SECJ3032/).count(), 0);
      await modal.screenshot({ path: shots + 'smart-choose-mobile.png' });
      await modal.getByText('Preview groups').click();
      await modal.getByText('Apply groups').waitFor();
      assert.ok(await modal.evaluate(el => el.scrollWidth <= el.clientWidth));
      await assertReadable(page, 'Smart groups phone');
      await page.keyboard.press('Escape');
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
      await trigger.click();
      await modal.getByRole('button', { name: 'Back', exact: true }).click();
      await modal.getByRole('checkbox', { name: /SCSJ1013/ }).uncheck();
      await modal.getByText('Preview groups').click();
      await modal.getByText('Apply groups').click();
      await modal.waitFor({ state: 'hidden' });
      assert.equal(await reviewed(page), 1);
      assert.equal(state.decisions.get(101).group, 1);
    }, 375);
    await check('Subjects Offered: shared loading motion, scope totals and group colours', async page => {
      await page.clock.install();
      await mock(page, { seed: 'decided', phase: 'open' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('heading', { name: 'Subjects Offered', level: 1 }).waitFor();
      await page.getByRole('heading', { name: 'Demand forecast' }).waitFor();
      const progress = page.getByRole('progressbar', { name: 'Subjects reviewed' });
      assert.deepEqual(await progress.evaluate(el => [el.value, el.max]), [3, 5]);
      assert.equal(await progress.getAttribute('aria-valuetext'), '3 of 5 subjects reviewed, 2 approved, 1 not offered');
      const groups = page.locator('[data-group-tile]');
      assert.equal(new Set(await groups.evaluateAll(items => items.map(el => getComputedStyle(el).backgroundColor))).size, 4);
      assert.deepEqual(await groups.locator('.coordinator-group-tile-title').allInnerTexts(), ['Group 1', 'Group 2', 'Group 3', 'Not offered']);
      assert.deepEqual(await groupTotals(page), [1, 1, 0, 1]);
      assert.deepEqual(await groups.locator('.coordinator-group-tile-counts').allInnerTexts(), ['Core 1 · Elective 0', 'Core 0 · Elective 1', 'Core 1 · Elective 0']);
      assert.equal((await groupTotals(page)).reduce((a, b) => a + b), await reviewed(page));
      await page.locator('.coordinator-group-summary').screenshot({ path: shots + 'subject-counters.png' });
      await page.screenshot({ path: shots + 'subjects-offered.png', fullPage: true });
      await page.setViewportSize({ width: 375, height: 900 });
      await page.screenshot({ path: shots + 'subjects-offered-mobile.png', fullPage: true });
      await page.locator('.coordinator-group-summary').screenshot({ path: shots + 'subject-counters-mobile.png' });
      await page.setViewportSize({ width: 1440, height: 960 });
      let releaseAdvice;
      const waiting = new Promise(resolve => { releaseAdvice = resolve; });
      await page.route('**/forecast-live/advice*', async route => {
        await waiting;
        await route.fallback();
      }, { times: 1 });
      await page.getByRole('button', { name: 'Advise me' }).click();
      const panel = page.locator('.coordinator-advice');
      await panel.getByText('Checking demand and class sizes…').waitFor();
      const head = panel.locator('.offerings-robot-head');
      assert.equal(await head.evaluate(el => getComputedStyle(el).animationName), 'advice-nod');
      await panel.screenshot({ path: shots + 'subjects-offered-advice.png' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      assert.equal(await head.evaluate(el => getComputedStyle(el).animationName), 'none');
      await page.clock.fastForward(5100);
      await panel.getByText('Still working…').waitFor();
      releaseAdvice();
      await panel.getByRole('heading', { name: 'Needs a check' }).waitFor();
      assert.equal(await head.count(), 0);
      await page.getByRole('button', { name: 'Pending', exact: true }).click();
      assert.deepEqual(await progress.evaluate(el => [el.value, el.max]), [3, 5], 'filters do not change scope totals');
      await page.setViewportSize({ width: 375, height: 900 });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await page.screenshot({ path: shots + 'subjects-offered-results-mobile.png', fullPage: true });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    });
    await check('forecast: the page reads the live forecast with no snapshot step, and subjects are sorted by eligible students (S3-P004-032)', async page => {
      const state = await mock(page, { seed: 'empty' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(state.bodies.filter(item => item.path === '/api/coordinator/forecast-runs').length, 0, 'no forecast run is created');
      assert.equal(state.liveReads, 1, 'one live read');
      assert.equal(await page.getByLabel('Student data snapshot', { exact: true }).count(), 0, 'no snapshot field');
      assert.equal(await page.getByRole('link', { name: 'Go to Data Imports' }).count(), 0, 'no data import step');
      await page.getByText(/^Updated /).waitFor();
      assert.deepEqual(await subjectCodes(page), ['SCSJ1013', 'SECJ1013', 'SECD2523', 'SECJ1023']);
      const table = page.getByRole('region', { name: 'Subjects table', exact: true });
      assert.deepEqual(await table.locator('thead th').allInnerTexts(), ['Subject', 'Not taken yet', 'Eligible to take', 'Decision', 'Requests'], 'no Uncertain column in the main table');
      assert.deepEqual(await table.locator('tr[data-subject="SCSJ1013"] .coordinator-number').allInnerTexts(), ['78', '71'], 'not taken yet = in curriculum minus passed; eligible to take');
      assert.deepEqual(await page.locator('tr[data-subject="SECJ1013"] th > *').evaluateAll(items => items.map(item => item.textContent.trim())), ['Programming Technique I', 'SECJ1013CoreLab · 3 credits'], 'name first, then code, Core/Elective pill and class type');
      assert.ok(!(await page.locator('body').innerText()).includes('Potential demand'), 'the potential demand label is gone');
      assert.equal(await decisionOf(page, 'SECJ1013'), 'Pending', 'neither button pressed');
      // S4-P004-012 (owner): the decision buttons have a clear border even when not chosen.
      const option = decision(page, 'SECJ1013').locator('button.is-approved');
      const border = await option.evaluate(element => { const style = getComputedStyle(element); return { width: parseFloat(style.borderTopWidth), colour: style.borderTopColor }; });
      assert.ok(border.width >= 1.5 && !/rgba\(0, 0, 0, 0\)|transparent/.test(border.colour), JSON.stringify(border));
      // Scope fields and advice share one header above Demand forecast.
      const subjectsCard = page.locator('section.admin-card:has(#coordinator-subjects-heading)');
      await subjectsCard.getByLabel('Programme', { exact: true }).waitFor();
      await subjectsCard.locator('.coordinator-state').waitFor();
      assert.equal(await page.locator('section[aria-label="Forecast scope"]').count(), 0, 'no separate scope card');
      const header = subjectsCard.locator('.coordinator-offered-header');
      assert.equal(await header.locator('.coordinator-forecast-scope ~ .coordinator-advice').count(), 1);
      assert.equal(await header.locator('.admin-card').count(), 0);
      await page.screenshot({ path: shots + 'forecast-decisions-desktop.png', fullPage: true });
    });

    await check('View as Coordinator (S3-P004-033): banner, every call carries the view, and an admin decision shows (System Admin)', async page => {
      await page.addInitScript(() => sessionStorage.setItem('sa.viewAs', JSON.stringify({ role: 'COORDINATOR', programmeId: 5, learningCentreId: 1, label: 'SECJ, UTMSPACE Kuala Lumpur' })));
      const state = await mock(page, { seed: 'import' });
      const sent = [];
      page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) sent.push(request.headers()['x-view-as'] ?? null); });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const banner = page.locator('.view-as-banner');
      assert.equal((await banner.innerText()).replace(/\s+/g, ' ').trim(), 'Viewing as coordinator — SECJ, UTMSPACE Kuala Lumpur Exit view');
      await pickAction(page, 'SECJ1013', 'Approved');
      await page.getByText('SECJ1013 approved (Group 1).').waitFor();
      const post = state.bodies.filter(item => item.path === '/api/coordinator/offering-decisions').at(-1);
      assert.equal(post.headers['x-view-as'], 'COORDINATOR;programme=5;centre=1');
      assert.ok(sent.length > 0 && sent.every(value => value === 'COORDINATOR;programme=5;centre=1'), 'every API call carries the view: ' + JSON.stringify(sent));
      await openAudit(page);
      const first = page.getByRole('region', { name: 'Audit history table' }).locator('tbody tr').first();
      await first.getByText('Pending → Approved (Group 1)').waitFor();
      assert.match(await first.innerText(), /user_test · Admin/);
      assert.deepEqual(await page.getByRole('region', { name: 'Audit history table' }).locator('thead th').allInnerTexts(), ['When', 'Change', 'Subject', 'By'], 'no Snapshot column (S4-P004-010)');
    });
    await check('View as Coordinator banner fits at 375px', async page => {
      await page.addInitScript(() => sessionStorage.setItem('sa.viewAs', JSON.stringify({ role: 'COORDINATOR', programmeId: 5, learningCentreId: 1, label: 'SECJ, UTMSPACE Kuala Lumpur' })));
      await mock(page, { seed: 'import' }); await page.goto(base + forecastUrl); await forecastReady(page);
      await page.locator('.view-as-banner').waitFor();
      assert.ok(await noOverflow(page));
      const bannerBox = await page.locator('.view-as-banner').boundingBox(); assert.ok(bannerBox.height <= 72, 'one compact row on phones (S4-P004-012): ' + bannerBox.height);
      await page.screenshot({ path: shots + 'view-as-coordinator-375.png' });
    }, 375);
    await check('forecast: Approved, Not offered and back to Pending take effect at once with a toast and an audit row, no dialog, no reason', async page => {
      const state = await mock(page, { seed: 'import' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const posts = () => state.bodies.filter(item => item.path === '/api/coordinator/offering-decisions');
      const subjects = page.getByRole('region', { name: 'Subjects table', exact: true });
      const auditFirst = () => page.getByRole('region', { name: 'Audit history table' }).locator('tbody tr').first();
      assert.equal(await page.getByRole('region', { name: 'Not offered table' }).count(), 0, 'no separate Not offered side table (S4-P004-028)');
      // S4-P004-013: the audit history starts collapsed; its heading opens it.
      assert.equal(await page.getByRole('button', { name: 'Audit history', exact: true }).getAttribute('aria-expanded'), 'false');
      assert.equal(await page.getByRole('region', { name: 'Audit history table' }).count(), 0, 'collapsed');
      await openAudit(page);
      await pickAction(page, 'SECJ1013', 'Approved');
      await page.getByText('SECJ1013 approved (Group 1).').waitFor();
      assert.deepEqual(posts().at(-1).body, { scope: scopeBody, subjectId: 101, status: 'APPROVED', expectedStatus: 'PENDING', group: 1, expectedGroup: null, importBatchId: null });
      assert.ok(posts().at(-1).headers['idempotency-key']);
      assert.equal(await page.getByRole('dialog').count(), 0, 'no dialog');
      await waitDecision(page, 'SECJ1013', 'Approved');
      await auditFirst().getByText('Pending → Approved (Group 1)').waitFor();
      assert.match(await auditFirst().innerText(), /Programming Technique I\s*SECJ1013[\s\S]*user_test/);
      await pickAction(page, 'SECD2523', 'Removed');
      await page.getByText('SECD2523 not offered.').waitFor();
      // S4-P004-028: Not offered rows stay in the full-width Subjects table, muted and sorted at the bottom.
      await subjects.locator('tr[data-subject="SECD2523"].is-not-offered.is-arriving').waitFor();
      assert.match(await subjects.locator('tr[data-subject="SECD2523"] > *').first().evaluate(cell => getComputedStyle(cell).animationName), /coordinator-arrive/);
      assert.equal((await subjectCodes(page)).at(-1), 'SECD2523', 'a Not offered subject moves to the bottom of the main table');
      assert.equal(await decisionOf(page, 'SECD2523'), 'Not offered');
      await auditFirst().getByText('Pending → Not offered').waitFor();
      assert.deepEqual(await groupTotals(page), [1, 0, 0, 1]);
      assert.equal(await reviewed(page), 2);
      await page.screenshot({ path: shots + 'forecast-decisions-removed-desktop.png', fullPage: true });
      await pickAction(page, 'SECD2523', 'Pending');
      await page.getByText('SECD2523 added back.').waitFor();
      await subjects.locator('tr[data-subject="SECD2523"].is-arriving').waitFor();
      assert.deepEqual(await groupTotals(page), [1, 0, 0, 0]);
      assert.equal(await reviewed(page), 1);
      assert.deepEqual(posts().at(-1).body, { scope: scopeBody, subjectId: 104, status: 'PENDING', expectedStatus: 'REMOVED', group: null, expectedGroup: null, importBatchId: null });
      await subjects.locator('tr[data-subject="SECD2523"]:not(.is-not-offered)').waitFor(); assert.equal(await decisionOf(page, 'SECD2523'), 'Pending');
      await auditFirst().getByText('Not offered → Pending').waitFor();
      await pickAction(page, 'SECJ1013', 'Pending');
      await page.getByText('SECJ1013 set back to pending.').waitFor();
      assert.equal(await page.getByRole('dialog').count(), 0, 'no dialog');
      assert.equal(state.decisions.size, 0, 'Pending removes the stored decision');
      assert.equal(state.decisionAudit.length, 4);
    });

    await check('forecast: a state badge and count chips replace the status sentences (S4-P004-009)', async page => {
      const state = await mock(page, { seed: 'decided' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(await stateText(page), 'Not scheduled 2 pending 2 approved 1 not offered');
      assert.equal(await page.getByText(/still pending/).count(), 0, 'no warning sentence');
      assert.equal(await page.getByText(/Choose an action|Eligible students are a forecast/).count(), 0, 'no explanation under Subjects');
      await pickAction(page, 'SCSJ1013', 'Approved'); await page.getByText('SCSJ1013 approved (Group 1).').waitFor();
      await stateBar(page).getByText('1 pending', { exact: true }).waitFor();
      assert.equal(state.decisions.get(103).status, 'APPROVED');
      await pickAction(page, 'SECD2523', 'Approved'); await page.getByText('SECD2523 approved (Group 1).').waitFor();
      await stateBar(page).getByText('4 approved', { exact: true }).waitFor();
      assert.equal(await stateText(page), 'Not scheduled 0 pending 4 approved 1 not offered');
    });
    await check('forecast: bulk Approve N pending is removed because each subject requires a group (S4-P004-027)', async page => {
      await mock(page, { seed: 'import' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(await page.getByRole('button', { name: /^Approve \d+ pending$/ }).count(), 0, 'no bulk approve button');
      await page.getByRole('button', { name: 'Refresh' }).waitFor();
    });

    await check('Rule advice: modal keeps filter, focus, decision and URL', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      const before = page.url();
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.getByRole('button', { name: 'All 2', exact: true }).waitFor();
      assert.equal(await panel.locator('[data-subject="SECJ1013"], [data-subject="SECJ1023"]').count(), 0);
      const filter = panel.getByRole('button', { name: 'Offer 1', exact: true });
      await filter.click();
      const suggested = panel.getByLabel('Suggested group for SCSJ1013');
      const group = await suggested.inputValue();
      await panel.locator('[data-subject="SCSJ1013"] [data-why]').click();
      await page.locator('.ra-trace').getByText(/Listed 1 of 2/).waitFor();
      await page.keyboard.press('Escape');
      const opener = panel.getByRole('button', { name: 'Rules', exact: true });
      await opener.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Advice Rules' });
      await dialog.getByText('R1', { exact: true }).waitFor();
      await dialog.screenshot({ path: shots + 'rules-modal.png' });
      await dialog.getByText('Other exceptions and shortfalls', { exact: true }).click();
      await dialog.getByText(/core subject required by at least/).waitFor();
      assert.equal(await dialog.getByText(/short-only subject/i).count(), 0);
      assert.equal(await dialog.locator('details[open] summary b').innerText(), 'R6');
      await page.emulateMedia({ colorScheme: 'dark' });
      await assertReadable(page, 'Advice Rules in dark mode');
      await dialog.getByRole('button', { name: /Close/ }).click();
      assert.ok(await opener.evaluate(el => document.activeElement === el));
      assert.equal(await filter.getAttribute('aria-pressed'),'true');
      assert.equal(await suggested.inputValue(), group);
      assert.equal(page.url(), before);
      assert.equal(state.adviceHits, 1);
    });
    await check('Rule advice: an older coordinator bookmark opens the matching rule', async page => {
      await mock(page, { seed: 'decided', phase: 'open' });
      await page.goto(base + '/coordinator/advice-rules' + scoped + '#rule-R14');
      const dialog = page.getByRole('dialog', { name: 'Advice Rules' });
      await dialog.locator('details[open][aria-current="true"]').waitFor();
      assert.equal(await dialog.locator('details[open] summary b').innerText(), 'R7');
      await page.keyboard.press('Escape');
      await page.waitForURL(base + '/coordinator/forecasts' + scoped);
      await forecastReady(page);
    });
    await check('Rule advice: long results, failed refresh, safe retry and empty filter', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      const data = adviceOf(state);
      const first = data.subjects[0];
      for (let i = 0; i < 12; i++) {
        data.subjects.push({ ...first, subjectId: 9990+i, subjectCode: 'TEST' + i });
        data.counts[first.decision]++;
      }
      state.advice = data;
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      const more = panel.getByRole('button', { name: 'Show all ' + data.subjects.length });
      await more.waitFor();
      assert.equal(await panel.locator('.ra-list li').count(), 10);
      await more.click();
      assert.equal(await panel.locator('.ra-list li').count(), data.subjects.length);
      state.advice = { ...data, targetSemesterId: 999 };
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.getByText('Previous advice').waitFor();
      assert.equal(await panel.getByRole('button', { name: /^Approve / }).count(), 0);
      state.advice = undefined;
      await panel.getByRole('button', { name: 'Retry' }).click();
      await panel.getByRole('button', { name: 'Exception 0' }).click();
      await panel.getByText('No subjects here.').waitFor();
      assert.equal(state.adviceHits, 3);
    });
    await check('Rule advice: copy aggregate data, rules and results only on request', async page => {
      const state = await mock(page, { seed: 'run', exception: true, phase: 'open' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      state.decisions.set(103, { status: 'APPROVED', group: 1 });
      state.decisions.set(102, { status: 'REMOVED', group: null });
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } }));
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.getByText('Compare results', { exact: true }).click();
      for (const label of ['Copy data', 'Copy data with rules', 'Copy result']) {
        await panel.getByRole('button', { name: label, exact: true }).click();
        await panel.getByText('Copied', { exact: true }).waitFor();
        const text = await page.evaluate(() => window.copied);
        assert.match(text, /SECJ1013/);
        assert.doesNotMatch(text, /SECJ4118|SECD3761|SCSJ1013|SECJ1023/);
        assert.equal(text.includes('R8 Subject priority'), label === 'Copy data with rules');
        assert.equal(text.includes('Eligible | Unverified | Near graduation'), label !== 'Copy result');
        assert.doesNotMatch(text, /\buncertain(?:ty)?\b/i);
        assert.doesNotMatch(text, /^R(?:9|1\d) /m);
        assert.equal(text.startsWith('Code | Decision'), label === 'Copy result');
        assert.doesNotMatch(text, /studentId|clerk|@example|programmeId/i);
      }
      assert.equal(state.adviceHits, 1);
      assert.equal(state.decisions.size, 2);
      await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
      await panel.getByRole('button', { name: 'All 2', exact: true }).waitFor();
      assert.equal(await panel.locator('[data-subject="SCSJ1013"], [data-subject="SECJ1023"]').count(), 0);
    });
    await check('Rule advice: priorities, filters, live decisions, group picker in trace and no automatic saves', async page => {
      const state = await mock(page, { seed: 'run', exception: true, phase: 'open', noClassSubject: true });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.locator('.ra-list').first().waitFor();
      assert.equal(state.adviceHits, 1);
      assert.equal(state.decisions.size, 0);
      const row = code => panel.locator('li[data-subject="' + code + '"]');
      const first = row('SECJ1013');
      assert.equal(await panel.locator('.ra-list li').first().getAttribute('data-subject'), 'SECJ1013');
      await first.getByText('1 class of 6').waitFor();
      await first.getByText(/Below break-even/).waitFor();
      assert.equal(await panel.locator('.ra-list li').count(), 4);
      assert.equal(await row('SECD3761').count(), 0);
      assert.equal(await row('SECJ4118').count(), 0);
      await panel.getByRole('button', { name: 'Do not offer 1', exact: true }).click();
      assert.deepEqual(await panel.locator('.ra-list li').evaluateAll(items => items.map(el => el.dataset.subject)), ['SECJ1023']);
      await row('SECJ1023').locator('[data-why]').click();
      assert.equal(await page.locator('.ra-trace .ra-hit .ra-marker').count(), 1);
      await page.keyboard.press('Escape');
      await panel.getByRole('button', { name: 'All 4', exact: true }).click();
      await panel.screenshot({ path: shots + 'rule-results.png', animations: 'disabled', style: '.admin-topbar { visibility: hidden }' });
      await panel.getByRole('button', { name: 'Exception 1' }).click();
      assert.equal(await panel.locator('.ra-list li').count(), 1);
      const why = first.getByRole('button', { name: /Why Offer as exception/ });
      assert.equal(await why.innerText(), '');
      assert.equal(await why.locator('svg[aria-hidden="true"]').count(), 1);
      assert.equal(await why.getAttribute('title'), await why.getAttribute('aria-label'));
      await why.focus(); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Programming Technique I' });
      await dialog.locator('.ra-hit').waitFor();
      assert.equal(await dialog.locator('.ra-hit b').innerText(), 'R4');
      assert.deepEqual(await dialog.locator('section:first-of-type li b').allInnerTexts(), ['R1','R2','R3','R4','R7','R8']);
      await dialog.getByText('W1', { exact: true }).waitFor();
      assert.equal(await dialog.getByRole('heading', { level: 3 }).count(), 2);
      await dialog.screenshot({ path: shots + 'rule-trace.png' });
      assert.equal(await dialog.locator('.ra-hit .ra-marker').count(), 1);
      assert.ok(await dialog.locator('.ra-hit .ra-marker').evaluate(el => el.innerText.includes('Deciding rule')
        && el.querySelector('[aria-hidden="true"]')?.textContent === '✓' && getComputedStyle(el).color === 'rgb(255, 255, 255)'));
      assert.equal(await dialog.locator('.ra-warn').first().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 243, 232)');
      for (const width of [320, 375]) {
        await page.setViewportSize({ width, height: 690 });
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await dialog.locator('.ra-hit').scrollIntoViewIfNeeded();
        await dialog.screenshot({ path: shots + 'rule-highlight-' + width + '.png' });
        await assertReadable(page, 'Deciding rule ' + width);
      }
      await page.setViewportSize({ width: 1440, height: 960 });
      await page.keyboard.press('Escape');
      assert.ok(await why.evaluate(el => el === document.activeElement));
      await why.click();
      await dialog.getByRole('button', { name: 'Add to draft — SECJ1013' }).click();
      await page.keyboard.press('Escape');
      await first.getByLabel('Suggested group for SECJ1013').selectOption('2');
      await panel.getByRole('button', { name: 'Recalculate' }).click();
      await panel.getByRole('button', { name: 'Approve', exact: true }).waitFor();
      await why.click();
      await dialog.getByText('Group reason').waitFor();
      await dialog.getByText(/You pinned/).waitFor();
      assert.equal(await dialog.locator('.ra-hit').count(), 1);
      await page.keyboard.press('Escape');
      assert.equal(state.decisions.size, 0);
      assert.equal(state.adviceHits, 1);
      await panel.getByRole('button', { name: /^All / }).click();
      assert.equal(await row('SECJ3032').count(), 0);
      await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
      await panel.getByRole('button', { name: 'All 4', exact: true }).waitFor();
      await row('SECD2523').getByText('Show in table').click();
      await page.waitForFunction(() => document.querySelector('.tt-search input')?.value === 'SECD2523');
      assert.deepEqual(await subjectCodes(page), ['SECD2523']);
    });
    await check('Rule advice: saved decisions leave advice and pending rows return without rerunning', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      const row = panel.locator('li[data-subject="SCSJ1013"]');
      await row.getByLabel('Suggested group for SCSJ1013').waitFor();
      await pickAction(page, 'SCSJ1013', 'Removed');
      await row.waitFor({ state: 'detached' });
      await panel.getByRole('button', { name: 'All 3', exact: true }).waitFor();
      await waitDecision(page, 'SCSJ1013', 'Not offered');
      await pickAction(page, 'SCSJ1013', 'Pending');
      await row.getByRole('button', { name: 'Approve SCSJ1013' }).click();
      await page.getByRole('menuitemradio', { name: 'Group 1' }).click();
      await row.waitFor({ state: 'detached' });
      await waitDecision(page, 'SCSJ1013', 'Approved');
      assert.ok(await panel.locator('[data-why]').first().evaluate(el => el === document.activeElement));
      await pickAction(page, 'SCSJ1013', 'Pending');
      await row.waitFor();
      await panel.getByRole('button', { name: 'All 4', exact: true }).waitFor();
      assert.equal(state.adviceHits, 1);
    });
    await check('Rule advice: keep missing groups, hide completed decisions and show an empty state', async page => {
      const state = await mock(page, { seed: 'run', phase: 'open', noClassSubject: true });
      state.decisions.set(101, { status: 'APPROVED', group: 1 });
      state.decisions.set(102, { status: 'REMOVED', group: null });
      state.decisions.set(103, { status: 'APPROVED', group: null });
      state.decisions.set(104, { status: 'APPROVED', group: 2 });
      state.decisions.set(108, { status: 'APPROVED', group: 'NONE' });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.getByLabel('Suggested group for SCSJ1013').waitFor();
      assert.deepEqual(await panel.locator('.ra-list li').evaluateAll(items => items.map(el => el.dataset.subject)), ['SCSJ1013']);
      await panel.getByRole('button', { name: 'Approve', exact: true }).click();
      const modal = page.getByRole('dialog', { name: 'Smart groups' });
      await modal.getByText(/1 missing group/).waitFor();
      await modal.getByRole('button', { name: 'Apply groups' }).click();
      await panel.getByText('All offering decisions are complete.').waitFor();
      assert.equal(await panel.locator('.ra-draft, .ra-list, .ra-comparison, .tt-segment').count(), 0);
      assert.equal(state.decisions.get(101).group, 1);
      assert.equal(state.decisions.get(104).group, 2);
      assert.equal(state.decisions.get(108).group, 'NONE');
      await waitDecision(page, 'SECJ1013', 'Approved');
      await waitDecision(page, 'SECJ1023', 'Not offered');
      await pickAction(page, 'SECJ1013', 'Pending');
      await panel.locator('[data-subject="SECJ1013"]').waitFor();
      assert.equal(state.adviceHits, 1);
    });
    await check('Rule advice: the panel collapses and expands, and the choice is remembered (S4-P004-001)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.getByRole('region', { name: 'System advice', exact: true });
      await panel.getByRole('button', { name: 'Advise me', exact: true }).click(); await panel.getByRole('heading', { name: 'Needs a check' }).waitFor();
      const hide = panel.getByRole('button', { name: 'Hide advice', exact: true });
      assert.equal(await hide.getAttribute('aria-expanded'), 'true');
      await hide.click();
      const show = panel.getByRole('button', { name: 'Show advice', exact: true });
      assert.equal(await show.getAttribute('aria-expanded'), 'false');
      await panel.getByRole('heading', { name: 'Needs a check' }).waitFor({ state: 'hidden' });
      await page.reload(); await forecastReady(page);
      await panel.getByRole('button', { name: 'Show advice', exact: true }).waitFor();
      await panel.getByRole('button', { name: 'Advise me', exact: true }).click();
      await panel.getByRole('heading', { name: 'Needs a check' }).waitFor({ state: 'visible' });
      assert.equal(await panel.getByRole('button', { name: 'Hide advice', exact: true }).getAttribute('aria-expanded'), 'true', 'getting advice opens the panel');
    });
    await check('Rule advice: on demand in both colour schemes', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.getByRole('region', { name: 'System advice', exact: true });
      await panel.waitFor();
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.locator('.ra-why').first().click();
      await page.getByRole('dialog').getByText('R1', { exact: true }).waitFor();
    });
    await check('Rule advice: inspection only once selection has closed (S4-P004-009)', async page => {
      await mock(page, { seed: 'decided', phase: 'closed' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.locator('.coordinator-advice');
      await panel.getByRole('button', { name: 'Advise me' }).click();
      await panel.locator('.ra-why').first().waitFor();
      assert.equal(await panel.locator('.ra-list li').count(), 2);
      assert.equal(await panel.locator('.ra-actions .coordinator-decision, .ra-actions .ra-table').count(), 0);
      await panel.getByRole('button', { name: 'Offer 1', exact: true }).click();
      assert.equal(await panel.locator('.ra-list li').count(), 1);
      assert.equal(await panel.locator('.ra-group-tabs,.ra-placement,.ra-draft').count(), 0);
      assert.equal(await page.getByText('Decisions are locked').count(), 0);
    });
    await check('Rule advice fits at 375px (S4-P004-001)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const panel = page.getByRole('region', { name: 'System advice', exact: true });
      await panel.getByRole('button', { name: 'Advise me', exact: true }).click(); await panel.getByRole('heading', { name: /^Needs a check/ }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no horizontal scroll');
      // S4-P004-012: icons instead of text symbols, and a comfortable Why target.
      assert.equal(await page.getByRole('button', { name: 'Open navigation' }).locator('svg').count(), 1);
      const infoBox = await panel.locator('[data-why]').first().boundingBox();
      assert.ok(infoBox.height >= 44 && infoBox.width >= 44);
      assert.ok(await panel.locator('.tt-segmented, .tt-segment').evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth + 1)));
      await panel.screenshot({ path: shots + 'rule-results-mobile.png', style: '.admin-topbar { visibility: hidden }' });
      await panel.locator('.ra-why').first().click();
      const trace = page.getByRole('dialog');
      assert.ok(await trace.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await trace.getByText('Unverified', { exact: true }).waitFor();
      assert.equal(await trace.locator('.ra-facts dd').count(), 4);
      assert.equal(await trace.locator('.ra-facts + section h3').innerText(), 'Why this recommendation?');
      assert.equal(await trace.getByText(/available records do not yet confirm eligibility/).count(), 0);
      await trace.screenshot({ path: shots + 'unverified-mobile.png' });
      const opener = trace.getByRole('button', { name: 'All rules' });
      const before = page.url();
      await opener.click();
      const rules = page.getByRole('dialog', { name: 'Advice Rules' });
      await rules.locator('details[open][aria-current="true"]').waitFor();
      assert.equal(await rules.locator('.ra-primary').count(), 8);
      assert.equal(await rules.locator('details[aria-current] summary b').innerText(), 'R3');
      assert.equal(page.url(), before);
      assert.ok(await rules.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await rules.screenshot({ path: shots + 'rules-modal-mobile.png' });
      await page.keyboard.press('Escape');
      await rules.waitFor({ state: 'detached' });
      assert.ok(await opener.evaluate(el => el === document.activeElement));
      await page.keyboard.press('Escape');
      await trace.waitFor({ state: 'detached' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }, 375);
    await check('forecast: the status line shows when selection opens', async page => {
      await mock(page, { seed: 'decided', scheduled: true }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.match(await stateText(page), /^Opens .+ 2 pending 2 approved 1 not offered$/);
    });
    await check('forecast: while selection is open there is no planning warning and the dropdown stays enabled', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.match(await stateText(page), /^Open until .+ 2 pending 2 approved 1 not offered$/);
      assert.equal(await page.getByRole('group', { name: /^Decision for / }).count(), 5);
    });
    await check('forecast: after selection closes the decisions are read-only', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'closed' }); await page.goto(base + forecastUrl); await forecastReady(page);
      // S4-P004-009 / S4-P004-028: once closed, pending subjects show as Not offered at the bottom of the main table.
      assert.match(await stateText(page), /^Closed .+ 2 approved 3 not offered$/);
      assert.equal(await page.getByRole('group', { name: /^Decision for / }).count(), 0, 'no decision buttons');
      assert.equal(await page.getByRole('region', { name: 'Not offered table' }).count(), 0, 'no separate Not offered side table');
      assert.equal(await page.getByRole('button', { name: /^Approve \d+ pending$/ }).count(), 0, 'no Approve all');
      assert.match(await page.locator('tr[data-subject="SECJ1013"]').innerText(), /Approved/);
      const table = page.getByRole('region', { name: 'Subjects table', exact: true });
      await table.locator('tr[data-subject="SCSJ1013"].is-not-offered').waitFor();
      assert.deepEqual(await subjectCodes(page), ['SECJ1013', 'SECJ2203', 'SCSJ1013', 'SECD2523', 'SECJ1023'], 'Approved first, Not offered (including closed Pending) at the bottom');
      const statusGroup = page.getByRole('search', { name: 'Filter and sort subjects' }).getByRole('group', { name: 'Status' });
      assert.deepEqual(await statusGroup.getByRole('button').allInnerTexts(), ['All', 'Approved', 'Not offered'], 'no Pending tab once closed; Not offered tab available');
      await statusGroup.getByRole('button', { name: 'Not offered', exact: true }).click();
      assert.deepEqual(await subjectCodes(page), ['SCSJ1013', 'SECD2523', 'SECJ1023']);
      assert.deepEqual(await groupTotals(page), [1, 1, 0, 3], 'closed totals include pending and ignore table filters');
      assert.equal(state.bodies.filter(item => item.method === 'POST' && item.path.includes('offering-decisions')).length, 0);
    });

    await check('forecast: while selection is open, removing an approved subject reports the affected students and the change goes live', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' }); state.picks.set(101, pickers);
      await page.goto(base + forecastUrl); await forecastReady(page);
      assert.match(await stateText(page), /^Open until /);
      // S4-P004-009 review: one tap no longer withdraws picks; a dialog asks first, and Keep sends nothing.
      await pickAction(page, 'SECJ1013', 'Removed');
      const confirm = page.getByRole('dialog', { name: 'Withdraw SECJ1013?' }); await confirm.waitFor();
      await confirm.getByText('3 students registered it. They will see a note.').waitFor();
      await confirm.getByRole('button', { name: 'Cancel' }).click(); await confirm.waitFor({ state: 'detached' });
      assert.equal(state.decisions.get(101).status, 'APPROVED', 'nothing sent on Cancel');
      await pickAction(page, 'SECJ1013', 'Removed');
      await confirm.getByRole('button', { name: 'Withdraw', exact: true }).click(); await confirm.waitFor({ state: 'detached' });
      await page.getByText('SECJ1013 withdrawn. 3 students who registered it will see a note.').waitFor();
      assert.equal(await page.getByText('SECJ1013 removed.').count(), 0, 'one toast: the withdrawn one');
      assert.equal(state.picks.has(101), false, 'the picks were withdrawn on the server');
      assert.equal(state.decisions.get(101).status, 'REMOVED');
      await pickAction(page, 'SCSJ1013', 'Approved'); await page.getByText('SCSJ1013 approved (Group 1).').waitFor();
      await pickAction(page, 'SCSJ1013', 'Removed'); await page.getByText('SCSJ1013 withdrawn.', { exact: true }).waitFor();
      await page.screenshot({ path: shots + 'forecast-open-withdrawn-desktop.png' });
    });
    await check('forecast: removing an approved subject that one student picked says 1 student', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' }); state.picks.set(101, pickers.slice(0, 1));
      await page.goto(base + forecastUrl); await forecastReady(page);
      await pickAction(page, 'SECJ1013', 'Pending');
      const confirm = page.getByRole('dialog', { name: 'Withdraw SECJ1013?' }); await confirm.getByText('1 student registered it. They will see a note.').waitFor();
      await confirm.getByRole('button', { name: 'Withdraw', exact: true }).click();
      await page.getByText('SECJ1013 withdrawn. 1 student who registered it will see a note.').waitFor();
    });
    const subjectRequests = () => new Map([
      [101, [
        { requestId: 1, studentId: 61, studentName: 'Farah binti Omar', matricNo: 'A22EC0061', reason: 'INTEREST', notes: null, createdAt: '2026-10-02T01:00:00.000Z' },
        { requestId: 2, studentId: 62, studentName: 'Hakim bin Salleh', matricNo: null, reason: 'GRADUATION', notes: 'My last semester', createdAt: '2026-10-05T01:00:00.000Z' },
        { requestId: 3, studentId: 63, studentName: 'Lee Mei Ling', matricNo: 'A22EC0063', reason: 'REPEATING', notes: null, createdAt: '2026-10-03T01:00:00.000Z' },
      ]],
      [107, [{ requestId: 4, studentId: 61, studentName: 'Farah binti Omar', matricNo: 'A22EC0061', reason: 'TIMETABLE', notes: null, createdAt: '2026-10-02T01:00:00.000Z' }]],
    ]);
    await check('subject requests dashboard: scoped totals, filters, decline and undo', async page => {
      const requested = subjectRequests();
      // Match the fictional live roster's stable portal references, not student names or matric numbers.
      requested.get(101).forEach((request, index) => { request.studentId = 51 + index; });
      requested.get(107)[0].studentId = 51;
      const state = await mock(page, { subjectRequests: requested });
      state.decisions.set(101, { status: 'APPROVED', decidedAt: '2026-10-01T00:00:00.000Z' });
      await page.goto(base + '/coordinator/subject-requests' + scoped);
      const metrics = page.locator('.request-dashboard-metrics dd');
      await metrics.first().waitFor();
      assert.deepEqual(await metrics.allInnerTexts(), ['4', '2', '1', '1']);
      const table = page.getByRole('region', { name: 'Requests by subject table' });
      assert.equal(await table.locator('tbody tr').count(), 2);
      const individuals = page.getByRole('region', { name: 'Individual requests table' });
      await individuals.getByText('Prerequisite not met', { exact: true }).waitFor();
      assert.deepEqual(state.requests.filter(r => r.path.startsWith('/api/coordinator/')).map(r => r.path), [
        '/api/coordinator/forecast-context', '/api/coordinator/offering-decisions/requests', '/api/coordinator/offering-decisions/101/request-eligibility',
      ], 'initial load only needs the scope, request dashboard and selected subject eligibility');
      assert.equal(await individuals.getByText('Already passed', { exact: true }).count(), 2);
      await page.getByLabel('Search subjects').fill('SECJ2203');
      await page.getByRole('heading', { name: 'Individual requests (1)' }).waitFor();
      assert.equal(await table.locator('tbody tr').count(), 1);
      await page.getByRole('region', { name: 'Individual requests table' }).getByText('Farah binti Omar').waitFor();
      await page.getByRole('button', { name: 'Review requests' }).click();
      const dialog = page.getByRole('dialog', { name: 'Requests · SECJ2203' }); await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Decline', exact: true }).click();
      await dialog.getByLabel('Message to students').fill('No lecturer');
      await dialog.getByRole('button', { name: 'Save', exact: true }).click();
      await dialog.getByRole('button', { name: 'Edit', exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.request-dashboard-metrics dd')[2]?.textContent === '0');
      assert.equal((await metrics.nth(2).innerText()).trim(), '0');
      await dialog.getByRole('button', { name: 'Undo', exact: true }).click();
      await dialog.getByRole('button', { name: 'Decline', exact: true }).waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.request-dashboard-metrics dd')[2]?.textContent === '1');
      assert.equal((await metrics.nth(2).innerText()).trim(), '1');
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Clear filters' }).click();
      assert.equal(await table.locator('tbody tr').count(), 2);
      assert.ok(state.requests.filter(r => r.path.includes('/offering-decisions') && r.method === 'GET').every(r => r.search.includes('programmeId=5') && r.search.includes('learningCentreId=1') && r.search.includes('targetSemesterId=2')));
      assert.ok(!state.requests.some(r => r.path.startsWith('/api/coordinator/forecast-live/subjects/')), 'eligibility never loads the contact roster');
      assert.deepEqual(state.requests.filter(r => r.method === 'GET' && r.path.includes('/offering-decisions') && !r.path.endsWith('/request-eligibility')).map(r => r.path),
        ['/api/coordinator/offering-decisions/requests'], 'one dashboard request, including filtering, opening the dialog, declining and undoing');
      await assertReadable(page, 'Request dashboard desktop');
      await page.screenshot({ path: shots + 'subject-requests-dashboard-desktop.png', fullPage: true });
      await page.getByLabel('Programme', { exact: true }).selectOption('7');
      await page.getByRole('region', { name: 'Requests by subject table' }).waitFor({ state: 'detached' });
      assert.equal(await page.getByText('Farah binti Omar').count(), 0);
    });
    await check('subject requests dashboard: read-only and missing forecast on mobile', async page => {
      await mock(page, { phase: 'closed', subjectRequests: subjectRequests() });
      await page.goto(base + '/coordinator/subject-requests' + scoped);
      const table = page.getByRole('region', { name: 'Requests by subject table' });
      await table.getByRole('button', { name: /SECJ2203/ }).click();
      await page.getByText('Live eligibility unavailable.', { exact: false }).waitFor();
      await page.getByRole('button', { name: 'Review requests' }).click();
      const dialog = page.getByRole('dialog', { name: 'Requests · SECJ2203' }); await dialog.waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Decline', exact: true }).count(), 0);
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
      assert.ok(await noOverflow(page), 'dashboard must not overflow the page on a phone');
      await assertReadable(page, 'Request dashboard mobile');
      await page.screenshot({ path: shots + 'subject-requests-dashboard-mobile.png', fullPage: true });
    }, 375);

    // Subject requests are shown to coordinators again (S4-P004-025, owner 2026-12-07); these checks are restored from S4-P004-004.
    await check('forecast: Requests column, a request-only subject row, the requests dialog by priority, decline and undo (S4-P004-004)', async page => {
      // Only SECJ1013 is decided (approved); SECJ2203 has requests but no decision and is not in the forecast: a request-only row.
      const state = await mock(page, { subjectRequests: subjectRequests() });
      state.decisions.set(101, { status: 'APPROVED', decidedAt: '2026-10-01T00:00:00.000Z' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('region', { name: 'Subjects table', exact: true }).getByRole('columnheader', { name: 'Requests', exact: true }).waitFor();
      assert.equal((await page.getByRole('button', { name: 'View requests for SECJ1013' }).innerText()).trim(), '3');
      assert.equal((await page.locator('tr[data-subject="SCSJ1013"] td').nth(3).innerText()).trim(), '—', 'no requests shows a dash');
      await page.locator('tr[data-subject="SECJ2203"]').getByText('not in the forecast').waitFor();
      await page.getByRole('button', { name: 'View requests for SECJ2203' }).waitFor();
      await page.getByRole('button', { name: 'View requests for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Requests · SECJ1013' }); await dialog.waitFor();
      const items = dialog.getByRole('listitem'); await items.first().waitFor();
      assert.equal(await items.count(), 3);
      assert.match(await items.nth(0).innerText(), /Hakim bin Salleh[\s\S]*Required for graduation this semester[\s\S]*Highest priority[\s\S]*My last semester/);
      assert.match(await items.nth(1).innerText(), /Lee Mei Ling[\s\S]*A22EC0063[\s\S]*High priority/);
      assert.match(await items.nth(2).innerText(), /Farah binti Omar/);
      await page.screenshot({ path: shots + 'forecast-requests-dialog-desktop.png' });
      // SECJ1013 is approved, so its requests are already accepted: no decline (review).
      await dialog.getByText('Approved', { exact: true }).waitFor();
      assert.equal(await dialog.getByRole('button', { name: 'Decline', exact: true }).count(), 0, 'no decline for an approved subject');
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'View requests for SECJ2203' }).click();
      const pending = page.getByRole('dialog', { name: 'Requests · SECJ2203' }); await pending.getByRole('listitem').first().waitFor();
      await pending.getByRole('button', { name: 'Decline', exact: true }).click();
      await pending.getByLabel('Message to students').fill('  No lecturer this semester  ');
      await pending.getByRole('button', { name: 'Save', exact: true }).click();
      await pending.getByText('No lecturer this semester', { exact: true }).waitFor();
      const put = state.bodies.filter(item => item.method === 'PUT' && item.path.endsWith('/offering-decisions/107/request-reply')).at(-1);
      assert.deepEqual(put.body, { scope: scopeBody, remark: 'No lecturer this semester' });
      await page.waitForFunction(() => document.activeElement?.textContent === 'Edit', null, { timeout: 3000 }).catch(() => undefined);
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Edit', 'focus moves to Edit after saving');
      await pending.getByRole('button', { name: 'Undo', exact: true }).click();
      await pending.getByRole('button', { name: 'Decline', exact: true }).waitFor();
      await page.waitForFunction(() => document.activeElement?.textContent === 'Decline', null, { timeout: 3000 }).catch(() => undefined);
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Decline', 'focus moves to Decline after undo');
      assert.ok(state.requests.some(item => item.method === 'DELETE' && item.path.endsWith('/offering-decisions/107/request-reply')), 'undo sends DELETE');
      await page.keyboard.press('Escape'); await pending.waitFor({ state: 'detached' });
    });

    await check('forecast: after selection closes the requests dialog is read-only (S4-P004-004)', async page => {
      // A closed semester with no decisions marks every subject not offered and hides the main table, so approve one.
      const state = await mock(page, { phase: 'closed', subjectRequests: subjectRequests() });
      state.decisions.set(101, { status: 'APPROVED', decidedAt: '2026-10-01T00:00:00.000Z' });
      state.requestReplies = new Map([[107, { remark: 'Offered next year', repliedBy: 'user_test', repliedAt: '2026-10-06T01:00:00.000Z' }]]);
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View requests for SECJ2203' }).click();
      const dialog = page.getByRole('dialog', { name: 'Requests · SECJ2203' }); await dialog.waitFor();
      await dialog.getByText('Offered next year', { exact: true }).waitFor();
      for (const name of ['Decline', 'Edit', 'Undo']) assert.equal(await dialog.getByRole('button', { name, exact: true }).count(), 0, name);
    });

    await check('forecast: requests dialog fits a phone (S4-P004-004)', async page => {
      await mock(page, { seed: 'decided', subjectRequests: subjectRequests() });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View requests for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Requests · SECJ1013' }); await dialog.getByRole('listitem').first().waitFor();
      assert.ok(await page.evaluate(() => document.querySelector('dialog[open]').scrollWidth <= document.querySelector('dialog[open]').clientWidth + 1), 'no sideways scroll in the dialog');
      await page.screenshot({ path: shots + 'forecast-requests-dialog-mobile.png' });
    }, 390);

    await check('forecast: after selection closes the Picked column shows counts and the pickers dialog lists names, matric numbers and emails', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'closed' }); state.picks.set(101, pickers);
      await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(await page.getByRole('group', { name: /^Decision for / }).count(), 0, 'no decision buttons');
      assert.equal(await page.getByRole('button', { name: /^Add back / }).count(), 0, 'no add back');
      await page.getByRole('columnheader', { name: /^Registered/ }).waitFor();
      assert.equal((await page.locator('tr[data-subject="SECJ1013"] td').nth(4).innerText()).replace(/\s+/g, ' ').trim().startsWith('3'), true, 'approved subject shows its count');
      await page.getByRole('region', { name: 'Subjects table', exact: true }).locator('tr[data-subject="SCSJ1013"].is-not-offered').waitFor();
      assert.equal((await page.locator('tr[data-subject="SCSJ1013"] td').nth(4).innerText()).replace(/\s+/g, ' ').trim().endsWith('—'), true, 'not offered subject shows a dash under Registered');
      await page.screenshot({ path: shots + 'forecast-closed-picked-desktop.png' });
      const pickerRequests = () => state.requests.filter(item => /offering-decisions\/101\/pickers/.test(JSON.stringify(item))).length;
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Registered · SECJ1013' }); await dialog.waitFor();
      await dialog.getByRole('region', { name: 'Registered students table' }).waitFor();
      const rows = dialog.locator('tbody tr');
      assert.equal(await rows.count(), 3);
      assert.match(await rows.nth(0).innerText(), /Aisyah binti Ahmad\s+A22EC0051/);
      assert.match(await rows.nth(1).innerText(), /Bakri bin Hassan\s+student052@graduate\.utm\.my/);
      assert.equal(await dialog.getByRole('columnheader').count(), 1, 'only the Student column');
      await dialog.getByLabel('Search students').fill('chong'); assert.equal(await rows.count(), 1);
      await dialog.getByLabel('Search students').fill('nobody'); await dialog.getByText('No students match this search.').waitFor();
      await dialog.locator('.tt-clear').click(); assert.equal(await rows.count(), 3);
      await page.screenshot({ path: shots + 'forecast-pickers-dialog-desktop.png' });
      assert.equal(pickerRequests(), 1);
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      await page.getByRole('dialog', { name: 'Registered · SECJ1013' }).getByRole('region', { name: 'Registered students table' }).waitFor();
      assert.equal(pickerRequests(), 1, 'reopening uses the page cache');
      await page.keyboard.press('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Refresh' }).click(); await forecastReady(page);
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      await page.getByRole('dialog', { name: 'Registered · SECJ1013' }).getByRole('region', { name: 'Registered students table' }).waitFor();
      assert.equal(pickerRequests(), 2, 'Refresh drops the cache');
      assert.equal(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]).includes('A22EC0051')), false, 'no personal data in browser storage');
    });
    await check('forecast: the pickers dialog says so when nobody picked the subject, and Escape closes it', async page => {
      await mock(page, { seed: 'decided', phase: 'closed' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Registered · SECJ1013' });
      await dialog.getByText('No student registered this subject.').waitFor();
      await page.screenshot({ path: shots + 'forecast-pickers-empty-desktop.png' });
      await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
    });

    await check('forecast: decisions show on the live forecast and a decided subject missing from it is marked', async page => {
      await mock(page, { seed: 'decided' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(await decisionOf(page, 'SECJ1013'), 'Approved');
      const missing = page.locator('tr[data-subject="SECJ2203"]');
      assert.ok((await missing.innerText()).includes('not in the forecast'));
      assert.deepEqual(await missing.locator('.coordinator-number').allInnerTexts(), ['—', '—'], 'not taken yet and eligible show dashes');
      assert.equal(await missing.getByRole('button', { name: /View students/ }).count(), 0, 'no student list without a snapshot count');
      await page.getByRole('region', { name: 'Subjects table', exact: true }).locator('tr[data-subject="SECJ1023"].is-not-offered').waitFor();
      assert.equal((await subjectCodes(page)).at(-1), 'SECJ1023', 'Not offered row sits at the bottom');
      await page.screenshot({ path: shots + 'forecast-decisions-carry-over-desktop.png', fullPage: true });
    });

    await check('forecast: tabs, class type, sort and search use the shared toolbar; no uncertain filter (S3-P004-030, S4-P004-028)', async page => {
      await mock(page, { seed: 'decided' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const bar = page.getByRole('search', { name: 'Filter and sort subjects' }), menu = index => bar.locator('button[aria-haspopup="menu"]').nth(index);
      const choose = async (index, group, option) => { await menu(index).click(); await page.getByRole('group', { name: group, exact: true }).getByRole('menuitemradio', { name: option, exact: true }).click(); };
      const tab = name => bar.getByRole('group', { name: 'Status' }).getByRole('button', { name, exact: true });
      assert.deepEqual(await tab('All').evaluate(item => [...item.parentElement.querySelectorAll('button')].map(button => button.textContent)), ['All', 'Pending', 'Approved', 'Not offered']);
      assert.equal(await tab('All').getAttribute('aria-pressed'), 'true');
      assert.equal(await menu(1).innerText(), 'Sort: Eligible to take', 'eligible students is the default sort');
      assert.equal(await menu(1).evaluate(element => element.classList.contains('is-active')), false, 'the default sort is not highlighted (S4-P004-013)');
      assert.equal(await bar.getByRole('button', { name: 'Clear filters' }).count(), 0);
      assert.deepEqual(await subjectCodes(page), ['SCSJ1013', 'SECJ1013', 'SECD2523', 'SECJ2203', 'SECJ1023'], 'Not offered subjects sit at the bottom');
      await tab('Pending').click(); assert.deepEqual(await subjectCodes(page), ['SCSJ1013', 'SECD2523']);
      await tab('Approved').click(); assert.deepEqual(await subjectCodes(page), ['SECJ1013', 'SECJ2203']);
      await tab('Not offered').click(); assert.deepEqual(await subjectCodes(page), ['SECJ1023']);
      await tab('All').click();
      await menu(0).click(); await page.getByRole('menu', { name: 'Filter' }).waitFor();
      await page.screenshot({ path: shots + 'forecast-decisions-menu-open-desktop.png' });
      await page.keyboard.press('Escape'); await page.getByRole('menu').waitFor({ state: 'detached' });
      await choose(0, 'Class type', 'Lab'); assert.deepEqual(await subjectCodes(page), ['SECJ1013', 'SECJ1023']);
      await choose(0, 'Class type', 'Not set'); assert.deepEqual(await subjectCodes(page), ['SECD2523']);
      await choose(0, 'Class type', 'All');
      await menu(0).click(); assert.equal(await page.getByRole('group', { name: 'Flags', exact: true }).count(), 0, 'no uncertain flag filter'); await page.keyboard.press('Escape');
      await choose(1, 'Sort by', 'Subject name'); assert.deepEqual(await subjectCodes(page), ['SECD2523', 'SCSJ1013', 'SECJ1013', 'SECJ2203', 'SECJ1023']);
      await choose(1, 'Sort by', 'Subject code'); assert.deepEqual(await subjectCodes(page), ['SCSJ1013', 'SECD2523', 'SECJ1013', 'SECJ2203', 'SECJ1023']);
      assert.equal(await menu(1).evaluate(element => element.classList.contains('is-active')), true, 'a chosen sort is highlighted');
      await bar.getByLabel('Search subjects').fill('SECD'); assert.deepEqual(await subjectCodes(page), ['SECD2523']);
      await bar.getByLabel('Search subjects').fill('zzz-no-match');
      await page.getByText('No subjects match these filters.').waitFor();
      await page.getByRole('status').getByRole('button', { name: 'Clear filters' }).click();
      assert.equal((await subjectCodes(page)).length, 5, 'clearing the filters restores every subject');
      assert.equal(await menu(1).innerText(), 'Sort: Subject code', 'clearing keeps the chosen sort');
    });

    await check('forecast: 409 DECISION_STALE reloads the decisions and says so', async page => {
      const state = await mock(page, { seed: 'import' }); await page.goto(base + forecastUrl); await forecastReady(page);
      const reads = () => state.requests.filter(request => request.method === 'GET' && request.path === '/api/coordinator/offering-decisions').length, before = reads();
      state.staleDecision = true;
      await pickAction(page, 'SECJ1013', 'Approved');
      await page.getByText('This subject was changed by someone else; reloaded.').waitFor();
      await page.getByRole('region', { name: 'Subjects table', exact: true }).locator('tr[data-subject="SECJ1013"].is-not-offered').waitFor();
      assert.equal(reads(), before + 1, 'the decisions were read again');
      assert.equal(state.decisions.get(101).status, 'REMOVED', 'the other session\'s decision is what is shown');
    });

    await check('forecast: a failed save shows an error toast and keeps the screen', async page => {
      const state = await mock(page, { seed: 'import' }); await page.goto(base + forecastUrl); await forecastReady(page);
      state.failNext = { status: 503, code: 'FORECASTING_UNAVAILABLE', message: 'Forecasting data is unavailable. Please retry.' };
      await pickAction(page, 'SECJ1013', 'Approved');
      await page.getByText('Forecasting data is unavailable. Please retry.').waitFor();
      await waitDecision(page, 'SECJ1013', 'Pending');
      assert.equal(state.decisions.size, 0);
    });

    await check('forecast: a scope with no students says so and creates nothing', async page => {
      const state = await mock(page, { seed: 'empty', liveEmpty: true }); await page.goto(base + forecastUrl);
      await page.getByText('No students in this programme and learning centre yet.').waitFor();
      assert.ok(await page.getByRole('button', { name: 'Advise me', exact: true }).isDisabled());
      assert.equal(await page.getByRole('link', { name: 'Go to Data Imports' }).count(), 0);
      await page.getByRole('button', { name: 'Rules', exact: true }).click();
      await page.getByRole('dialog', { name: 'Advice Rules' }).waitFor();
      await page.keyboard.press('Escape');
      assert.equal(state.adviceHits ?? 0, 0);
      assert.equal(state.bodies.length, 0, 'nothing is written');
    });

    await check('forecast: a scope with no students but earlier decisions shows the note above the decided subjects', async page => {
      await mock(page, { seed: 'decided', liveEmpty: true }); await page.goto(base + forecastUrl);
      await page.getByText('No students in this programme and learning centre yet.').waitFor();
      await page.getByRole('region', { name: 'Subjects table', exact: true }).locator('tr[data-subject="SECJ1013"]').waitFor();
    });

    await check('forecast: if the semester changed since the page opened, the forecast asks for a reload and hides the decisions', async page => {
      await mock(page, { seed: 'empty', liveTargetShift: true }); await page.goto(base + forecastUrl);
      await page.getByRole('alert').filter({ hasText: 'The target semester changed since this page was opened. Reload the page to see the new semester.' }).waitFor();
      assert.equal(await page.getByRole('region', { name: 'Subjects table', exact: true }).count(), 0, 'no decisions next to another semester');
    });

    await check('forecast: Refresh recalculates the live forecast', async page => {
      const state = await mock(page, { seed: 'empty' }); await page.goto(base + forecastUrl); await forecastReady(page);
      assert.equal(state.liveReads, 1);
      await page.getByRole('button', { name: 'Refresh' }).click();
      for (let i = 0; i < 50 && state.liveReads < 2; i++) await page.waitForTimeout(100);
      assert.equal(state.liveReads, 2, 'Refresh reads the live forecast again');
    });

    await check('forecast: info icons show a popover on hover and focus, inside the viewport, and Escape closes it', async page => {
      await mock(page, { seed: 'run' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const subjects = page.getByRole('region', { name: 'Subjects table', exact: true });
      const icon = subjects.getByRole('button', { name: 'About Eligible to take' });
      const tip = page.getByRole('tooltip').filter({ hasText: 'Students marked Unverified are excluded from this count' });
      assert.equal(await tip.isVisible(), false, 'hidden until hover');
      await icon.hover(); await tip.waitFor();
      assert.ok((await tip.innerText()).startsWith('Eligible to take'), 'popover has a title');
      assert.equal(await icon.getAttribute('aria-describedby'), await tip.getAttribute('id'));
      const box = await tip.boundingBox(), viewport = page.viewportSize();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width, 'popover stays in the viewport');
      await page.screenshot({ path: shots + 'forecast-info-tip-desktop.png' });
      await page.mouse.move(0, 0); await tip.waitFor({ state: 'hidden' });
      await subjects.getByRole('button', { name: 'About Not taken yet' }).focus();
      const demand = page.getByRole('tooltip').filter({ hasText: 'not passed it or been exempted' }); await demand.waitFor();
      await page.keyboard.press('Escape'); await demand.waitFor({ state: 'hidden' });
      await assertReadable(page, 'info tip');
      await page.locator('tr[data-subject="SECJ1013"]').getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.getByRole('group', { name: 'Show' }).waitFor();
      await dialog.getByRole('button', { name: 'About Student' }).hover();
      await page.getByRole('tooltip').filter({ hasText: 'PORTAL-' }).waitFor();
      await page.screenshot({ path: shots + 'forecast-students-info-tip-desktop.png' });
      await dialog.getByRole('button', { name: 'About Student' }).focus(); // the count cards and their icons moved into the tabs (S4-P004-012)
      await page.keyboard.press('Escape');
      assert.ok(await dialog.isVisible(), 'the first Escape closes only the popover, not the dialog');
    });

    await check('forecast: View students says when student data changed since the page was calculated (S3-P004-032 review)', async page => {
      const state = await mock(page, { seed: 'run' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      state.liveDrift = true; // a student record changed after the table was calculated
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.waitFor();
      await dialog.getByText('Student data changed since this page was calculated. Refresh the page to update the numbers.').waitFor();
      await dialog.getByRole('button', { name: 'Close' }).first().click();
      state.liveDrift = false;
      await page.getByRole('button', { name: 'Refresh' }).click(); await forecastReady(page);
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      await page.getByRole('dialog', { name: 'Students · SECJ1013' }).getByRole('region').first().waitFor();
      assert.equal(await page.getByText(/Student data changed since this page was calculated/).count(), 0, 'no note when the numbers match');
    });

    await check('forecast: View students opens a read-only dialog with filters, search and the saved counts', async page => {
      const state = await mock(page, { seed: 'run' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const lab = page.locator('tr[data-subject="SECJ1013"]'), button = lab.getByRole('button', { name: 'View students for SECJ1013' });
      await button.waitFor();
      assert.deepEqual((await page.getByRole('region', { name: 'Subjects table' }).locator('thead th').allInnerTexts()).map(text => text.trim()).slice(0, 4), ['Subject', 'Not taken yet', 'Eligible to take', 'Decision'], 'the main table hides Uncertain');
      assert.equal((await button.innerText()).trim(), '46', 'the eligible count is the View students button');
      assert.equal(await lab.getByText(/uncertain · View students/).count(), 0, 'no separate uncertain button text');
      await button.click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.waitFor();
      await dialog.getByRole('group', { name: 'Show' }).waitFor();
      // S4-P004-012: the counts sit in the tabs; no separate count cards.
      assert.equal(await dialog.getByLabel('Student counts').count(), 0, 'no count cards');
      assert.deepEqual((await dialog.getByRole('group', { name: 'Show' }).getByRole('button').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()), ['Counted 46', 'Near graduation 4', 'Not counted 8'], 'the 3 uncertain students are part of Not counted');
      assert.equal(await dialog.getByText(/uncertain/i).count(), 0, 'the word uncertain is not shown');
      assert.equal(await dialog.getByText(/recomputed with the current curriculum/).count(), 0, 'no catalogue note when the catalogue is unchanged');
      assert.equal(await dialog.locator('textarea, input[type="checkbox"]').count(), 0, 'read only: no reason form');
      assert.deepEqual(await dialog.getByRole('region', { name: 'Students table' }).locator('thead th').allInnerTexts(), ['Student', 'Status', 'Details']);
      const rows = dialog.getByRole('region', { name: 'Students table' }).locator('tbody tr');
      assert.equal(await rows.count(), 20, 'the list is paged at 20 rows');
      await dialog.getByText('46 students · Page 1 of 3').waitFor();
      assert.equal(await dialog.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Counted\b/ }).getAttribute('aria-pressed'), 'true', 'the list opens on Counted');
      const first = dialog.locator('tr[data-student="A22EC001"]');
      assert.deepEqual(await first.locator('th').evaluate(cell => [...cell.children].map(child => child.textContent.trim())), ['SECJ1013 Student 001', 'A22EC001']);
      assert.equal((await first.locator('.admin-pill').innerText()).trim(), 'Counted');
      await dialog.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Not counted\b/ }).click(); // students 051-054 are not counted
      await dialog.getByLabel('Search students').fill('a22ec9051');
      assert.deepEqual(await rows.locator('th').evaluateAll(cells => cells.map(cell => [...cell.children].map(child => child.textContent.trim()))), [['SECJ1013 Student 051', 'A22EC9051']], 'portal students show their profile matric number, searchable');
      await dialog.getByLabel('Search students').fill('student052@');
      assert.deepEqual(await rows.locator('th').evaluateAll(cells => cells.map(cell => [...cell.children].map(child => child.textContent.trim()))), [['SECJ1013 Student 052', 'student052@graduate.utm.my']], 'no matric number yet: the sign-in email, searchable');
      await dialog.getByLabel('Search students').fill('Student 054');
      assert.equal((await rows.first().locator('.coordinator-subject-code').innerText()).trim(), 'PORTAL-54', 'no known email: the portal reference stays');
      await dialog.getByLabel('Search students').fill(''); await dialog.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Counted\b/ }).click();
      assert.ok((await first.innerText()).includes('Near graduation · 12 credits left'));
      await dialog.getByRole('button', { name: 'Next' }).click(); await dialog.getByText(/Page 2 of 3/).waitFor();
      await dialog.getByRole('button', { name: 'Previous' }).click();
      const filters = dialog.getByRole('group', { name: 'Show' });
      assert.deepEqual((await filters.getByRole('button').allInnerTexts()).map(text => text.replace(/\s+\d+$/, '').trim()), ['Counted', 'Near graduation', 'Not counted'], 'no All or Uncertain option');
      await filters.getByRole('button', { name: 'Near graduation' }).click(); assert.equal(await rows.count(), 4);
      await filters.getByRole('button', { name: /^Not counted\b/ }).click(); assert.equal(await rows.count(), 8);
      const texts = (await rows.allInnerTexts()).join('|');
      assert.equal(await rows.filter({ hasText: 'Unverified' }).count(), 3);
      assert.equal(await rows.filter({ hasText: 'Prerequisite not met' }).filter({ hasText: 'Unverified' }).count(), 0);
      await dialog.screenshot({ path: shots + 'unverified-students.png' });
      for (const label of ['Already passed', 'Prerequisite not met', 'Not offered this semester', 'Passed after a repeat attempt', 'Unverified', 'Eligibility pending verification', 'Academic history incomplete']) assert.ok(texts.includes(label), label);
      await filters.getByRole('button', { name: /^Counted\b/ }).click();
      const search = dialog.getByLabel('Search students');
      await search.fill('a22ec010'); assert.equal(await rows.count(), 1);
      await search.fill('SECJ1013 student 002'); assert.equal(await rows.count(), 1);
      await search.fill('nobody'); await dialog.getByText('No students match these filters.').waitFor();
      await dialog.getByRole('status').getByRole('button', { name: 'Clear filters' }).click(); assert.equal(await rows.count(), 20);
      await page.screenshot({ path: shots + 'forecast-students-dialog-desktop.png' });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      assert.equal(await button.evaluate(element => element === document.activeElement), true, 'Escape returns focus to the View students button');
      await button.click(); await dialog.waitFor();
      const close = dialog.getByRole('button', { name: 'Close' });
      assert.equal(await close.evaluate(element => !!element.closest('.dialog-head') && !element.textContent.trim()), true, 'Close is the X icon in the title row');
      assert.equal(await close.evaluate(element => element === document.activeElement), true, 'the X takes focus when the dialog opens');
      await dialog.getByRole('region', { name: 'Students table' }).evaluate(element => element.closest('dialog').scrollTo(0, 99999));
      assert.ok(await close.isVisible() && (await close.boundingBox()).y < (await dialog.boundingBox()).y + 80, 'the X stays at the top after scrolling');
      await close.click(); await dialog.waitFor({ state: 'detached' });
      assert.equal(await button.evaluate(element => element === document.activeElement), true, 'Close returns focus to the button');
      assert.equal(state.runs.get(1).subjects.find(item => item.subjectCode === 'SECJ1013').supportedEligibleCount, 46, 'viewing students changes nothing');
    });

    await check('forecast: the students dialog shows an error with retry and an empty reasons list', async page => {
      const state = await mock(page, { seed: 'run' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      state.failNext = { status: 503, code: 'FORECASTING_UNAVAILABLE', message: 'Forecasting data is unavailable. Please retry.' };
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.waitFor();
      await dialog.getByRole('alert').getByText('Forecasting data is unavailable. Please retry.').waitFor();
      await dialog.getByRole('button', { name: 'Retry' }).click();
      await dialog.getByRole('region', { name: /students/i }).first().waitFor();
      assert.equal(await dialog.getByText(/Sign-in emails could not be loaded/).count(), 0);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'View students for SECJ1023' }).click();
      const second = page.getByRole('dialog', { name: 'Students · SECJ1023' }); await second.waitFor();
      await second.getByRole('group', { name: 'Show' }).waitFor();
      assert.deepEqual((await second.getByRole('group', { name: 'Show' }).getByRole('button').allInnerTexts()).map(text => text.replace(/\D+/g, '')), ['14', '0', '5'], 'counts in the tabs (S4-P004-012)');
      await second.getByRole('button', { name: 'Close' }).click();
      const listCalls = () => state.requests.filter(r => /\/subjects\/\d+\/students$/.test(r.path)).length, before = listCalls();
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      await page.getByRole('dialog', { name: 'Students · SECJ1013' }).getByRole('group', { name: 'Show' }).waitFor();
      assert.equal(listCalls(), before, 'reopening a subject uses the page cache, no new request');
      await page.getByRole('dialog', { name: 'Students · SECJ1013' }).getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'Refresh' }).click(); await page.getByRole('button', { name: 'View students for SECJ1013' }).waitFor();
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      await page.getByRole('dialog', { name: 'Students · SECJ1013' }).getByRole('group', { name: 'Show' }).waitFor();
      assert.equal(listCalls(), before + 1, 'Refresh clears the cache');
    });

    await check('forecast: students show their portal reference when sign-in emails cannot be loaded', async page => {
      const state = await mock(page, { seed: 'run' }); state.emailsUnavailable = true;
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.getByRole('group', { name: 'Show' }).waitFor();
      await dialog.getByText('Sign-in emails could not be loaded, so portal students without a matric number show their portal reference.').waitFor();
      await dialog.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Not counted\b/ }).click();
      await dialog.getByLabel('Search students').fill('Student 052');
      assert.equal((await dialog.locator('tbody tr').first().locator('.coordinator-subject-code').innerText()).trim(), 'PORTAL-52');
      await dialog.getByLabel('Search students').fill('Student 051');
      assert.equal((await dialog.locator('tbody tr').first().locator('.coordinator-subject-code').innerText()).trim(), 'A22EC9051', 'matric numbers come from the database, not the identity provider');
    });

    for (const width of [320, 375]) await check('mobile: the students dialog fits without page overflow at ' + width, async page => {
      await mock(page, { seed: 'run' }); await page.setViewportSize({ width, height: 800 });
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Students · SECJ1013' }); await dialog.waitFor();
      assert.ok(await noOverflow(page), 'page does not overflow with the dialog open');
      const box = await dialog.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 800, 'dialog inside the viewport');
      const bar = dialog.getByRole('search', { name: 'Filter students' }); const barBox = await bar.boundingBox(); assert.ok(barBox.x >= 0 && barBox.x + barBox.width <= width);
      await dialog.getByLabel('Search students').fill('A22EC01'); assert.ok(await noOverflow(page));
      assert.ok(await dialog.getByRole('button', { name: 'Close' }).isVisible());
      if (width === 375) await page.screenshot({ path: shots + 'forecast-students-dialog-mobile.png' });
      await dialog.getByRole('button', { name: 'Close' }).focus(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
    });

    for (const width of [320, 375]) await check('mobile: the pickers dialog fits without page overflow at ' + width, async page => {
      const state = await mock(page, { seed: 'decided', phase: 'closed' }); state.picks.set(101, pickers); await page.setViewportSize({ width, height: 800 });
      await page.goto(base + forecastUrl); await forecastReady(page);
      assert.ok(await noOverflow(page), 'the Picked column does not overflow the page');
      if (width === 375) await page.screenshot({ path: shots + 'forecast-closed-picked-mobile.png', fullPage: true });
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog', { name: 'Registered · SECJ1013' }); await dialog.waitFor();
      await dialog.getByRole('region', { name: 'Registered students table' }).waitFor();
      assert.ok(await noOverflow(page), 'page does not overflow with the dialog open');
      const box = await dialog.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 800, 'dialog inside the viewport');
      const bar = dialog.getByRole('search', { name: 'Filter registered students' }); const barBox = await bar.boundingBox(); assert.ok(barBox.x >= 0 && barBox.x + barBox.width <= width);
      await dialog.getByLabel('Search students').fill('A22'); assert.ok(await noOverflow(page));
      assert.ok(await dialog.getByRole('button', { name: 'Close' }).isVisible());
      if (width === 375) await page.screenshot({ path: shots + 'forecast-pickers-dialog-mobile.png' });
      await dialog.getByRole('button', { name: 'Close' }).focus(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'detached' });
    });

    for (const width of [320, 375]) await check('mobile: the subjects filter toolbar wraps without horizontal overflow at ' + width, async page => {
      await mock(page, { seed: 'run', manySubjects: true }); await page.setViewportSize({ width, height: 800 });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const bar = page.getByRole('search', { name: 'Filter and sort subjects' }); await bar.waitFor();
      await bar.getByLabel('Search subjects').fill('FILL'); assert.ok(await noOverflow(page));
      await bar.locator('button[aria-haspopup="menu"]').nth(0).click(); await page.getByRole('menu', { name: 'Filter' }).waitFor(); assert.ok(await noOverflow(page), 'open filter menu does not overflow at ' + width);
      const menuBox = await page.getByRole('menu', { name: 'Filter' }).boundingBox(); assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= width, 'menu inside viewport');
      await page.screenshot({ path: shots + 'forecast-subjects-menu-open-mobile-' + width + '.png' });
      const box = await bar.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width);
      if (width === 320) await page.screenshot({ path: shots + 'forecast-subjects-filters-mobile-320.png', fullPage: true });
    });

    await check('imports: the data source toggle is a keyboard-accessible radio group and each mode shows only its own card', async page => {
      await mock(page, { seed: 'system' }); await page.goto(base + '/coordinator/imports' + scoped);
      const group = page.getByRole('group', { name: 'Data source' }); await group.waitFor();
      const radios = group.getByRole('radio');
      assert.deepEqual(await radios.evaluateAll(items => items.map(item => item.closest('label').innerText.split('\n')[0])), ['Students in the system', 'CSV import', 'Both']);
      assert.equal(await group.getByRole('radio', { name: /Students in the system/ }).isChecked(), true, 'default is Students in the system');
      const cards = { system: 'Students in the system', csv: 'CSV import', both: 'Students in the system + CSV import' };
      const shown = async () => { const out = []; for (const [key, name] of Object.entries(cards)) if (await page.getByRole('region', { name, exact: true }).count()) out.push(key); return out; };
      assert.deepEqual(await shown(), ['system']);
      assert.equal(await page.getByRole('region', { name: 'Student data snapshots table' }).count(), 1, 'the accepted imports list is shown in every mode');
      // Keyboard: focus the checked radio and arrow to the next option (native radio group behaviour).
      await group.getByRole('radio', { name: /Students in the system/ }).focus();
      await page.keyboard.press('ArrowRight');
      await page.getByRole('region', { name: 'CSV import', exact: true }).waitFor();
      assert.deepEqual(await shown(), ['csv']); assert.ok(page.url().includes('source=csv'));
      assert.equal(await group.getByRole('radio', { name: /CSV import/ }).evaluate(element => element === document.activeElement), true, 'focus stays on the radio');
      await page.keyboard.press('ArrowRight');
      await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor();
      assert.deepEqual(await shown(), ['both']); assert.ok(page.url().includes('source=both'));
      assert.equal(await page.getByRole('region', { name: 'Student data snapshots table' }).count(), 1);
      // Remembered in the URL: a reload keeps the choice; the scope picker keeps it too.
      await page.reload(); await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor();
      assert.equal(await group.getByRole('radio', { name: /Both/ }).isChecked(), true);
      await page.getByLabel('Learning centre', { exact: true }).selectOption('2');
      await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor(); assert.ok(page.url().includes('source=both'));
      await page.getByLabel('Learning centre', { exact: true }).selectOption('1');
      await page.getByRole('radio', { name: /Students in the system/ }).check();
      assert.deepEqual(await shown(), ['system']); assert.ok(!page.url().includes('source='), 'the default is not written to the URL');
      await page.screenshot({ path: shots + 'imports-toggle-desktop.png', fullPage: true });
    });

    await check('imports: Both builds one combined snapshot with coverage, a source per student, and feeds the forecast', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports' + bothScoped);
      await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor();
      await page.getByText('Combines system students with non-duplicate CSV records.', { exact: false }).waitFor();
      await page.getByRole('button', { name: 'Create combined snapshot' }).click();
      await page.getByText('Enter a short label for this data source.').waitFor();
      assert.equal(state.bodies.length, 0);
      await uploadBoth(page, 'VALIDFILE');
      await page.getByRole('heading', { name: 'Snapshot created' }).waitFor();
      const post = state.bodies.find(item => item.path === '/api/coordinator/forecast-imports/combined-snapshots');
      assert.ok(post.headers['idempotency-key']); assert.ok(post.headers['content-type'].startsWith('multipart/form-data'));
      assert.equal(state.bodies.filter(item => item.path === '/api/coordinator/forecast-imports').length, 0, 'the CSV endpoint is not used');
      const system = page.getByLabel('Snapshot coverage'); assert.match(await system.innerText(), /Students found\s*52/);
      const combined = page.getByLabel('Combined coverage counts'), text = await combined.innerText();
      assert.match(text, /Students in the snapshot\s*59/); assert.match(text, /CSV skipped, already in system\s*2/); assert.match(text, /Possible duplicates\s*1/);
      await page.getByText('A100234, A100777').waitFor();
      await page.getByText('EXT-0042 ~ PORTAL-17').waitFor();
      const table = page.getByRole('region', { name: 'Student data snapshots table' });
      await table.getByText('Combined', { exact: true }).waitFor();
      await page.screenshot({ path: shots + 'imports-combined-desktop.png', fullPage: true });
      await page.getByRole('link', { name: /^View roster for / }).first().click();
      await page.getByRole('heading', { name: 'Combined export', level: 2 }).waitFor();
      await page.getByText('Combined: student-entered records + CSV import.').first().waitFor();
      await page.getByRole('heading', { name: 'Combined coverage' }).waitFor();
      const roster = page.getByRole('region', { name: 'Student roster table' });
      assert.deepEqual(await roster.locator('thead th').allInnerTexts(), ['Name', 'Reference', 'Curriculum', 'Cohort status', 'History', 'Source']);
      assert.ok(await roster.locator('tbody tr').first().innerText().then(value => value.includes('System students')));
      const rosterText = await roster.innerText();
      assert.ok(rosterText.includes('Active') && !rosterText.includes('ACTIVE'), 'cohort status in plain words (S4-P004-010)');
      assert.equal(await page.getByText(/Import #/).count(), 0, 'no internal import number in the detail');
      await page.getByRole('link', { name: '← Back to snapshots' }).click();
      await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor();
      await uploadBoth(page, 'VALIDFILE', 'Again');
      await page.getByText('have not changed since this snapshot').waitFor(); // replay (200)
      assert.equal(state.imports.length, 1);
      await page.getByRole('button', { name: 'Generate forecast' }).first().click();
      await page.getByRole('dialog', { name: 'Generate forecast' }).getByRole('button', { name: 'Generate forecast' }).click();
      await forecastReady(page);
      await page.getByText(/^Updated /).waitFor();
      await page.screenshot({ path: shots + 'forecast-combined-desktop.png', fullPage: true });
    });

    await check('imports: Both with rows to correct shows the report with combined coverage and accepts the valid subset with If-Match', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/imports' + bothScoped);
      await page.getByLabel('Source label', { exact: true }).waitFor();
      await uploadBoth(page, 'BADROWS', 'Needs fixes');
      await page.getByRole('heading', { name: 'Validation report' }).waitFor();
      assert.match(await page.getByLabel('Combined coverage counts').innerText(), /Rejected CSV rows\s*2/);
      await page.getByRole('button', { name: 'Accept valid subset' }).click();
      const dialog = page.getByRole('dialog', { name: 'Accept the valid subset' }); await dialog.waitFor();
      await dialog.getByText('stored as one frozen snapshot').waitFor();
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: 'Accept valid subset' }).click(); await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('status').filter({ hasText: 'combined snapshot "Needs fixes"' }).waitFor();
      await page.getByRole('heading', { name: 'Snapshot created' }).waitFor();
      assert.equal(await page.getByRole('heading', { name: 'Validation report' }).count(), 0);
      assert.equal(state.bodies.find(item => item.path.endsWith('subset-acceptances')).headers['if-match'], '"sha256:rev1"');
      assert.equal(state.imports[0].source, 'COMBINED');
      // A rejected file is reported without a subset action.
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await uploadBoth(page, 'REJECTME', 'Bad file');
      await page.getByText('File rejected').first().waitFor();
      assert.equal(await page.getByRole('button', { name: 'Accept valid subset' }).count(), 0);
    });

    for (const width of [320, 375]) await check('mobile: the toggle and the combined flow have no horizontal overflow at ' + width, async page => {
      await mock(page, { seed: 'system' }); await page.setViewportSize({ width, height: 800 });
      await page.goto(base + '/coordinator/imports' + bothScoped); await page.getByRole('region', { name: 'Students in the system + CSV import', exact: true }).waitFor();
      assert.ok(await noOverflow(page));
      const group = page.getByRole('group', { name: 'Data source' });
      for (const radio of await group.getByRole('radio').all()) { const box = await radio.locator('xpath=..').boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.height >= 44); }
      await uploadBoth(page, 'VALIDFILE'); await page.getByRole('heading', { name: 'Snapshot created' }).waitFor();
      assert.ok(await noOverflow(page));
      if (width === 375) await page.screenshot({ path: shots + 'imports-combined-mobile.png', fullPage: true });
      await page.getByRole('button', { name: 'Dismiss' }).click();
      await uploadBoth(page, 'BADROWS', 'Needs fixes'); await page.getByRole('heading', { name: 'Validation report' }).waitFor();
      assert.ok(await noOverflow(page));
      if (width === 375) await page.screenshot({ path: shots + 'imports-combined-report-mobile.png', fullPage: true });
    });

    await check('curriculum & subjects: menu, in-scope curricula, shared subject fields locked, category still editable (S3-P004-041)', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator');
      await page.getByRole('navigation', { name: 'Coordinator navigation' }).getByRole('link', { name: 'Curriculum & Subjects', exact: true }).waitFor();
      await page.screenshot({ path: shots + 'overview-desktop.png', fullPage: true });
      await page.getByRole('navigation', { name: 'Coordinator navigation' }).getByRole('link', { name: 'Curriculum & Subjects', exact: true }).click();
      await page.waitForURL('**/coordinator/curriculum');
      const picker = page.getByLabel('Curriculum', { exact: true }); await picker.waitFor();
      await picker.selectOption('5'); await page.getByRole('button', { name: 'Edit subject DEMO101', exact: true }).waitFor();
      await page.screenshot({ path: shots + 'curriculum-desktop.png', fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: shots + 'curriculum-mobile.png', fullPage: true });
      await page.goto(base + '/coordinator'); await page.waitForLoadState('networkidle'); await page.screenshot({ path: shots + 'overview-mobile.png', fullPage: true });
      await page.setViewportSize({ width: 1440, height: 960 }); await page.goto(base + '/coordinator/curriculum'); await picker.waitFor();
      await picker.locator('option', { hasText: 'DEMO' }).waitFor({ state: 'attached' }); // the curricula load after the select appears
      assert.deepEqual(await picker.locator('option').allInnerTexts(), ['Select an existing curriculum', 'DEMO — Fictional programme · V1']);
      await picker.selectOption('5');
      await page.getByRole('button', { name: 'Edit subject DEMO101', exact: true }).click();
      const code = page.getByLabel('Subject code', { exact: true });
      assert.equal(await code.evaluate(el => el.readOnly), true);
      assert.equal(await page.getByLabel('Credit hours', { exact: true }).evaluate(el => el.readOnly), true);
      assert.equal(await page.getByLabel('No weekend class (Project / Industrial Training)', { exact: true }).isDisabled(), true, 'no-class toggle locks on shared subject outside scope (S4-P004-028)');
      await page.getByText('Also used by OTHER. Ask its coordinator or the admin.', { exact: true }).waitFor();
      // S4-P004-010: plain labels, no use-case codes; the review is a dialog.
      await page.getByRole('heading', { name: 'Edit subject', exact: true }).waitFor();
      assert.equal(await page.getByText(/UC\d\d/).count(), 0, 'no use-case codes');
      await page.getByLabel('Category', { exact: true }).selectOption('ELECTIVE');
      // Review: the list also offers the curriculum's requirement groups (free-text categories on the server).
      const categoryOptions = await page.getByLabel('Category', { exact: true }).locator('option').allInnerTexts();
      assert.ok(categoryOptions.includes('Elective E1') && categoryOptions.includes('Core'), JSON.stringify(categoryOptions));
      await page.getByLabel('I understand that code, name and credit changes affect every curriculum using this subject.').check();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const review = page.getByRole('dialog', { name: 'Save subject' });
      await review.getByLabel('Reason (recorded in the audit log)', { exact: true }).fill('Department decision.');
      await review.getByRole('button', { name: 'Save', exact: true }).click(); await page.getByRole('status').filter({ hasText: 'Subject DEMO101 updated. It is highlighted in the subject list.' }).waitFor();
      await review.waitFor({ state: 'detached' });
      assert.deepEqual({ code: state.curriculumBodies.at(-1).code, category: state.curriculumBodies.at(-1).category, reason: state.curriculumBodies.at(-1).reason }, { code: 'DEMO101', category: 'ELECTIVE', reason: 'Department decision.' });
      await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
      const subjects = page.getByRole('region', { name: 'Curriculum subjects' });
      assert.deepEqual(await subjects.locator('thead th').allInnerTexts().then(list => list.map(text => text.trim()).filter(Boolean).slice(1)), ['Code', 'Name', 'Credits', 'Category', 'Type', 'Semesters', 'Actions']);
      const demo102 = subjects.locator('tr', { hasText: 'DEMO102' });
      assert.match(await demo102.innerText(), /Core[\s\S]*Compulsory[\s\S]*Normal/);
      assert.ok(!(await subjects.innerText()).includes('CORE') && !(await subjects.innerText()).includes('NORMAL'), 'no raw codes in the table');
      await page.getByRole('button', { name: 'Edit subject DEMO102', exact: true }).click();
      assert.equal(await page.getByLabel('Subject code', { exact: true }).evaluate(el => el.readOnly), false, 'a subject only this programme uses stays editable');
      const noClassCheckbox = page.getByLabel('No weekend class (Project / Industrial Training)', { exact: true });
      assert.equal(await noClassCheckbox.isDisabled(), false, 'no-class toggle is editable on own subject (S4-P004-028)');
      await noClassCheckbox.check();
      await page.getByLabel('I understand that code, name and credit changes affect every curriculum using this subject.').check();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const review2 = page.getByRole('dialog', { name: 'Save subject' });
      await review2.getByText('no weekend class', { exact: false }).waitFor();
      await review2.getByLabel('Reason (recorded in the audit log)', { exact: true }).fill('Project subject.');
      await review2.getByRole('button', { name: 'Save', exact: true }).click();
      await review2.waitFor({ state: 'detached' });
      assert.equal(state.curriculumBodies.at(-1).hasScheduledClass, false, 'Curriculum save sends hasScheduledClass: false');
    });
    await check('curriculum & subjects: leaving unsaved changes asks in the page, not a browser popup (S4-P004-010)', async page => {
      await mock(page); await page.goto(base + '/coordinator/curriculum');
      await page.getByLabel('Curriculum', { exact: true }).selectOption('5');
      await page.getByRole('button', { name: 'Edit subject DEMO102', exact: true }).click();
      await page.getByLabel('Subject name', { exact: true }).fill('Changed name');
      await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
      const discard = page.getByRole('dialog', { name: 'Discard changes?' }); await discard.waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Keep editing', 'the safe choice has focus (S4-P004-012)');
      await discard.getByRole('button', { name: 'Keep editing', exact: true }).click(); await discard.waitFor({ state: 'detached' });
      assert.equal(await page.getByLabel('Subject name', { exact: true }).inputValue(), 'Changed name', 'the draft is kept');
      await page.getByRole('tab', { name: 'Subjects', exact: true }).click();
      await discard.getByRole('button', { name: 'Discard', exact: true }).click();
      await page.getByRole('region', { name: 'Curriculum subjects' }).waitFor();
      assert.equal(await page.getByRole('tab', { name: 'Subjects', exact: true }).getAttribute('aria-selected'), 'true');
      await page.getByRole('button', { name: 'Remove subject DEMO102', exact: true }).click();
      const remove = page.getByRole('dialog', { name: 'Remove subject' }); await remove.waitFor();
      const box = await remove.boundingBox(); assert.ok(box.y >= 0 && box.y + box.height <= 960, 'the review is on screen');
      await remove.getByRole('button', { name: 'Back', exact: true }).click(); await remove.waitFor({ state: 'detached' });
    });
    await check('overview: a status card per assigned programme and centre, with a Decide link (S4-P004-011)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + '/coordinator');
      const cards = page.getByRole('list', { name: 'Your programmes' }).locator(':scope > li');
      await cards.first().locator('.coordinator-state').waitFor();
      assert.equal(await cards.count(), 3);
      const first = (await cards.first().innerText()).replace(/\s+/g, ' ');
      assert.match(first, /SECJ · KL/); assert.match(first, /Open until .+ 2 pending 2 approved 1 not offered/);
      assert.match(await cards.first().getByRole('link', { name: 'Decide SECJ · KL', exact: true }).getAttribute('href'), /\/coordinator\/forecasts\?programmeId=5&learningCentreId=1$/);
      assert.equal(await page.getByText('Open workspace').count(), 0, 'no launcher cards');
      assert.equal(await page.getByText(/never changes them/).count(), 0, 'no footnote');
      await page.screenshot({ path: shots + 'overview-desktop.png', fullPage: true });
      await cards.first().getByRole('link', { name: 'Decide SECJ · KL', exact: true }).click();
      await page.waitForURL('**/coordinator/forecasts?programmeId=5&learningCentreId=1'); await forecastReady(page);
    });
    await check('overview: no counts when the server forecasts another semester (S4-P004-011 review)', async page => {
      await mock(page, { seed: 'decided', liveTargetShift: true }); await page.goto(base + '/coordinator');
      const cards = page.getByRole('list', { name: 'Your programmes' }).locator(':scope > li');
      await cards.first().getByText('The semester changed. Open Decide to see it.', { exact: true }).waitFor();
      assert.equal(await page.locator('.coordinator-state').count(), 0, 'no counts mixed across semesters');
    });
    await check('overview: a closed scope says View instead of Decide (S4-P004-012)', async page => {
      await mock(page, { seed: 'decided', phase: 'closed' }); await page.goto(base + '/coordinator');
      const cards = page.getByRole('list', { name: 'Your programmes' }).locator(':scope > li');
      await cards.first().getByRole('link', { name: 'View SECJ · KL', exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: /^Decide / }).count(), 0);
    });
    await check('coordinator.css: colours come from tokens (S4-P004-013)', async () => {
      const text = await readFile(new URL('../../apps/web/src/features/coordinator/coordinator.css', import.meta.url), 'utf8');
      const start = text.indexOf('/* coordinator colour tokens */'), end = text.indexOf('/* end coordinator colour tokens */');
      assert.ok(start >= 0 && end > start, 'one token block');
      const outside = (text.slice(0, start) + text.slice(end)).match(/#[0-9a-fA-F]{3,8}/g)?.filter(hex => !/^#fff(fff)?$/i.test(hex)) ?? [];
      assert.deepEqual(outside, [], 'hard-coded colours outside the token block');
    });
    await check('overview: no assignment says how to get one (S4-P004-011)', async page => {
      await mock(page, { noAssignments: true }); await page.goto(base + '/coordinator');
      await page.getByText('You are not assigned to any programme and learning centre yet. Ask a system administrator to assign you in Coordinators.', { exact: true }).waitFor();
    });
    await check('curriculum & subjects: a coordinator with no assignment is told how to get one (S3-P004-041)', async page => {
      await mock(page, { noAssignments: true }); await page.goto(base + '/coordinator/curriculum');
      await page.getByText('You are not assigned to any programme yet. Ask a system administrator to assign you in Coordinators.', { exact: true }).waitFor();
    });
    await check('a service error shows a retryable alert', async page => {
      const state = await mock(page, { seed: 'run' }); state.failNext = { status: 503, code: 'FORECASTING_UNAVAILABLE', message: 'Forecasting data is unavailable. Please retry.' };
      await page.goto(base + '/coordinator/forecasts' + scoped);
      await page.getByRole('alert').filter({ hasText: 'Forecasting data is unavailable. Please retry.' }).waitFor();
      await page.getByRole('button', { name: 'Retry', exact: true }).click();
      await forecastReady(page);
    });

    for (const width of [320, 375]) await check('mobile: imports and the forecast decisions screen have no horizontal overflow at ' + width, async page => {
      await mock(page, { seed: 'run' }); await page.setViewportSize({ width, height: 800 });
      await page.goto(base + '/coordinator/imports' + scoped); await page.getByRole('region', { name: 'Students in the system', exact: true }).waitFor();
      assert.ok(await noOverflow(page));
      if (width === 320) await page.screenshot({ path: shots + 'imports-toggle-mobile-320.png', fullPage: true });
      await page.getByRole('button', { name: 'Create snapshot' }).click(); await page.getByRole('heading', { name: 'Snapshot created' }).waitFor();
      assert.ok(await noOverflow(page));
      if (width === 375) await page.screenshot({ path: shots + 'imports-system-mobile.png', fullPage: true });
      assert.equal(await page.getByText(/Import #/).count(), 0, 'no internal import number in the result card (S4-P004-010)');
      // S4-P004-010: snapshots are cards on phones with labelled actions.
      const snapshots = page.getByRole('region', { name: 'Student data snapshots table' });
      assert.ok(await snapshots.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'no sideways scroll in the snapshots table');
      const del = snapshots.getByRole('button', { name: /^Delete snapshot / }).first(), delBox = await del.boundingBox();
      assert.ok(delBox.x >= 0 && delBox.x + delBox.width <= width, 'Delete is on screen');
      assert.equal((await del.innerText()).trim(), 'Delete', 'actions have a visible label on phones');
      await page.goto(base + '/coordinator/imports' + csvScoped); await page.getByRole('region', { name: 'CSV import', exact: true }).waitFor();
      await upload(page, 'BADROWS', 'Needs fixes'); await page.getByRole('heading', { name: 'Validation report' }).waitFor();
      assert.ok(await noOverflow(page));
      if (width === 375) await page.screenshot({ path: shots + 'imports-report-mobile.png', fullPage: true });
      await page.getByRole('button', { name: 'Accept valid subset' }).click();
      const subset = page.getByRole('dialog', { name: 'Accept the valid subset' }); await subset.waitFor();
      const box = await subset.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= 800);
      assert.ok(await noOverflow(page));
      await page.keyboard.press('Escape');
      await page.goto(base + forecastUrl); await forecastReady(page);
      assert.ok(await noOverflow(page));
      // S4-P004-009: on phones each subject is a card; the counts and the decision fit without sideways scrolling.
      const table = page.getByRole('region', { name: 'Subjects table', exact: true });
      assert.ok(await table.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'no sideways scroll inside the table');
      if (width === 375) await page.screenshot({ path: shots + 'forecast-mobile.png', fullPage: true });
      // S4-P004-013: Filter and Sort share one short row on phones; Sort shows just its value (the name keeps "Sort").
      const bar = page.getByRole('search', { name: 'Filter and sort subjects' }), menus = bar.locator('button[aria-haspopup="menu"]');
      const [filterBox, sortBox] = [await menus.nth(0).boundingBox(), await menus.nth(1).boundingBox()];
      assert.ok(Math.abs(filterBox.y - sortBox.y) < 2, 'Filter and Sort on one row: ' + JSON.stringify([filterBox, sortBox]));
      assert.equal(await menus.nth(1).evaluate(element => [...element.querySelectorAll('span')].filter(span => span.offsetWidth > 1 && !span.querySelector('span')).map(span => span.textContent).join('')), 'Eligible to take');
      await bar.getByRole('button', { name: 'Sort: Eligible to take' }).waitFor();
      const row = page.locator('tr[data-subject="SECJ1013"]');
      for (const control of [row.getByRole('button', { name: 'View students for SECJ1013' }), decision(page, 'SECJ1013').getByRole('button', { name: 'Not offered', exact: true })]) {
        const box = await control.boundingBox(); assert.ok(box && box.x >= 0 && box.x + box.width <= width, 'inside the viewport');
        assert.ok(box.height >= 40, 'a comfortable touch target');
      }
      await row.getByText('Eligible', { exact: true }).waitFor();
      await pickAction(page, 'SECJ1013', 'Approved'); await waitDecision(page, 'SECJ1013', 'Approved');
      assert.ok(await noOverflow(page));
    }, width);

    const noAssignmentText = 'You are not assigned to any programme and learning centre yet. Ask a system administrator to assign you in Coordinators.';
    const noSemesterText = 'No current semester is set. Ask a system administrator to set it in Semesters.';
    for (const [path, heading, shot] of [['/coordinator/imports', 'Data Imports', 'imports'], ['/coordinator/forecasts', 'Subjects Offered', 'forecasts']]) {
      await check(`${shot}: a coordinator without assignments sees the empty state and no actions`, async page => {
        const state = await mock(page, { noAssignments: true }); await page.goto(base + path);
        await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
        await page.getByRole('status').filter({ hasText: noAssignmentText }).waitFor();
        assert.deepEqual(await page.getByLabel('Programme', { exact: true }).locator('option').allInnerTexts(), ['Select a programme']);
        assert.equal(await page.getByLabel('Learning centre', { exact: true }).isDisabled(), true);
        assert.equal(await page.getByRole('button', { name: /Upload and validate|Create combined snapshot|Generate forecast/ }).count(), 0);
        assert.ok(!state.requests.some(request => request.path.startsWith('/api/coordinator/forecast-imports') || request.path.includes('forecast-runs') || request.path.includes('offering-decisions')), 'no scoped request without a scope');
        assert.equal(await page.getByText('Choose a scope', { exact: true }).count(), 0, 'no misleading scope prompt');
        assert.equal(await page.getByText(/Select a programme and a learning centre to/).count(), 0);
        await page.screenshot({ path: shots + `${shot}-no-assignments-desktop.png`, fullPage: true });
      });
      await check(`${shot}: no current semester shows the administrator hint and does not crash`, async page => {
        await mock(page, { noCurrentSemester: true }); await page.goto(base + path + scoped);
        await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
        await page.getByRole('status').filter({ hasText: noSemesterText }).waitFor();
        assert.equal(await page.getByRole('status').filter({ hasText: noAssignmentText }).count(), 0);
        assert.equal(await page.locator('output.coordinator-readonly-value').innerText(), 'Not configured');
        assert.equal(await page.getByText(/Select a programme and a learning centre to/).count(), 0, 'no misleading scope prompt without a semester');
        await page.screenshot({ path: shots + `${shot}-no-current-semester-desktop.png`, fullPage: true });
      });
      await check(`${shot}: no next Normal semester says so instead of asking for a scope`, async page => {
        await mock(page, { noTargetSemester: true }); await page.goto(base + path + scoped);
        await page.getByRole('status').filter({ hasText: 'No next Normal semester is configured yet. Ask a system administrator to add it in Semesters.' }).waitFor();
        assert.equal(await page.getByText(/Select a programme and a learning centre to/).count(), 0);
      });
    }


    const historyReady = page => page.getByRole('region', { name: 'Offering history table', exact: true }).waitFor();
    const historyCodes = page => page.locator('[aria-label="Offering history table"] tbody tr').evaluateAll(rows => rows.map(row => row.dataset.subject));
    await check('history: the menu link opens the page; approved shows its count, removed shows a dash; View students lists names and matric numbers', async page => {
      const state = await mock(page, { history: true }); await page.goto(base + '/coordinator');
      await page.getByRole('navigation', { name: 'Coordinator navigation' }).first().getByRole('link', { name: 'Offering History', exact: true }).click();
      await page.getByRole('heading', { name: 'Offering History', exact: true }).first().waitFor();
      await page.getByText('Past decisions and registrations.', { exact: true }).waitFor();
      assert.ok(page.url().endsWith('/coordinator/history'));
      await historyReady(page);
      assert.deepEqual(await page.getByLabel('Semester', { exact: true }).locator('option').allInnerTexts(), ['2026/2027 · Semester 1', '2025/2026 · Semester 3']);
      assert.deepEqual(await historyCodes(page), ['SECJ1013', 'SECJ1023', 'SECJ2203']);
      const rows = page.locator('[aria-label="Offering history table"] tbody tr');
      assert.match(await rows.nth(0).innerText(), /Approved · Group 1\s+3/);
      assert.equal((await rows.nth(0).getByRole('button', { name: 'View students for SECJ1013' }).innerText()).trim(), '3', 'the count is the button (S4-P004-010)');
      assert.match(await rows.nth(1).innerText(), /Not offered\s+—/);
      assert.equal(await page.getByText(/^Read only/).count(), 0, 'no explanation line');
      assert.equal(await rows.nth(1).getByRole('button').count(), 0, 'no View students for a removed subject');
      assert.match(await rows.nth(2).innerText(), /Offered\s+0/);
      assert.equal(await rows.nth(2).getByRole('button').count(), 0);
      assert.equal(await page.getByRole('group', { name: /^Decision for / }).count(), 0, 'read only');
      await openAudit(page);
      await page.getByRole('region', { name: 'Audit history table' }).getByText('Group 2 → Group 1', { exact: true }).waitFor();
      // S4-P004-011: the shared toolbar filters by decision and searches.
      const bar = page.getByRole('search', { name: 'Filter offering history' });
      await bar.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'Not offered', exact: true }).click();
      assert.deepEqual(await historyCodes(page), ['SECJ1023']);
      await bar.getByRole('group', { name: 'Decision' }).getByRole('button', { name: 'All', exact: true }).click();
      await bar.getByLabel('Search subjects').fill('2203'); assert.deepEqual(await historyCodes(page), ['SECJ2203']);
      await bar.getByLabel('Search subjects').fill('');
      await page.getByRole('button', { name: 'View students for SECJ1013' }).click();
      const dialog = page.getByRole('dialog'); await dialog.waitFor();
      await dialog.getByText('Aisyah binti Ahmad').waitFor(); await dialog.getByText('A22EC0051').waitFor(); await dialog.getByText('Chong Wei').waitFor();
      const asked = state.requests.find(request => request.path.endsWith('/offering-decisions/101/pickers'));
      assert.ok(asked && asked.search.includes('targetSemesterId=1'), 'pickers are requested for the chosen semester');
      await page.keyboard.press('Escape');
    });

    await check('history: switching the learning centre or semester reloads for the new scope', async page => {
      const state = await mock(page, { history: true }); await page.goto(base + '/coordinator/history'); await historyReady(page);
      assert.deepEqual(await historyCodes(page), ['SECJ1013', 'SECJ1023', 'SECJ2203']);
      await page.getByLabel('Learning centre', { exact: true }).selectOption('2');
      await page.locator('[aria-label="Offering history table"] tbody tr[data-subject="SCSJ1013"]').waitFor();
      assert.deepEqual(await historyCodes(page), ['SCSJ1013']);
      assert.ok(state.requests.some(request => request.path.endsWith('/offering-decisions') && request.search.includes('learningCentreId=2') && request.search.includes('targetSemesterId=1')));
      await page.getByLabel('Semester', { exact: true }).selectOption('4');
      await page.getByText('No offering decisions were recorded for this programme, learning centre and semester.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('region', { name: 'Offering history table' }).count(), 0);
    });

    await check('history: no closed semester shows the empty state and sends no decisions request', async page => {
      const state = await mock(page); await page.goto(base + '/coordinator/history');
      await page.getByRole('heading', { name: 'Offering History', exact: true }).first().waitFor();
      await page.getByText('No semester has closed subject selection yet.', { exact: true }).waitFor();
      assert.ok(!state.requests.some(request => request.path.includes('offering-decisions')), 'no decisions request');
    });

    await check('history: a coordinator without assignments sees the not-assigned message and no decisions request', async page => {
      const state = await mock(page, { noAssignments: true, history: true }); await page.goto(base + '/coordinator/history');
      await page.getByRole('heading', { name: 'Offering History', exact: true }).first().waitFor();
      await page.getByRole('status').filter({ hasText: 'You are not assigned to any programme and learning centre yet.' }).waitFor();
      assert.ok(!state.requests.some(request => request.path.includes('offering-decisions')), 'no decisions request');
    });

    await check('history: a failed decisions request shows an alert and Try again recovers', async page => {
      const state = await mock(page, { history: true }); await page.goto(base + '/coordinator/history'); await historyReady(page);
      state.failNext = { status: 503, code: 'FORECASTING_UNAVAILABLE', message: 'Forecasting data is unavailable. Please retry.' };
      await page.getByLabel('Learning centre', { exact: true }).selectOption('2');
      await page.getByRole('alert').filter({ hasText: 'Forecasting data is unavailable. Please retry.' }).waitFor();
      await page.getByRole('button', { name: 'Try again', exact: true }).click();
      await page.locator('[aria-label="Offering history table"] tbody tr[data-subject="SCSJ1013"]').waitFor();
    });

    for (const width of [1440, 375]) await check('history: no horizontal overflow at ' + width, async page => {
      await mock(page, { history: true });
      await page.goto(base + '/coordinator/history'); await historyReady(page);
      assert.ok(await noOverflow(page));
      // S4-P004-010: cards on phones; the decision and the picks button are on screen without sideways scrolling.
      const table = page.getByRole('region', { name: 'Offering history table', exact: true });
      assert.ok(await table.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'no sideways scroll inside the table');
      const button = page.getByRole('button', { name: 'View students for SECJ1013' }), box = await button.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width);
      if (width === 375) await page.locator('tr[data-subject="SECJ1013"]').getByText('Registered by', { exact: true }).waitFor();
      await page.screenshot({ path: shots + `history-${width}.png`, fullPage: true });
    }, width);

    // Student Picks (S4-P004-015): every student of the scope with their picks for the target semester; read-only.
    const picksUrl = '/coordinator/student-picks' + scoped;
    const pickRows = page => page.getByRole('region', { name: 'Student registrations table' }).locator('tbody tr[data-student]');
    const pickNames = page => pickRows(page).evaluateAll(rows => rows.map(row => row.querySelector('th strong').textContent));
    await check('student picks: lists every student with their picks, including students with none (S4-P004-015)', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + picksUrl);
      await page.getByRole('heading', { name: 'Student Registrations', level: 1 }).waitFor();
      await pickRows(page).first().waitFor();
      assert.equal(await pickRows(page).count(), 12);
      const alya = pickRows(page).filter({ hasText: 'DEMO Alya Rahim' });
      assert.deepEqual(await alya.locator('.coordinator-pick-chip').allInnerTexts(), ['SECJ1013 · G1', 'SECJ2203 · G2']);
      assert.match((await alya.innerText()).replace(/\s+/g, ' '), /DEMO0001.*2 \/ 5.*6 \/ 15/);
      await pickRows(page).filter({ hasText: 'DEMO Ben Osei' }).getByText('Not registered', { exact: true }).waitFor();
      const state2 = page.locator('.coordinator-forecast-state');
      assert.match((await state2.innerText()).replace(/\s+/g, ' '), /Open.*Max 5 subjects.*Max 15 credits/);
      // Over the (lowered) limits: red numbers that say so to screen readers.
      const chen = pickRows(page).filter({ hasText: 'DEMO Chen Lia' });
      assert.equal(await chen.locator('.coordinator-picks-count.is-over').count(), 2);
      assert.match(await chen.innerText(), /over limit/i);
      assert.equal(state.requests.filter(r => r.method !== 'GET').length, 0, 'read-only');
      await page.screenshot({ path: shots + 'student-picks-desktop.png', fullPage: true });
    });
    await check('student picks: tabs, search and sort use the shared toolbar (S4-P004-015)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      const bar = page.getByRole('search', { name: 'Filter student registrations' });
      const show = bar.getByRole('group', { name: 'Show' });
      assert.deepEqual((await show.getByRole('button').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()), ['All 12', 'Registered 9', 'Not registered 3']);
      await show.getByRole('button', { name: /^Not registered/ }).click();
      assert.deepEqual(await pickNames(page), ['DEMO Ben Osei', 'DEMO Farah Idris', 'DEMO Kofi Mensah']);
      await show.getByRole('button', { name: /^All/ }).click();
      await bar.getByLabel('Search students').fill('SECD2523');
      assert.deepEqual(await pickNames(page), ['DEMO Chen Lia', 'DEMO Devi Nair', 'DEMO Hana Sato']);
      await bar.getByLabel('Search students').fill('demo0011');
      assert.deepEqual(await pickNames(page), ['DEMO Kofi Mensah']);
      await bar.getByLabel('Search students').fill('');
      await bar.getByRole('button', { name: /^Sort:/ }).click();
      await page.getByRole('menuitemradio', { name: 'Credits', exact: true }).click();
      assert.equal((await pickNames(page))[0], 'DEMO Chen Lia', 'most credits first');
      await bar.getByLabel('Search students').fill('zzz');
      await page.getByText('No students match these filters.').waitFor();
    });
    await check('student picks: a row expands to subject names, credits and email (S4-P004-015)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      const toggle = page.getByRole('button', { name: 'Show subjects for DEMO Alya Rahim', exact: true });
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
      await toggle.click();
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      const detail = page.locator('#' + await toggle.getAttribute('aria-controls'));
      await detail.getByText('Programming Technique I', { exact: true }).waitFor();
      await detail.getByText('Software Engineering', { exact: true }).waitFor();
      await detail.getByText('demo1@student.example', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Show subjects for DEMO Ben Osei' }).count(), 0, 'nothing to expand without picks');
      await page.screenshot({ path: shots + 'student-picks-expanded-desktop.png', fullPage: true });
    });
    await check('student picks: no emails when the lookup fails, and no limits when none are set (S4-P004-015)', async page => {
      await mock(page, { seed: 'decided', phase: 'open', emailsUnavailable: true, noLimits: true }); await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      await page.getByRole('button', { name: 'Show subjects for DEMO Alya Rahim', exact: true }).click();
      assert.equal(await page.getByText('demo1@student.example').count(), 0);
      assert.match((await pickRows(page).filter({ hasText: 'DEMO Alya Rahim' }).innerText()).replace(/\s+/g, ' '), /DEMO0001 SECJ1013 · G1 SECJ2203 · G2 2 6 ?$/);
      assert.equal(await page.getByText(/Max \d+ subjects/).count(), 0);
      assert.equal(await page.locator('.coordinator-picks-count.is-over').count(), 0);
    });
    await check('student picks: 25 per page; a filter goes back to page 1 (S4-P004-015)', async page => {
      const pickRoster = Array.from({ length: 30 }, (_, index) => ({ studentId: 100 + index, studentName: 'DEMO Student ' + String(index + 1).padStart(2, '0'), matricNo: 'DEMO9' + String(index).padStart(3, '0'), email: null, picks: index % 3 ? [101] : [] }));
      await mock(page, { seed: 'decided', phase: 'open', pickRoster }); await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      assert.equal(await pickRows(page).count(), 25);
      await page.getByText('30 students · Page 1 of 2', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Next page' }).click();
      assert.deepEqual(await pickNames(page), ['DEMO Student 26', 'DEMO Student 27', 'DEMO Student 28', 'DEMO Student 29', 'DEMO Student 30']);
      const bar = page.getByRole('search', { name: 'Filter student registrations' });
      await bar.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Registered/ }).click();
      assert.equal(await pickRows(page).count(), 20, 'back to page 1 with the 20 picked students');
      assert.equal(await page.getByText(/Page \d+ of/).count(), 0, 'one page');
    });
    await check('student picks: no assignment says how to get one (S4-P004-015)', async page => {
      await mock(page, { noAssignments: true }); await page.goto(base + '/coordinator/student-picks');
      await page.getByText('You are not assigned to any programme and learning centre yet.', { exact: false }).first().waitFor();
    });
    for (const width of [320, 375]) await check('student picks: phone cards without sideways scroll at ' + width + ' (S4-P004-015)', async page => {
      await mock(page, { seed: 'decided', phase: 'open' }); await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      assert.ok(await noOverflow(page));
      const table = page.getByRole('region', { name: 'Student registrations table' });
      assert.ok(await table.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'no sideways scroll inside the table');
      await page.getByRole('button', { name: 'Show subjects for DEMO Alya Rahim', exact: true }).click();
      assert.ok(await noOverflow(page));
      // Review fix: the opened detail row keeps its own style whatever its position.
      assert.equal(await page.locator('tr.coordinator-picks-detail').evaluate(row => getComputedStyle(row).display), 'block');
      // The opened subject list uses the card's full width.
      const card = await pickRows(page).first().boundingBox(), list = await page.locator('.coordinator-picks-detail ul').boundingBox();
      assert.ok(list.width >= card.width * 0.8, 'detail list width ' + list.width + ' of ' + card.width);
      if (width === 375) await page.screenshot({ path: shots + 'student-picks-mobile.png', fullPage: true });
    }, width);
    await check('offering groups: portal menu keyboard nav, group summary tiles, Core/Elective pills, Sort: Group, and Not set banner (S4-P004-027)', async page => {
      const state = await mock(page, { seed: 'import' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      const summary = page.getByRole('region', { name: 'Group summary', exact: true });
      await summary.waitFor();
      // Before any subject is grouped, numbered tiles are muted and empty.
      assert.equal(await summary.locator('[data-group-tile="1"].is-muted').count(), 1);
      assert.equal(await summary.locator('[data-group-tile="2"].is-muted').count(), 1);
      assert.equal(await summary.locator('[data-group-tile="3"].is-muted').count(), 1);
      assert.equal(await summary.locator('[data-group-tile="NONE"]').count(), 0);
      assert.equal(await page.locator('.coordinator-not-set-banner').count(), 0, 'no Not set banner when none are approved without a group');

      // Core / Elective pills on rows.
      assert.equal((await page.locator('tr[data-subject="SECJ1013"] .coordinator-subject-meta .admin-pill').first().innerText()).trim(), 'Core');
      assert.equal((await page.locator('tr[data-subject="SECD2523"] .coordinator-subject-meta .admin-pill').first().innerText()).trim(), 'Elective');

      // Portal menu opens outside .admin-table-scroll, supports ArrowDown / Escape / Enter keyboard nav.
      const trigger = decision(page, 'SECJ1013').locator('button.is-approved');
      await trigger.click();
      const menu = page.getByRole('menu', { name: 'Choose group for SECJ1013', exact: true });
      await menu.waitFor();
      assert.deepEqual(await menu.getByRole('menuitemradio').allInnerTexts(), ['Group 1', 'Group 2', 'Group 3']);
      assert.equal(await menu.evaluate(el => el.closest('.admin-table-scroll') === null), true, 'menu is portalled outside the scroll container');
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Escape returns focus to trigger');

      // Open again and choose Group 1 with keyboard (first item is Group 1, Enter selects it).
      await trigger.click();
      await menu.waitFor();
      await page.keyboard.press('Enter');
      await page.getByText('SECJ1013 approved (Group 1).').waitFor();
      // Group 1 has 1 core, 0 elective -> Needs an elective.
      assert.equal(await decision(page, 'SECJ1013').locator('button.is-approved').getAttribute('data-offering-group'), '1');
      await summary.locator('[data-group-tile="1"].is-warning').getByText('Needs an elective', { exact: true }).waitFor();

      // Approve SECD2523 (Elective) into Group 1 -> Group 1 becomes healthy (2 subjects, 1 core, 1 elective).
      await pickAction(page, 'SECD2523', 'Approved', 'Group 1');
      await page.getByText('SECD2523 approved (Group 1).').waitFor();
      // The approval notice can appear before the refreshed decisions reach the summary.
      await summary.locator('[data-group-tile="1"].is-ok').waitFor();

      await pickAction(page, 'SCSJ1013', 'Approved', 'Group 3');
      await page.getByText('SCSJ1013 approved (Group 3).').waitFor();

      // Approve SECJ1023 (Core) into Group 2 via keyboard ArrowDown -> Group 2.
      await decision(page, 'SECJ1023').locator('button.is-approved').click();
      await page.getByRole('menu', { name: 'Choose group for SECJ1023', exact: true }).waitFor();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.getByText('SECJ1023 approved (Group 2).').waitFor();

      // Sort by Group orders Group 1, Group 2, Group 3.
      const bar = page.getByRole('search', { name: 'Filter and sort subjects' });
      await bar.getByRole('button', { name: /^Sort:/ }).click();
      await page.getByRole('menuitemradio', { name: 'Group', exact: true }).click();
      assert.deepEqual(await subjectCodes(page), ['SECD2523', 'SECJ1013', 'SECJ1023', 'SCSJ1013']);
      await page.screenshot({ path: shots + 'forecast-groups-desktop.png', fullPage: true });

      // Seed a legacy Not set approved subject (group: null) and verify the banner + Set group button + Overview badge.
      state.decisions.set(107, { status: 'APPROVED', group: null, decidedAt: '2026-10-01T00:00:00.000Z' });
      await page.getByRole('button', { name: 'Refresh' }).click();
      await page.locator('.coordinator-not-set-banner').getByText("1 subject needs a group. Students can't pick it yet.", { exact: true }).waitFor();
      assert.deepEqual(await groupTotals(page), [2, 1, 1, 0]);
      assert.equal(await reviewed(page), 5, 'the fifth approval appears in the missing-group banner');
      await decision(page, 'SECJ2203').locator('button.is-approved.is-not-set').getByText('Set group', { exact: true }).waitFor();
      await page.goto(base + '/coordinator');
      await page.getByRole('list', { name: 'Your programmes' }).locator(':scope > li').first().getByText("1 subject needs a group. Students can't pick it yet.", { exact: true }).waitFor();
      await page.goto(base + forecastUrl); await forecastReady(page);
      await pickAction(page, 'SECJ2203', 'Approved', 'Group 2');
      await page.getByText('SECJ2203 moved to Group 2.').waitFor();
      assert.equal(await page.locator('.coordinator-not-set-banner').count(), 0, 'banner clears once grouped');
    });

    await check('offering groups: moving a registered subject confirms clash impact, shows toast with link, and flags Clash in Student Registrations and Pickers when OPEN and CLOSED (S4-P004-027)', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open' });
      // Aisyah (31) registered both SECJ1013 (Group 1) and SECJ2203 (Group 2).
      state.picks.set(101, pickers);
      state.picks.set(107, [pickers[0]]);
      await page.goto(base + forecastUrl); await forecastReady(page);

      // Attempt to move SECJ1013 from Group 1 -> Group 2: dry-run confirmation dialog appears.
      await pickAction(page, 'SECJ1013', 'Approved', 'Group 2');
      const dialog = page.getByRole('dialog', { name: 'Move SECJ1013 to Group 2?' });
      await dialog.waitFor();
      await dialog.getByText('3 students registered it. 1 will have a clash.', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await dialog.waitFor({ state: 'detached' });
      assert.equal(state.decisions.get(101).group, 1, 'Cancel keeps Group 1');

      // Confirm the move: toast reports 1 clash with Student Registrations link, audit logs Group 1 -> Group 2.
      await pickAction(page, 'SECJ1013', 'Approved', 'Group 2');
      await dialog.waitFor();
      await dialog.getByRole('button', { name: 'Move', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
      const toast = page.locator('.p001-record-toast', { hasText: 'SECJ1013 moved to Group 2. 1 student now has a clash.' });
      await toast.waitFor();
      const link = toast.getByRole('link', { name: 'Student Registrations', exact: true });
      assert.match(await link.getAttribute('href'), /\/coordinator\/student-picks\?programmeId=5&learningCentreId=1/);
      await openAudit(page);
      await page.getByRole('region', { name: 'Audit history table' }).getByText('Group 1 → Group 2', { exact: true }).waitFor();

      // Navigate via toast link to Student Registrations: Alya (picks 101 & 107, both now Group 2) has a Clash badge.
      await link.click();
      await pickRows(page).first().waitFor();
      const alya = pickRows(page).filter({ hasText: 'DEMO Alya Rahim' });
      await alya.locator('.coordinator-pill-danger', { hasText: 'Clash' }).waitFor();
      assert.deepEqual(await alya.locator('.coordinator-pick-chip').allInnerTexts(), ['SECJ1013 · G2', 'SECJ2203 · G2']);
      // Has a clash filter narrows to clashing students only.
      const bar = page.getByRole('search', { name: 'Filter student registrations' });
      await bar.getByRole('button', { name: 'Filter', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Has a clash', exact: true }).click();
      assert.deepEqual(await pickNames(page), ['DEMO Alya Rahim', 'DEMO Chen Lia']);
      await page.screenshot({ path: shots + 'student-picks-clash-desktop.png', fullPage: true });

      // Option 1: when selection closes, both clashing picks remain and Clash still shows on Student Registrations & Pickers dialog.
      state.phase = 'closed';
      await page.goto(base + picksUrl); await pickRows(page).first().waitFor();
      await pickRows(page).filter({ hasText: 'DEMO Alya Rahim' }).locator('.coordinator-pill-danger', { hasText: 'Clash' }).waitFor();
      await page.goto(base + forecastUrl); await forecastReady(page);
      await page.getByRole('button', { name: 'View registered students for SECJ1013' }).click();
      const pickersDialog = page.getByRole('dialog', { name: 'Registered · SECJ1013' });
      await pickersDialog.getByRole('region', { name: 'Registered students table' }).waitFor();
      await pickersDialog.locator('tbody tr', { hasText: 'Aisyah binti Ahmad' }).locator('.coordinator-pill-danger', { hasText: 'Clash' }).waitFor();
      assert.equal(await pickersDialog.locator('tbody tr', { hasText: 'Bakri bin Hassan' }).locator('.coordinator-pill-danger').count(), 0);
    });

    await check('Projects: scopes, automatic offerings, roster refresh and filtered Excel export', async page => {
      const state = await mock(page, { seed: 'decided', phase: 'open', noClassSubject: true });
      state.decisions.set(108, { status: 'APPROVED', group: 'NONE' });
      state.picks.set(108, Array.from({ length: 23 }, (_, i) => ({
        studentId: 500 + i, studentName: i === 0 ? '=Test & <Student>' : 'Student ' + i,
        matricNo: '000' + i, email: i === 22 ? 'other@example.com' : 'a' + i + '@project.test',
      })));
      await page.goto(base + forecastUrl);
      await forecastReady(page);
      assert.equal((await subjectCodes(page)).includes('SECJ3032'), false);
      assert.equal(await reviewed(page), 3);
      await page.getByRole('link', { name: 'Projects & Industrial Training', exact: true }).first().click();
      const table = page.getByRole('table', { name: 'Automatic offerings' });
      await table.getByText('Offered', { exact: true }).waitFor();
      assert.equal(await table.locator('tbody tr').count(), 1);
      assert.equal(await page.getByRole('button', { name: 'Advise me' }).count(), 0);
      await page.screenshot({ path: shots + 'projects-desktop.png', fullPage: true });
      const trigger = table.getByRole('button', { name: '23 registered students for SECJ3032' });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: 'Registered · SECJ3032' });
      await dialog.getByText('0000', { exact: true }).waitFor();
      await dialog.getByText('a0@project.test').waitFor();
      await dialog.getByPlaceholder('Search name, matric or email').fill('@project.test');
      const download = page.waitForEvent('download');
      await dialog.getByRole('button', { name: 'Export to Excel' }).click();
      const book = await download;
      assert.match(book.suggestedFilename(), /SECJ3032.*.xlsx$/);
      const bytes = await readFile(await book.path());
      const sheet = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
      assert.equal(sheet.match(/<row>/g).length, 23);
      assert.ok(sheet.includes('=Test &amp; &lt;Student&gt;') && sheet.includes('0000') && sheet.includes('a21@project.test'));
      assert.ok(!sheet.includes('other@example.com') && !sheet.includes('<f>'));
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      state.picks.set(108, []);
      await trigger.click();
      await dialog.getByText('No student registered this subject.').waitFor();
      await page.keyboard.press('Escape');
      await table.getByRole('button', { name: '0 registered students for SECJ3032' }).waitFor();
      await page.getByRole('link', { name: 'Subjects Offered', exact: true }).first().click();
      await forecastReady(page);
      assert.equal(state.decisions.get(108).group, 'NONE');
      assert.equal(state.decisionAudit.length, 3);
    });

    await check('Projects: empty centre keeps Normal approvals and hides Short-only saved decisions on both pages', async page => {
      const state = await mock(page, { seed: 'decided', liveEmpty: true, phase: 'open' });
      state.decisions.set(108, { status: 'APPROVED', group: 'NONE' });
      state.decisions.set(105, { status: 'APPROVED', group: 'NONE', outsideNormalScope: true });
      state.decisions.set(106, { status: 'APPROVED', group: 1, outsideNormalScope: true });
      await page.goto(base + '/coordinator/projects-training' + scoped);
      const table = page.getByRole('table', { name: 'Automatic offerings' });
      await table.getByRole('button', { name: '0 registered students for SECJ3032' }).waitFor();
      assert.equal(await table.locator('tbody tr').count(), 1);
      assert.equal(await table.locator('tbody td').first().locator('strong').innerText(), '0');
      assert.equal(await page.getByRole('combobox', { name: 'Semester' }).count(), 0);
      await page.getByRole('link', { name: 'Subjects Offered', exact: true }).first().click();
      await page.getByText('No students in this programme and learning centre yet.').waitFor();
      assert.equal((await subjectCodes(page)).includes('SECD3761'), false);
      assert.equal((await subjectCodes(page)).includes('SECJ3032'), false);
    });

    await check('Projects: mobile closed registration and missing emails', async page => {
      const state = await mock(page, { seed: 'run', phase: 'closed', noClassSubject: true, emailsUnavailable: true });
      state.decisions.set(108, { status: 'APPROVED', group: 'NONE' });
      state.picks.set(108, [{ studentId: 501, studentName: 'Test student', matricNo: 'A0123' }]);
      await page.goto(base + '/coordinator/projects-training' + scoped);
      const trigger = page.getByRole('button', { name: '1 registered student for SECJ3032' });
      await trigger.waitFor();
      assert.ok(await noOverflow(page));
      await page.screenshot({ path: shots + 'projects-mobile.png', fullPage: true });
      await trigger.click();
      await page.getByText('A0123', { exact: true }).waitFor();
      assert.ok(await noOverflow(page));
      await assertReadable(page, 'Projects roster 375px');
      await page.keyboard.press('Escape');
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
    }, 375);

    await check('offering groups: project decisions remain separate from scheduled group totals', async page => {
      const state = await mock(page, { seed: 'decided', noClassSubject: true });
      state.decisions.set(108, { status: 'APPROVED', group: 'NONE' });
      await page.goto(base + forecastUrl); await forecastReady(page);
      assert.deepEqual(await groupTotals(page), [1, 1, 0, 1]);
      assert.equal(await reviewed(page), 3);
      // Sort by Group keeps Not offered at the bottom after numbered groups and projects.
      const bar = page.getByRole('search', { name: 'Filter and sort subjects' });
      await bar.getByRole('button', { name: /^Sort:/ }).click();
      await page.getByRole('menuitemradio', { name: 'Group', exact: true }).click();
      assert.equal((await subjectCodes(page)).at(-1), 'SECJ1023', 'Not offered stays at the bottom under Sort: Group');
      await page.screenshot({ path: shots + 'forecast-unified-desktop.png', fullPage: true });
      // Verify mobile 375px unified table with Not offered card styling and no horizontal overflow.
      await page.setViewportSize({ width: 375, height: 800 });
      assert.ok(await noOverflow(page), 'no horizontal overflow at 375px');
      await page.screenshot({ path: shots + 'forecast-unified-375.png', fullPage: true });
    });

    await check('the removed review, versions, comparison, offering decisions, Data Quality and Decision Audit pages no longer exist', async page => {
      await mock(page, { seed: 'run' });
      for (const path of ['/coordinator/decisions', '/coordinator/versions', '/coordinator/comparison', '/coordinator/data-quality', '/coordinator/audit']) {
        await page.goto(base + path + scoped);
        await page.getByRole('heading', { name: 'Page not found' }).first().waitFor();
      }
      const links = await page.getByRole('navigation', { name: 'Coordinator navigation' }).first().getByRole('link').allInnerTexts();
      assert.deepEqual(links.map(text => text.trim()), ['Overview', 'Subjects Offered', 'Projects & Industrial Training', 'Subject Requests', 'Student Registrations', 'Offering History', 'Curriculum & Subjects']);
    });

    console.log('PASS ' + passed + ' coordinator browser checks');
  } finally { await browser?.close(); await new Promise(done => server.close(done)); }
}
