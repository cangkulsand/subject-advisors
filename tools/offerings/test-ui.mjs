import { build } from 'esbuild';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { assertReadable } from '../ui/readability.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const artifacts = resolve(root, 'dist-offerings/review');
await mkdir(artifacts, { recursive: true });
const result = await build({
  entryPoints: { demo: resolve(root, 'tools/offerings/demo/main.tsx'), test: resolve(root, 'apps/web/src/features/offerings/testing/ui-harness.tsx'), auth: resolve(root, 'apps/web/src/features/offerings/testing/integration-harness.tsx'), requests: resolve(root, 'apps/web/src/features/subject-requests/testing/ui-harness.tsx') },
  outdir: resolve(root, 'dist-offerings/ui-test'), bundle: true, write: false, jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"development"' },
  alias: { '@clerk/react': resolve(root, 'apps/web/src/features/offerings/testing/clerk-mock.tsx') },
});
function asset(name) {
  return result.outputFiles.find(file => file.path.endsWith(name))?.text ?? '';
}
const server = createServer((req, res) => {
  if (['/demo.js', '/test.js', '/auth.js', '/requests.js'].includes(req.url)) { res.setHeader('Content-Type', 'text/javascript'); res.end(asset(req.url.slice(1))); return; }
  const entry = req.url?.startsWith('/auth-test?') ? 'auth' : req.url?.startsWith('/test?') ? 'test' : req.url?.startsWith('/requests?') ? 'requests' : 'demo';
  res.setHeader('Content-Type', 'text/html');
  res.end('<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>UC08 browser test</title><style>' + asset(entry + '.css') +
    '</style></head><body><div id="root"></div><script type="module" src="/' + entry + '.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const storageKey = 'p002.uc08.fictional-demo.v2';
const semester1 = '201';
const semester2 = '202';
let browser;
let passed = 0;
const consoleErrors = [];
try {
  browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  async function check(name, body, width = 1280) {
    if (process.env.OFFERINGS_CHECK && !name.includes(process.env.OFFERINGS_CHECK)) return;
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', error => consoleErrors.push(name + ': ' + error.message));
    try { await body(page);
      // The prototype shell around the demo page is not product UI; guard the real page harnesses.
      if (/^\/(test|auth-test|requests)$/.test(new URL(page.url()).pathname)) await assertReadable(page, name);
      passed++; console.log('PASS ' + name); }
    catch (error) { await page.screenshot({ path: resolve(artifacts, 'failure.png'), fullPage: true }); throw error; }
    finally { await context.close(); }
  }
  const subject = (page, code = 'DEMO101') => page.locator('input[type="radio"], input[type="checkbox"]').and(page.getByLabel(new RegExp('^' + code + ' ')));
  async function open(page, path = '/student/offerings') {
    await page.goto(base + path);
    await subject(page).waitFor();
  }

  // ---- Subject requests (S4-P004-005, FR-C7) ----
  const requestsPage = async (page, scenario = 'open') => { await page.goto(base + '/requests?scenario=' + scenario); await page.getByRole('heading', { name: 'Subject requests', level: 1 }).waitFor(); };
  const sentBodies = page => page.evaluate(() => window.__subjectRequestBodies);
  await check('subject requests: search a subject, see demand, pick a reason and send (S4-P004-005)', async page => {
    await requestsPage(page);
    await page.getByText('2027/2028 · Semester 1').first().waitFor();
    await page.getByRole('searchbox', { name: 'Search subject code or name' }).fill('data');
    await page.getByRole('button', { name: 'Request SECJ2013' }).click();
    await page.getByText('3 other students asked for this.').waitFor();
    await page.getByRole('radio', { name: /Required for graduation this semester/ }).check();
    await page.getByRole('textbox', { name: 'Notes' }).fill('Evening class please');
    await page.screenshot({ path: resolve(artifacts, 'subject-requests-form-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.getByRole('status').filter({ hasText: 'Request sent.' }).waitFor();
    assert.deepEqual(await sentBodies(page), [{ subjectId: '101', reason: 'GRADUATION', notes: 'Evening class please' }]);
    const list = page.getByRole('list', { name: 'My requests' });
    await list.getByRole('listitem').filter({ hasText: 'SECJ2013' }).filter({ hasText: 'Waiting' }).waitFor();
    await page.getByText('Select a subject from your curriculum to start.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Requested SECJ2013' }).isDisabled(), true, 'requested subject remains visible but cannot be repeated');
  });
  await check('subject requests: nothing is sent without a subject and a reason (S4-P004-005)', async page => {
    await requestsPage(page);
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.getByText('Choose a subject.').waitFor();
    const notes = page.getByRole('textbox', { name: 'Notes' });
    const reason = page.getByRole('radio').first();
    assert.equal(await notes.isDisabled(), true, 'a draft cannot be lost before subject selection');
    assert.equal(await reason.isDisabled(), true);
    await page.getByRole('button', { name: 'Request SECJ2013' }).click();
    assert.equal(await notes.isEnabled(), true);
    assert.equal(await reason.isEnabled(), true);
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.getByText('Choose a reason.').waitFor();
    assert.deepEqual(await sentBodies(page), []);
  });
  await check('subject requests: a prerequisite notice warns but still sends; request button is keyboard accessible (S4-P004-005)', async page => {
    await requestsPage(page);
    const box = page.getByRole('searchbox', { name: 'Search subject code or name' });
    await box.fill('network security'); const action = page.getByRole('button', { name: 'Request SECR3104' }); await action.focus(); await action.press('Enter');
    await page.getByText('Check prerequisites').waitFor();
    await page.getByText('SECR2043 Operating Systems must be completed first').waitFor();
    assert.equal(await page.getByText(/other students? asked for this/).count(), 0, 'no demand line at 0');
    await page.getByRole('radio', { name: /Elective \/ personal interest/ }).check();
    await page.getByRole('button', { name: 'Send request' }).click();
    await page.getByRole('status').filter({ hasText: 'Request sent.' }).waitFor();
    assert.deepEqual(await sentBodies(page), [{ subjectId: '102', reason: 'INTEREST', notes: null }]);
  });
  await check('subject requests: status filters never enable a passed, exempted or offered subject', async page => {
    await requestsPage(page);
    const table = page.getByRole('region', { name: 'Curriculum subjects table' });
    await table.getByRole('row').nth(5).waitFor();
    assert.equal(await table.locator('tbody tr').count(), 5);
    await page.getByRole('button', { name: /Academic status/ }).click();
    await page.getByRole('menuitemradio', { name: 'Passed', exact: true }).click();
    assert.equal(await table.locator('tbody tr').count(), 1);
    assert.ok(await table.getByRole('button', { name: 'Request SECJ1013' }).isDisabled());
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.getByRole('button', { name: /Offering status/ }).click();
    await page.getByRole('menuitemradio', { name: 'Offered', exact: true }).click();
    assert.equal(await table.locator('tbody tr').count(), 2);
    for (const code of ['SECV2223','SECR1023']) assert.ok(await table.getByRole('button', { name: 'Request ' + code }).isDisabled());
    assert.deepEqual(await sentBodies(page), []);
  });
  await check('subject requests: statuses, remarks and withdraw (S4-P004-005)', async page => {
    await requestsPage(page, 'statuses');
    const items = page.getByRole('list', { name: 'My requests' }).getByRole('listitem');
    await items.first().waitFor(); assert.equal(await items.count(), 4);
    for (const label of ['Waiting', 'Accepted', 'Declined', 'Not offered']) await page.getByRole('list', { name: 'My requests' }).getByText(label, { exact: true }).waitFor();
    await items.filter({ hasText: 'SECV3213' }).getByText('No lecturer this semester').waitFor();
    await items.filter({ hasText: 'SECJ3303' }).getByText('Subject offered for 2027/2028 · Semester 1.').waitFor();
    await page.getByText('4 requests').waitFor();
    assert.equal(await page.getByRole('button', { name: /^Withdraw/ }).count(), 1, 'only a waiting request can be withdrawn');
    await page.screenshot({ path: resolve(artifacts, 'subject-requests-statuses-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Withdraw SECD3761' }).click();
    await items.filter({ hasText: 'SECD3761' }).waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.__subjectRequestWithdrawals), ['1']);
  });
  await check('subject requests: closed shows no form but keeps my requests (S4-P004-005)', async page => {
    await requestsPage(page, 'closed');
    await page.getByText('Requests are closed for this semester.').waitFor();
    assert.equal(await page.getByRole('heading', { name: 'New request' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Request SECJ2013' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: /^Withdraw/ }).count(), 0);
    await page.getByRole('list', { name: 'My requests' }).getByRole('listitem').first().waitFor();
  });
  await check('subject requests: not open yet says when (S4-P004-005)', async page => {
    await requestsPage(page, 'not-open');
    await page.getByText(/^Requests open on /).waitFor();
    await page.getByText('No requests yet.').waitFor();
  });
  await check('subject requests: View as Student cannot send or withdraw (S4-P004-005)', async page => {
    await page.addInitScript(() => sessionStorage.setItem('sa.viewAs', JSON.stringify({ role: 'STUDENT', studentId: 42, label: 'Fictional student' })));
    await requestsPage(page, 'view-as');
    await page.getByRole('button', { name: 'Request SECJ2013' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Request SECJ2013' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Send request' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Withdraw SECD3761' }).isDisabled(), true);
  });
  await check('subject requests: fits a phone (S4-P004-005)', async page => {
    await requestsPage(page, 'statuses');
    await page.getByRole('button', { name: 'Request SECJ2013' }).click();
    await page.getByText('3 other students asked for this.').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
    await page.screenshot({ path: resolve(artifacts, 'subject-requests-mobile.png'), fullPage: true });
  }, 390);
  await check('offerings: students see the Request a subject link (S4-P004-020)', async page => {
    await open(page, '/test?scenario=open-dates');
    await subject(page).first().waitFor();
    const request = page.getByRole('link', { name: 'Request a subject' });
    assert.equal(await request.count(), 1);
    assert.equal(await request.getAttribute('href'), '/student/subject-requests');
    assert.ok(await request.evaluate(link => link.closest('.offerings-stage-head')?.textContent.includes('Available subjects')));
  });
  const totals = page => page.locator('.offerings-totals meter').evaluateAll(items =>
    items.map(item => item.getAttribute('aria-valuetext')).join(' · '));
  async function review(page) {
    await page.getByRole('button', { name: 'Review offerings' }).click();
    await page.getByRole('checkbox', { name: /I confirm my picks/ }).waitFor();
    assert.equal(await page.locator('.offerings-review-help').count(), 0);
  }
  const confirmation = page => page.getByRole('checkbox', { name: /I confirm my picks/ });
  async function save(page) {
    await review(page); await confirmation(page).check();
    await page.getByRole('button', { name: /^(Confirm and save|Retry save)$/ }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.equal(await page.locator('.offerings-review-help').count(), 0);
  }
  async function noOverflow(page) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'page must fit viewport');
  }
  async function stored(page) {
    return page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '{}'), storageKey);
  }

  await check('empty offerings state remains explicit', async page => {
    await open(page);
    await page.getByText('No picks yet', { exact: true }).waitFor();
    assert.equal(await page.locator('.offerings-save-state').count(), 0, 'no empty save-state line');
    assert.equal(await subject(page).isChecked(), false);
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'desktop.png'), fullPage: true });
  });
  await check('academic history, distinct IDs, ambiguity and category metadata are explicit', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.equal(await page.locator('.offerings-save-state').innerText(), '✓ Saved');
    const normalSummary = await page.locator('.offerings-category-summary').innerText();
    assert.match(normalSummary, /Core\s+4 \/ 7 · 1 unclear/);
    assert.match(normalSummary, /E1\s+1 \/ 2/);
    assert.match(normalSummary, /E2\s+0 \/ 1/);
    assert.equal(await page.getByRole('columnheader', { name: 'History' }).count(), 0, 'History is not a catalogue table column');
    assert.equal(await subject(page).count(), 0, 'saved list opens in summary mode');
    assert.equal(await page.locator('.offerings-review-list').getByText('DEMO204', { exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await page.getByLabel('Find a subject').waitFor();
    assert.equal(await page.locator('.offerings-degree-progress').count(), 0);
    assert.equal(await page.getByRole('progressbar', { name: 'Recorded credit progress' }).count(), 0, 'ambiguous history cannot claim complete progress');
    assert.equal(await subject(page, 'DEMO101').count(), 0, 'known Taken subject leaves the default remaining list');
    assert.equal(await subject(page, 'DEMO102').count(), 0, 'known Exempted subject leaves the default remaining list');
    assert.equal(await subject(page, 'DEMO201').count(), 1, 'Failed remains available');
    assert.equal(await subject(page, 'DEMO202').count(), 1, 'Withdrawn remains available');
    assert.equal(await subject(page, 'DEMO204').count(), 0, 'saved Taken selection is hidden from the default list');
    await page.getByRole('button', { name: 'Remove DEMO204' }).waitFor();
    assert.equal(await subject(page, 'DEMO206').count(), 1, 'unknown category remains selectable as Other / unknown');
    assert.match(normalSummary, /Some history is ambiguous and is not included in the recorded counts/);
    assert.match(await subject(page, 'DEMO206').evaluate(input => input.closest('.offerings-subject-row').innerText), /History ambiguous/);
    const categoryRanks = await page.locator('.offerings-subject-row').evaluateAll(rows => rows.map(row => {
      const category = [...row.querySelector('.offerings-category-pill').classList].find(name => name.startsWith('offerings-category-pill-'))?.slice('offerings-category-pill-'.length);
      const rank = ['core', 'e1', 'e2', 'u1', 'u2'].indexOf(category ?? '');
      return rank < 0 ? 5 : rank;
    }));
    assert.deepEqual(categoryRanks, [...categoryRanks].sort((left, right) => left - right), 'remaining rows are grouped by category before code');
    const e1Color = await page.locator('.offerings-category-pill-e1').first().evaluate(element => getComputedStyle(element).backgroundColor);
    const e2Color = await page.locator('.offerings-category-pill-e2').first().evaluate(element => getComputedStyle(element).backgroundColor);
    assert.notEqual(e1Color, e2Color, 'category pills use distinct colors');
    await page.screenshot({ path: resolve(artifacts, 'desktop-guided.png'), fullPage: true });
    await page.getByLabel('Find a subject').fill('unknown category');
    await subject(page, 'DEMO207').waitFor();
    assert.equal(await subject(page, 'DEMO204').count(), 0, 'search hides rows without changing saved selection');
    assert.match(await page.locator('.offerings-category-summary').innerText(), /Core\s+4 \/ 7 · 1 unclear/, 'category summary is independent of search');
    await page.getByRole('button', { name: 'Review offerings' }).click();
    await page.getByText(/picks? hidden by/).waitFor();
    assert.equal(await page.locator('.offerings-review-list').getByText('DEMO204', { exact: true }).count(), 1);
    await page.getByRole('checkbox', { name: /I confirm my picks/ }).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    const calls = await page.evaluate(() => window.__offeringSaveCalls);
    assert.deepEqual(calls[0], { semesterId: '201', curriculumSubjectIds: ['507', '509', '512'] }, 'PUT retains curriculumSubjectId values');
  });
  await check('configured prerequisite metadata uses the full catalogue in selection and review', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    const source = page.locator('.offerings-subject-row[data-subject="DEMO201"]');
    const desktopMetadata = source.locator('.offerings-prerequisites');
    assert.deepEqual(await desktopMetadata.locator('.offerings-prerequisite-label').allTextContents(), ['Prerequisites', 'Corequisites', 'Recommended preparation']);
    assert.equal(await desktopMetadata.count(), 1, 'single prerequisite rendering without desktop/mobile duplicates');
    assert.deepEqual((await desktopMetadata.locator('.offerings-prerequisite-group').first().locator('li').allTextContents()).map(text => text.trim()), [
      'DEMO207Unknown category', 'DEMO209Unclassified two-credit elective',
    ], 'hidden semester target resolves from the full catalogue and targets sort by subject code');
    const checkbox = subject(page, 'DEMO202');
    await checkbox.focus(); await checkbox.press('Space');
    assert.equal(await checkbox.isChecked(), true, 'the original keyboard checkbox control remains usable');
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'prerequisites-desktop.png'), fullPage: true });
    await page.getByLabel('Find a subject').fill('data structures');
    assert.equal(await subject(page, 'DEMO207').count(), 0, 'search hides unrelated prerequisite target rows');
    assert.equal(await subject(page, 'DEMO209').count(), 0, 'semester filter target stays hidden from selectable catalogue');
    assert.match(await desktopMetadata.innerText(), /DEMO207[\s\S]*DEMO209/, 'full-catalogue relationship labels remain available when target rows are filtered');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await review(page);
    const selected = page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO204' });
    assert.match(await selected.locator('.offerings-prerequisites').innerText(), /Prerequisites[\s\S]*DEMO102[\s\S]*Corequisites[\s\S]*DEMO209[\s\S]*Recommended preparation[\s\S]*DEMO201/);
    const unavailable = page.locator('.offerings-review-list > li').filter({ has: page.locator('strong').filter({ hasText: 'DEMO206' }) });
    assert.match(await unavailable.locator('.offerings-prerequisites').innerText(), /Prerequisite information unavailable/);
    await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.match(await page.locator('.offerings-save-state').innerText(), /Saved$/, 'unavailable metadata does not block save');
    await page.reload();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    const reloadedSavedSource = page.locator('.offerings-review-list > li').filter({ has: page.locator('strong').filter({ hasText: 'DEMO204' }) });
    assert.match(await reloadedSavedSource.locator('.offerings-prerequisites').innerText(), /DEMO102[\s\S]*DEMO209[\s\S]*DEMO201/, 'saved selection revisit retains the source subject metadata');
  });
  await check('known-empty metadata is distinct from unavailable in narrow catalogue layout', async page => {
    await page.goto(base + '/test?scenario=rich-short');
    await page.getByLabel('Find a subject').waitFor();
    const row = page.locator('.offerings-subject-row[data-subject="DEMO209"]');
    await row.waitFor();
    assert.equal(await row.locator('.offerings-prerequisites').count(), 0, 'known empty prerequisites do not need a placeholder');
    assert.equal(await subject(page, 'DEMO209').getAttribute('aria-label'), 'DEMO209 Unclassified two-credit elective');
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'prerequisites-mobile.png'), fullPage: true });
  }, 360);
  await check('saved mobile review displays configured metadata and keeps edit controls', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    const saved = page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO204' });
    await saved.locator('.offerings-prerequisite-label').first().waitFor();
    assert.match(await saved.locator('.offerings-prerequisites').innerText(), /Recommended preparation[\s\S]*DEMO201/);
    assert.equal(await page.getByRole('button', { name: 'Edit offerings' }).isVisible(), true);
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'prerequisites-saved-mobile.png'), fullPage: true });
  }, 360);
  await check('nonempty prerequisite groups wrap in a 320px saved view', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    const saved = page.locator('.offerings-review-list > li').filter({ has: page.locator('strong').filter({ hasText: 'DEMO204' }) });
    assert.match(await saved.locator('.offerings-prerequisites').innerText(), /Prerequisites[\s\S]*Recommended preparation/);
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'prerequisites-saved-mobile-320.png'), fullPage: true });
  }, 320);
  await check('responsive grouped layout keeps one prerequisite rendering with no overflow across desktop and phone widths', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    const source = page.locator('.offerings-subject-row[data-subject="DEMO201"]');
    for (const width of [1280, 1024, 901, 900, 360, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await source.locator('.offerings-prerequisites:visible').count(), 1, `${width}px keeps one visible prerequisite rendering`);
      await noOverflow(page);
      if (width === 1280) await page.screenshot({ path: resolve(artifacts, 'prerequisites-column-desktop.png'), fullPage: true });
      if (width === 1024) await page.screenshot({ path: resolve(artifacts, 'prerequisites-column-1024.png'), fullPage: true });
      if (width === 360) await page.screenshot({ path: resolve(artifacts, 'prerequisites-column-mobile.png'), fullPage: true });
    }
  });
  await check('Normal and Short semester predicates preserve SECJ3032 exception', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await page.getByLabel('Find a subject').waitFor();
    assert.equal(await subject(page, 'SECJ3032').count(), 1);
    assert.equal(await subject(page, 'DEMO208').count(), 0, 'two-credit subject uses the configured Normal display predicate');
    assert.equal(await subject(page, 'DEMO209').count(), 0, 'two-credit category-missing subject still follows the definite Normal rule');
    assert.equal(await page.getByLabel('Academic year').count(), 0, 'period controls are moved to the profile');
    assert.equal(await page.getByLabel('Semester', { exact: true }).count(), 0, 'offerings uses the saved profile semester');
    assert.equal(await page.getByRole('link', { name: 'Edit academic profile' }).count(), 0, 'no profile link at the top (student batch 1)');
    await page.goto(base + '/test?scenario=rich-short');
    await page.getByLabel('Find a subject').waitFor();
    const shortSummary = await page.locator('.offerings-category-summary').innerText();
    assert.match(shortSummary, /U1\s+0 \/ 1/);
    assert.match(shortSummary, /U2\s+1 \/ 1/);
    assert.doesNotMatch(shortSummary, /Core|E1|E2/);
    assert.equal(await subject(page, 'SECJ3032').count(), 0, 'SECJ3032 is the explicit Short exception');
    assert.equal(await subject(page, 'DEMO208').count(), 1);
    assert.equal(await subject(page, 'DEMO209').count(), 1, 'two-credit category-missing subject follows the definite Short rule');
    assert.equal(await subject(page, 'DEMO203').count(), 1, 'Elective Umum U1 uses curriculum metadata');
    assert.equal(await subject(page, 'DEMO101').count(), 0, 'history remains excluded by default in Short');
  });
  await check('unavailable history is labeled unknown without suppressing records', async page => {
    await page.goto(base + '/test?scenario=history-unavailable');
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    assert.match(await page.locator('.offerings-category-summary').innerText(), /Core\s+History unavailable/);
    assert.doesNotMatch(await page.locator('.offerings-category-summary').innerText(), /Core\s+0 \/ 7/);
    await page.getByText(/Academic history unavailable. Completed and exempted subjects may appear/).waitFor();
    assert.equal(await page.getByRole('progressbar', { name: 'Recorded credit progress' }).count(), 0);
    await subject(page, 'DEMO101').waitFor();
    assert.equal(await page.getByRole('columnheader', { name: 'History' }).count(), 0);
    assert.equal(await subject(page, 'DEMO101').count(), 1, 'unavailable history does not hide catalogue rows');
  });
  await check('degree progress is displayed on Subject Records, while Offerings keeps history and saved-selection context', async page => {
    await page.goto(base + '/test?scenario=progress');
    assert.equal(await page.getByRole('heading', { name: 'Degree Progress' }).count(), 0);
    assert.equal(await page.locator('.offerings-degree-progress').count(), 0);
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
  });
  await check('failed rich save preserves hidden saved identifiers in review and retry', async page => {
    await page.goto(base + '/test?scenario=rich-save-fail');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await page.getByLabel('Find a subject').waitFor();
    await page.getByLabel('Find a subject').fill('DEMO207');
    await page.getByRole('button', { name: 'Review offerings' }).click();
    await page.getByText(/picks? hidden by/).waitFor();
    await page.getByRole('checkbox', { name: /I confirm my picks/ }).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByText('Your draft is still here.', { exact: false }).count(), 1);
    await page.getByRole('button', { name: 'Retry save' }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    const calls = await page.evaluate(() => window.__offeringSaveCalls);
    assert.deepEqual(calls[0], { semesterId: '201', curriculumSubjectIds: ['507', '509', '512'] });
  });
  await check('search keeps selection; keyboard selects and removes subjects', async page => {
    await open(page);
    await subject(page).focus(); await page.keyboard.press('Space');
    assert.equal(await subject(page).isChecked(), true);
    assert.equal(await subject(page).evaluate(input => input.matches(':focus-visible')), true);
    await page.getByLabel('Find a subject').fill('data structures');
    assert.equal(await subject(page).count(), 0);
    await subject(page, 'DEMO201').click();
    await page.getByRole('button', { name: 'Remove DEMO101' }).click();
    await page.getByRole('button', { name: 'Clear search' }).click();
    assert.equal(await subject(page).isChecked(), false);
    assert.equal(await subject(page, 'DEMO201').isChecked(), true);
    await page.getByLabel('Find a subject').fill('unfindable');
    await page.getByRole('heading', { name: 'No matches' }).waitFor();
  });
  await check('confirmation required, keyboard save and persistence after reload', async page => {
    await open(page); await subject(page).check(); await review(page);
    assert.equal(await page.getByRole('button', { name: 'Confirm and save' }).isDisabled(), true);
    await confirmation(page).focus(); await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Confirm and save' }).focus(); await page.keyboard.press('Enter');
    await page.getByText('Demo · this browser only', { exact: true }).waitFor();
    assert.equal((await stored(page))[semester1].length, 1);
    await page.reload(); await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.equal(await page.locator('.offerings-save-state').innerText(), '✓ Saved');
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page).waitFor(); assert.equal(await subject(page).isChecked(), true);
  });
  for (const width of [1280, 320]) {
    await check('Cancel returns to Saved with or without edits at ' + width, async page => {
      const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
      await page.goto(base + '/test?scenario=groups');
      await subject(page).check();
      assert.equal(await cancel.count(), 0, 'no saved picks to restore');
      await page.goto(base + '/test?scenario=saved-example');
      const edit = page.getByRole('button', { name: 'Edit offerings' });
      for (const fromReview of [false, true]) for (const changed of [false, true]) {
        await edit.click();
        if (changed) await page.getByRole('button', { name: 'Remove SECJ3032' }).click();
        assert.equal(await cancel.count(), 1);
        if (width === 320) await page.locator('.offerings-mobile-bar').getByRole('button', { name: 'Cancel' }).waitFor();
        if (fromReview) {
          await review(page);
          await page.locator('.offerings-review-actions').getByRole('button', { name: 'Cancel' }).waitFor();
        }
        await noOverflow(page);
        await cancel.click();
        await edit.waitFor();
        assert.equal(await totals(page), '3 of 3 subjects · 8 of 12 credits');
        await page.locator('.offerings-review-list').getByText('SECJ3032', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.__offeringSaveCalls.length), 0);
      }
    }, width);
  }
  await check('cancel edit returns to the saved view and preserves the saved set', async page => {
    await open(page); await subject(page).check(); await save(page);
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page, 'DEMO102').check();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.equal(await page.locator('.offerings-review-list').getByText('DEMO101', { exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    assert.equal(await subject(page).isChecked(), true);
    assert.equal(await subject(page, 'DEMO102').isChecked(), false);
    assert.equal((await stored(page))[semester1].length, 1);
    await page.reload(); await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page).waitFor();
    assert.equal(await subject(page, 'DEMO102').isChecked(), false);
  });
  await check('failed save retains prior storage and draft, then retry works', async page => {
    await open(page); await subject(page).check(); await save(page);
    await page.getByRole('button', { name: 'Edit offerings' }).click(); await subject(page, 'DEMO102').check();
    await page.getByText('Prototype tools', { exact: true }).click();
    await page.getByRole('button', { name: 'Fail next save' }).click();
    await review(page); await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('alert').waitFor();
    assert.equal((await stored(page))[semester1].length, 1);
    await page.getByRole('button', { name: 'Back to selection' }).click();
    assert.equal(await subject(page, 'DEMO102').isChecked(), true);
    await save(page);
    assert.equal((await stored(page))[semester1].length, 2);
  });
  await check('empty confirmed replacement removes every saved offering', async page => {
    await open(page); await subject(page).check(); await save(page);
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await page.getByRole('button', { name: 'Clear selection' }).click();
    await review(page); await page.getByText('No picks yet.', { exact: true }).waitFor();
    await confirmation(page).check(); await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    assert.equal(await page.locator('.offerings-save-state').innerText(), '✓ Saved');
    assert.equal(await page.locator('.offerings-review-help').count(), 0);
    assert.deepEqual((await stored(page))[semester1], []);
    await page.reload(); await subject(page).waitFor();
    assert.equal(await subject(page).isChecked(), false);
  });
  await check('offerings period is the next semester and exposes no period selector', async page => {
    await open(page); await subject(page).check(); await save(page);
    assert.equal(await page.getByLabel('Academic year').count(), 0);
    assert.equal(await page.getByLabel('Semester', { exact: true }).count(), 0);
    assert.equal((await stored(page))[semester1].length, 1);
    await page.getByRole('heading', { name: 'Semester offerings', level: 1 }).waitFor();
    assert.equal(await page.getByRole('link', { name: 'Edit academic profile' }).count(), 0);
  });
  await check('eligibility: status labels, disabled ineligible pick, saved ineligible pick blocks save, records-unavailable notice', async page => {
    await page.goto(base + '/test?scenario=eligibility');
    await subject(page, 'ELIG101').waitFor();
    const row = code => page.locator('.offerings-subject-row[data-subject="' + code + '"]');
    assert.match(await row('ELIG101').locator('.offerings-eligibility').innerText(), /Eligible/);
    const blocked = row('ELIG201').locator('.offerings-eligibility');
    assert.match(await blocked.innerText(), /Not eligible/);
    assert.match(await blocked.innerText(), /Needs ELIG100 Foundation requirement/, 'reason is shown');
    assert.match(await row('ELIG301').locator('.offerings-eligibility').innerText(), /Check with your coordinator/);
    assert.equal(await subject(page, 'ELIG201').isDisabled(), true, 'a not-eligible subject cannot be picked');
    assert.equal(await subject(page, 'ELIG101').isEnabled(), true);
    assert.equal(await subject(page, 'ELIG301').isEnabled(), true, 'CHECK stays pickable');
    assert.equal(await page.getByText('Add or reload records to check eligibility.').count(), 0, 'no notice while records load');
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'eligibility-desktop.png'), fullPage: true });
    // A saved pick that is no longer eligible can be unticked and blocks saving until it is.
    await page.goto(base + '/test?scenario=eligibility-saved');
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page, 'ELIG201').waitFor();
    assert.equal(await subject(page, 'ELIG201').isChecked(), true);
    assert.equal(await subject(page, 'ELIG201').isEnabled(), true, 'a saved pick stays untickable');
    await page.getByRole('alert').filter({ hasText: 'Remove subjects you are not eligible for before saving.' }).waitFor();
    await review(page);
    assert.equal(await page.getByRole('button', { name: 'Confirm and save' }).isDisabled(), true, 'save is blocked');
    await page.getByRole('button', { name: 'Back to selection' }).click();
    await subject(page, 'ELIG201').uncheck();
    assert.equal(await page.getByText('Remove subjects you are not eligible for before saving.').count(), 0);
    assert.equal(await subject(page, 'ELIG201').isDisabled(), true, 'once removed it cannot be re-picked');
    await save(page);
    // Unavailable records: notice linking to /student/records, nothing is hard-blocked.
    await page.goto(base + '/test?scenario=eligibility-no-records');
    await subject(page, 'ELIG101').waitFor();
    const notice = page.getByRole('link', { name: 'Add or reload records to check eligibility.' });
    assert.equal(await notice.getAttribute('href'), '/student/records');
    assert.equal(await subject(page, 'ELIG201').isEnabled(), true);
    assert.match(await row('ELIG201').locator('.offerings-eligibility').innerText(), /Check with your coordinator/);
    // A server 409 OFFERING_NOT_ELIGIBLE is shown to the student and does not reload the page.
    await page.goto(base + '/test?scenario=eligibility-409');
    await subject(page, 'ELIG301').waitFor();
    await subject(page, 'ELIG301').check(); await review(page); await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('alert').filter({ hasText: 'ELIG301 cannot be picked: Needs ELIG100 Foundation requirement.' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Retry save' }).count(), 1, 'draft is kept');
  });
  await check('eligibility screenshots at desktop and mobile', async page => {
    await page.goto(base + '/test?scenario=eligibility');
    await subject(page, 'ELIG101').waitFor();
    await page.screenshot({ path: resolve(artifacts, 'eligibility-1440.png'), fullPage: true });
  }, 1440);
  await check('eligibility labels fit mobile 375px', async page => {
    await page.goto(base + '/test?scenario=eligibility');
    await subject(page, 'ELIG101').waitFor();
    assert.equal(await page.locator('.offerings-eligibility-not-eligible:visible').count(), 1);
    await noOverflow(page);
    await page.screenshot({ path: resolve(artifacts, 'eligibility-375.png'), fullPage: true });
  }, 375);
  await check('simulated loading failure has a successful recovery path', async page => {
    await open(page); await page.getByText('Prototype tools', { exact: true }).click();
    await page.getByRole('button', { name: 'Simulate loading error' }).click();
    await page.getByRole('alert').waitFor();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await subject(page).waitFor();
  });
  // S2-P004-022: selection window states. Each state is checked and photographed at desktop and 375px.
  const windowStates = [
    ['not-open', async page => {
      await page.getByText(/^Opens /).waitFor();
      assert.equal(await page.getByRole('checkbox').count(), 0, 'no subject can be picked before opening');
      assert.equal(await page.getByRole('button', { name: 'Review offerings' }).count(), 0);
    }],
    ['not-scheduled', async page => {
      await page.getByText('Not open yet.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('checkbox').count(), 0);
    }],
    ['no-centre', async page => {
      await page.getByText('Choose it in your profile.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Open profile' }).getAttribute('href'), '/student/profile');
      assert.equal(await page.getByText('No subjects offered yet.').count(), 0, 'never an empty no-subjects list');
    }],
    ['no-next', async page => {
      await page.getByText('No next semester yet.', { exact: true }).waitFor();
    }],
    ['open-dates', async page => {
      await subject(page).waitFor();
      await page.getByText(/^Closes /).waitFor();
    }],
    ['limits', async page => {
      await subject(page).waitFor();
      assert.equal(await totals(page), '0 of 2 subjects · 0 of 6 credits');
      await subject(page, 'DEMO101').check(); await subject(page, 'DEMO102').check();
      assert.equal(await totals(page), '2 of 2 subjects · 6 of 6 credits');
      await subject(page, 'DEMO202').click();
      await page.getByRole('alert').filter({ hasText: 'You can pick at most 2 subjects and 6 credits for this semester.' }).waitFor();
      assert.equal(await subject(page, 'DEMO202').isChecked(), false, 'a pick beyond the limit is blocked');
      assert.equal(await totals(page), '2 of 2 subjects · 6 of 6 credits');
      await page.getByRole('button', { name: 'Clear Group 1' }).click();
      assert.equal(await totals(page), '1 of 2 subjects · 3 of 6 credits');
    }],
    ['closed', async page => {
      await page.getByText(/^Selection closed on .*Your picks are read-only\./).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Edit offerings' }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Review offerings' }).count(), 0);
      assert.equal(await page.locator('input[type="radio"], input[type="checkbox"]').count(), 0);
      assert.equal(await page.locator('.offerings-review-list').getByText('DEMO101', { exact: true }).count(), 1, 'saved picks stay visible');
      assert.equal(await page.locator('.offerings-steps').count(), 0);
    }],
    ['withdrawn', async page => {
      await subject(page).waitFor();
      const note = page.getByRole('status').filter({ hasText: 'Withdrawn by coordinator' });
      await note.waitFor();
      assert.match(await note.innerText(), /DEMO999/);
      assert.equal(await subject(page, 'DEMO999').count(), 0, 'a withdrawn subject is not in the offered list');
    }],
  ];
  for (const [scenario, verify] of windowStates) {
    for (const width of [1280, 375]) {
      await check('window state ' + scenario + ' at ' + width + 'px', async page => {
        await page.goto(base + '/test?scenario=' + scenario);
        await verify(page); await noOverflow(page);
        await page.screenshot({ path: resolve(artifacts, 'window-' + scenario + (width === 1280 ? '-desktop' : '-375') + '.png'), fullPage: true });
      }, width);
    }
  }
  await check('a save rejected as no longer offered reloads instead of keeping a stale draft', async page => {
    await page.goto(base + '/test?scenario=reject-save');
    await subject(page).check(); await review(page); await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByText('A subject you picked is no longer offered. Reload offerings.').first().waitFor();
    assert.equal(await subject(page).isChecked(), false, 'the draft is dropped after the reload');
  });
  for (const [scenario, link] of [['forbidden', null], ['profile', 'Complete academic profile'], ['session', 'Sign in']]) {
    await check(scenario + ' renders safe recovery without private catalogue', async page => {
      await page.goto(base + '/test?scenario=' + scenario);
      await page.getByRole('alert').waitFor();
      assert.equal(await subject(page).count(), 0);
      if (link) await page.getByRole('link', { name: link, exact: true }).waitFor();
    });
  }
  await check('loading, missing catalogue and missing semesters have explicit states', async page => {
    await page.goto(base + '/test?scenario=loading');
    await page.getByRole('status').filter({ hasText: 'Loading…' }).waitFor();
    await page.goto(base + '/test?scenario=empty-catalogue');
    await page.getByRole('heading', { name: 'No subjects offered yet.' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Review offerings' }).isDisabled(), true);
    await page.goto(base + '/test?scenario=empty-semesters');
    await page.getByRole('heading', { name: 'No semesters configured' }).waitFor();
  });
  for (const width of [320, 375, 768, 800, 1024, 1440]) {
    await check('responsive selection and review at ' + width + 'px', async page => {
      await open(page); await noOverflow(page);
      if (width <= 740) await page.locator('.offerings-mobile-bar').waitFor();
      await subject(page).check(); await review(page); await noOverflow(page);
      if (width === 375) await page.screenshot({ path: resolve(artifacts, 'mobile.png'), fullPage: true });
    }, width);
  }
  await check('category summary and grouped list fit mobile 375px without page overflow', async page => {
    await page.goto(base + '/test?scenario=rich');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await page.getByLabel('Find a subject').waitFor();
    await noOverflow(page);
    assert.equal(await page.locator('.offerings-category-summary').isVisible(), true);
    assert.equal(await page.getByRole('columnheader', { name: 'History' }).count(), 0);
    assert.equal(await page.locator('.offerings-groups').evaluate(element => element.scrollWidth <= element.clientWidth + 1), true, 'grouped list fits mobile width without horizontal scroll');
    await page.screenshot({ path: resolve(artifacts, 'mobile-guided-375.png'), fullPage: true });
    await page.getByLabel('Find a subject').fill('programming');
    await noOverflow(page);
    await page.getByRole('button', { name: 'Review offerings' }).click();
    await noOverflow(page);
  }, 375);
  await check('200 percent equivalent zoom remains usable', async page => {
    await open(page);
    await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
    await subject(page).check(); await review(page); await noOverflow(page);
  }, 1280);
  await check('primary actions and keyboard focus have adequate contrast', async page => {
    await open(page);
    const primary = page.getByRole('button', { name: 'Review offerings' });
    async function contrast(locator, foreground = 'color', background = 'backgroundColor') {
      return locator.evaluate((element, props) => {
        const style = getComputedStyle(element);
        const luminance = color => {
          const channels = color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) / 255)
            .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
          return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
        };
        const backgroundColor = props.background === 'surrounding'
          ? getComputedStyle(element.closest('.offerings-card')).backgroundColor : style[props.background];
        const a = luminance(style[props.foreground]); const b = luminance(backgroundColor);
        return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      }, { foreground, background });
    }
    assert.ok(await contrast(primary) >= 4.5);
    await primary.hover(); assert.ok(await contrast(primary) >= 4.5);
    await primary.focus();
    assert.ok(await contrast(primary, 'outlineColor', 'surrounding') >= 3);
    assert.equal(await primary.evaluate(element => getComputedStyle(element).outlineStyle), 'solid');
  });
  async function authResponses(page, profileState = 'COMPLETE', appRole = 'STUDENT') {
    let offeringRequests = 0;
    let currentSemester = semester1;
    const values = new Map();
    await page.route('**/api/me', route => {
      const user = route.request().headers().authorization?.includes('test_student_b') ? 'test_student_b' : 'test_student_a';
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: {
        clerkUserId: user, appRole, accessStatus: 'ACTIVE', profileState, landingPath: profileState === 'COMPLETE' ? '/student' : '/student/setup',
      } }) });
    });
    await page.route('**/api/semester-offerings*', async route => {
      offeringRequests++;
      const request = route.request();
      const user = request.headers().authorization?.includes('test_student_b') ? 'test_student_b' : 'test_student_a';
      assert.ok(request.headers().authorization?.startsWith('Bearer test-only-'));
      if (request.method() === 'PUT') {
        const input = request.postDataJSON(); values.set(user + input.semesterId, input);
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: input }) });
      }
      const id = new URL(request.url()).searchParams.get('semesterId') ?? currentSemester;
      const context = {
        curriculum: { curriculumId: '401', name: 'Fictional auth integration fixture', programmeName: 'Test programme' },
        subjects: [{ curriculumSubjectId: '101', code: 'DEMO101', name: 'Programming foundations', creditHours: 3 }],
        currentSemesterId: currentSemester,
        semesters: [{ semesterId: semester1, academicYear: '2026/2027', semesterNo: 1 }, { semesterId: semester2, academicYear: '2026/2027', semesterNo: 2 }],
        selection: values.get(user + id) ?? { semesterId: id, curriculumSubjectIds: [] },
      };
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: context }) });
    });
    return { count: () => offeringRequests, setSemester: async id => {
      currentSemester = id;
      // A successful profile PUT clears these academic snapshots in the real profile client.
      await page.evaluate(() => { for (let i = sessionStorage.length - 1; i >= 0; i--) { const key = sessionStorage.key(i); if (key?.startsWith('subject-advisors.academic.v1:')) sessionStorage.removeItem(key); } });
    }, state: () => ({ currentSemester, selections: [...values.entries()] }) };
  }
  await check('production page adapter redirects a signed-out session before offering requests', async page => {
    const fixture = await authResponses(page); await page.goto(base + '/auth-test?scenario=signed-out');
    await page.waitForURL(base + '/sign-in'); assert.equal(fixture.count(), 0);
  });
  await check('production page adapter requires completed profile before offering requests', async page => {
    const fixture = await authResponses(page, 'SETUP_REQUIRED'); await page.goto(base + '/auth-test?scenario=profile');
    await page.waitForURL(base + '/student/setup'); assert.equal(fixture.count(), 0);
  });
  await check('production page adapter denies staff roles without loading offerings', async page => {
    const fixture = await authResponses(page, 'NOT_APPLICABLE', 'COORDINATOR'); await page.goto(base + '/auth-test?scenario=staff');
    await page.getByRole('alert').waitFor(); assert.equal(fixture.count(), 0); assert.equal(await subject(page).count(), 0);
  });
  await check('production page adapter saves and reloads through authenticated client contract', async page => {
    const fixture = await authResponses(page); await page.goto(base + '/auth-test?scenario=allowed');
    await subject(page).check(); await save(page);
    await page.reload(); await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page).waitFor(); assert.equal(await subject(page).isChecked(), true, JSON.stringify(fixture.state()));
  });
  await check('production page adapter retains prior semester offerings when the profile period changes', async page => {
    const fixture = await authResponses(page); await page.goto(base + '/auth-test?scenario=allowed');
    await subject(page).check(); await save(page);
    await fixture.setSemester(semester2); await page.reload(); await subject(page).waitFor(); assert.equal(await subject(page).isChecked(), false);
    await fixture.setSemester(semester1); await page.reload(); await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page).waitFor(); assert.equal(await subject(page).isChecked(), true, JSON.stringify(fixture.state()));
  });
  await check('production page adapter removes the previous student draft on session change', async page => {
    await authResponses(page); await page.goto(base + '/auth-test?scenario=session-switch');
    await subject(page).check(); await page.getByRole('button', { name: 'Switch test student' }).click();
    await page.getByText('No picks yet', { exact: true }).waitFor();
    assert.equal(await subject(page).isChecked(), false);
  });
  // Redesigned panel (S4-P004-017, fable mock): one card, a tile with the set and one button, one subject list; no Other options.
  await check('Combined selection cards preserve saved groups and totals at each width', async page => {
    await page.goto(base + '/test?scenario=saved-example');
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
    await page.getByText('Semester 2 · 2026/2027', { exact: true }).waitFor();
    const summary = await page.locator('.offerings-category-summary').innerText();
    assert.match(summary, /Core\s+5 \/ 8/);
    assert.match(summary, /E1\s+2 \/ 2/);
    assert.match(summary, /E2\s+0 \/ 2/);
    for (const stage of ['saved', 'select', 'review']) {
      if (stage === 'select') await page.getByRole('button', { name: 'Edit offerings' }).click();
      if (stage === 'review') await review(page);
      assert.equal(await totals(page), '3 of 3 subjects · 8 of 12 credits');
      assert.equal(await page.locator('.offerings-summary').count(), stage === 'select' ? 1 : 0);
      if (stage !== 'select') {
        assert.equal(await page.locator('.offerings-review-list > li').count(), 3);
        const rows = page.locator('.offerings-review-list > li');
        assert.equal(await rows.first().getByText('-', { exact: true }).count(), 0);
        await rows.last().getByText('Already taken').waitFor();
        await rows.last().getByText(/Eligible/).waitFor();
        await rows.nth(1).getByText('SECJ3104').waitFor();
        assert.deepEqual(await page.locator('.offerings-review-list > li > span:first-of-type').allTextContents(), ['Group 2', 'No class', 'Group 3']);
      }
      for (const width of [320, 375, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await noOverflow(page);
        await assertReadable(page, stage + width);
        await page.screenshot({ path: resolve(artifacts, stage + width + '.png'), fullPage: true });
      }
    }
  });
  await check('Closed view discards unsaved display changes', async page => {
    await page.clock.install();
    await page.goto(base + '/test?scenario=closing-edit');
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await subject(page, 'DEMO102').check();
    await page.clock.fastForward(91000);
    await page.getByText(/Your picks are read-only/).waitFor();
    assert.equal(await page.locator('.offerings-review-list > li').count(), 1);
    await page.locator('.offerings-review-list').getByText('DEMO101', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(artifacts, 'closed.png'), fullPage: true });
  });
  await check('AI advice: slow feedback, failed refresh and retry', async page => {
    await page.clock.install();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(base + '/test?scenario=advice-slow');
    await page.getByRole('button', { name: 'Advise me' }).click();
    await page.getByText('Finding your best subject combination…').waitFor();
    assert.equal(await page.locator('.offerings-advice-wait strong').evaluate(el => getComputedStyle(el).color), 'rgb(255, 255, 255)');
    await subject(page).check();
    assert.equal(await page.locator('.offerings-advice-track').evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
    const robot = page.locator('.offerings-robot');
    await robot.waitFor();
    const motion = () => robot.locator('g').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).animationName));
    assert.deepEqual(await motion(), ['none', 'none']);
    assert.equal(await page.locator('.offerings-advice-track').evaluate(el => getComputedStyle(el).height), '9px');
    assert.equal(await page.getByText(/Your picks won/).count(), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.deepEqual(await motion(), ['advice-nod', 'advice-blink']);
    await page.locator('.offerings-advice').screenshot({ path: resolve(artifacts, 'robot.png') });
    // Preserve the actual motion as an offline preview alongside the static screenshots.
    const waitPanel = await page.locator('.offerings-advice-wait').evaluate(node => node.outerHTML);
    await writeFile(resolve(artifacts, 'advice-animation.html'),
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>System advice</title><style>' + asset('test.css') +
      'body{margin:0;background:#edf4fc;display:grid;place-items:center;min-height:100vh}.offerings{width:min(100%,760px);box-sizing:border-box}' +
      '</style><main class="offerings"><section class="offerings-card offerings-advice"><div class="offerings-advice-head"><h2>System advice</h2></div>' +
      waitPanel + '</section></main></html>');
    assert.equal(await page.locator('.offerings-advice-track').evaluate(el => getComputedStyle(el, '::before').animationName), 'advice-travel');
    await page.screenshot({ path: resolve(artifacts, 'advice-wait.png'), fullPage: true });
    await page.clock.fastForward(5010);
    await page.getByText('Still working…').waitFor();
    assert.equal(await page.getByText('Finding your best subject combination…').count(), 0);
    await page.setViewportSize({ width: 320, height: 860 });
    await noOverflow(page);
    await page.locator('.offerings-advice').screenshot({ path: resolve(artifacts, 'robot-mobile.png') });
    await subject(page).focus();
    await page.clock.fastForward(2000);
    await page.getByText('Best for next semester').waitFor();
    assert.equal(await subject(page).isChecked(), true);
    assert.equal(await subject(page).evaluate(input => input === document.activeElement), true, 'advice does not steal focus');
    assert.equal(await robot.count(), 0);
    await page.goto(base + '/test?scenario=advice-retry');
    await page.getByRole('button', { name: 'Advise me' }).click();
    await page.getByRole('button', { name: 'Use these picks' }).click();
    await page.getByRole('button', { name: 'Refresh advice' }).click();
    await page.getByRole('button', { name: 'Retry', exact: true }).waitFor();
    await page.getByText('Previous advice').waitFor();
    await page.getByRole('button', { name: 'Undo' }).waitFor();
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh advice' }).waitFor();
    await page.clock.fastForward(6000);
    assert.equal(await page.getByText('Still working…').count(), 0);
  });
  await check('AI advice: one card with the set, Use these picks with Undo, short warning, model credit, offline and none states (S4-P004-017)', async page => {
    await page.goto(base + '/test?scenario=advice');
    await subject(page).waitFor();
    const panel = page.locator('section.offerings-advice');
    await panel.getByText('See the fastest way to graduate.', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Advise me', exact: true }).waitFor();
    // Two presses in the same moment send one request.
    await page.evaluate(() => { const button = document.querySelector('.offerings-advice-run'); button.click(); button.click(); });
    await panel.getByText('Finding your best subject combination…').waitFor();
    await panel.getByText('Best for next semester', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__offeringAdviceCalls.length), 1, 'one request at a time');
    await panel.getByText('3 subjects', { exact: true }).waitFor();
    await panel.getByText('3 subjects · 9 credits', { exact: true }).waitFor();
    await panel.getByText('Finish 2027/2028 – Semester 2', { exact: true }).waitFor();
    assert.equal(await panel.locator('.offerings-advice-plan').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
    assert.equal(await panel.getByRole('button', { name: 'Advise me', exact: true }).count(), 0, 'one primary button after a result');
    await panel.getByRole('button', { name: 'Refresh advice' }).waitFor();
    // No summary paragraph, no Other options, no per-line AI marks; the model is credited once.
    assert.equal(await panel.getByText(/^Take Programming foundations/).count(), 0, 'no summary paragraph');
    assert.equal(await panel.getByText('Other options').count(), 0);
    assert.equal(await panel.locator('.offerings-advice-ai').count(), 0);
    await panel.getByText('Powered by Claude Haiku 5.5 via OpenRouter', { exact: true }).waitFor();
    // One list; the warning is a badge and one short line on its subject.
    const rows = panel.getByRole('list', { name: 'Suggested subjects' }).getByRole('listitem');
    assert.equal(await rows.count(), 3);
    const first = rows.filter({ hasText: 'Programming foundations' });
    await first.getByText('Group 1', { exact: true }).waitFor();
    await rows.filter({ hasText: 'Discrete structures' }).getByText('Group 2', { exact: true }).waitFor();
    await rows.filter({ hasText: 'Database fundamentals' }).getByText('Group 3', { exact: true }).waitFor();
    await first.getByText("Don't postpone", { exact: true }).waitFor();
    await first.getByText('Skip it and you finish 2028/2029 – Semester 1.', { exact: true }).waitFor();
    assert.equal(await panel.getByText(/If you do not take/).count(), 0, 'no long warning sentence');
    await panel.getByText('Check with your coordinator', { exact: true }).waitFor();
    await panel.locator('.offerings-advice-chip').filter({ hasText: 'Computer networks' }).waitFor();
    await noOverflow(page);
    await panel.screenshot({ path: resolve(artifacts, 'advice-compact.png') });
    await page.locator('.offerings-stage-head').screenshot({ path: resolve(artifacts, 'advice-request.png') });
    await page.screenshot({ path: resolve(artifacts, 'advice-desktop.png'), fullPage: true });
    // A different pick, then Review, then Use these picks: the advised set replaces the picks; Undo brings the old picks back.
    await subject(page, 'DEMO304').check();
    await page.getByRole('button', { name: 'Review offerings' }).click();
    await page.getByRole('checkbox', { name: /I confirm my picks/ }).waitFor();
    await panel.getByRole('button', { name: 'Use these picks' }).click();
    await subject(page, 'DEMO101').waitFor();
    for (const code of ['DEMO101', 'DEMO102', 'DEMO202']) assert.equal(await subject(page, code).isChecked(), true, code + ' ticked');
    assert.equal(await subject(page, 'DEMO304').isChecked(), false, 'previous pick replaced');
    await panel.getByText('Added to draft', { exact: true }).waitFor();
    // Review fix: focus moves to Undo instead of falling to the page.
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Undo', 'focus on Undo after applying');
    assert.equal(await page.evaluate(() => window.__offeringSaveCalls.length), 0, 'nothing saved');
    await panel.getByRole('button', { name: 'Undo' }).click();
    assert.equal(await subject(page, 'DEMO304').isChecked(), true, 'Undo restores the previous picks');
    assert.equal(await subject(page, 'DEMO101').isChecked(), false);
    await panel.getByRole('button', { name: 'Use these picks' }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Use these picks', 'focus back on Use these picks after Undo');
    assert.equal(await page.evaluate(() => window.__offeringSaveCalls.length), 0, 'still nothing saved');
    // Review fix: a hand edit after applying ends the applied state, so Undo can't throw it away.
    await panel.getByRole('button', { name: 'Use these picks' }).click();
    await page.getByRole('button', { name: 'Clear Group 3' }).click();
    assert.equal(await panel.getByRole('button', { name: 'Undo' }).count(), 0, 'no Undo once the picks were edited');
    await panel.getByRole('button', { name: 'Use these picks' }).waitFor();
    // Review fix: after saving, the panel no longer says "Added to draft" or offers Undo; Saved view shows each subject's group.
    await panel.getByRole('button', { name: 'Use these picks' }).click();
    await save(page);
    await page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO101' }).getByText('Group 1', { exact: true }).waitFor();
    await page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO102' }).getByText('Group 2', { exact: true }).waitFor();
    await page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO202' }).getByText('Group 3', { exact: true }).waitFor();
    assert.equal(await panel.getByText('Added to draft').count(), 0, 'saved');
    assert.equal(await panel.getByRole('button', { name: 'Undo' }).count(), 0, 'nothing to undo after saving');
    await page.goto(base + '/test?scenario=advice-unavailable');
    await page.locator('section.offerings-advice').getByRole('button', { name: 'Advise me', exact: true }).click();
    await page.getByRole('button', { name: 'Use these picks' }).waitFor();
    assert.equal(await page.getByText(/AI is offline/).count(), 0, 'no offline notice: it is system advice (hotfix)');
    assert.equal(await page.getByText(/^Powered by/).count(), 0, 'no model credit without AI text');
    await page.goto(base + '/test?scenario=advice-none');
    await page.locator('section.offerings-advice').getByRole('button', { name: 'Advise me', exact: true }).click();
    await page.getByText('No approved subjects to advise on yet.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Use these picks' }).count(), 0);
    assert.equal(await page.getByText(/AI is offline/).count(), 0);
    await page.goto(base + '/test?scenario=closed');
    await page.getByText(/Selection closed on/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Advise me', exact: true }).count(), 0, 'hidden when selection is not open');
  });
  await check('AI advice: the i button shows how the advice is chosen, in plain steps (S4-P004-018)', async page => {
    await page.goto(base + '/test?scenario=advice');
    await subject(page).waitFor();
    const panel = page.locator('section.offerings-advice');
    const info = panel.getByRole('button', { name: 'How the advice works' });
    const colours = button => button.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
    const run = panel.getByRole('button', { name: 'Advise me', exact: true });
    await run.hover();
    const hover = await colours(run);
    await info.hover();
    assert.deepEqual(await colours(info), hover);
    assert.equal(await info.getAttribute('aria-expanded'), 'false');
    assert.equal(await panel.getByRole('region', { name: 'How the advice works' }).count(), 0);
    // aria-controls always names an element in the page, open or closed (review).
    assert.equal(await page.locator('#' + await info.getAttribute('aria-controls')).count(), 1, 'aria-controls target exists while closed');
    await info.click();
    assert.equal(await info.getAttribute('aria-expanded'), 'true');
    const how = panel.getByRole('region', { name: 'How the advice works' });
    assert.deepEqual(await how.getByRole('listitem').allInnerTexts(), [
      'Only subjects your coordinator approved that you can take now.',
      'Every mix that fits your subject and credit limits is tried.',
      'The mix that lets you graduate soonest wins.',
      'If two mixes tie: subjects that lead to longer chains of later subjects, then compulsory ones, then more credits.',
      'AI only writes the short reasons. It does not choose the subjects.',
    ]);
    await how.getByText('Finish dates assume later semesters offer every subject.', { exact: true }).waitFor();
    // Works before and after a result, and closes with the same button.
    await panel.getByRole('button', { name: 'Advise me', exact: true }).click();
    await panel.getByText('Best for next semester', { exact: true }).waitFor();
    await how.waitFor();
    await info.click();
    assert.equal(await panel.getByRole('region', { name: 'How the advice works' }).count(), 0);
    await info.click();
    await page.setViewportSize({ width: 320, height: 900 });
    await noOverflow(page);
    // After a result the header is one row at 320: refresh and the collapse arrow sit beside the title.
    const [title, toggle] = [await page.locator('#offerings-advice-heading').boundingBox(), await panel.locator('.offerings-advice-toggle').boundingBox()];
    assert.ok(Math.abs((title.y + title.height / 2) - (toggle.y + toggle.height / 2)) < 12, 'collapse arrow on the title row');
    await page.screenshot({ path: resolve(artifacts, 'advice-how-320.png'), fullPage: true });
  });
  await check('System advice: heading, raised-hand mark and Advise me button (hotfix)', async page => {
    await page.goto(base + '/test?scenario=advice'); await subject(page).waitFor();
    const panel = page.locator('section.offerings-advice');
    await panel.getByRole('heading', { name: 'System advice', level: 2 }).waitFor();
    assert.equal(await panel.locator('.offerings-advice-mark svg[data-icon="hand"]').count(), 1, 'raised-hand mark');
    await panel.getByRole('button', { name: 'Advise me', exact: true }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Hide advice', exact: true }).count() + await panel.getByRole('button', { name: 'Show advice', exact: true }).count(), 1, 'toggle says advice, not AI advice');
  });
  await check('AI advice header fits 320px before a result, on one line (review fix, S4-P004-017)', async page => {
    await page.goto(base + '/test?scenario=advice');
    await subject(page).waitFor();
    const head = page.locator('.offerings-advice-head');
    assert.ok(await head.evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'no header overflow');
    assert.ok((await page.locator('#offerings-advice-heading').boundingBox()).height < 40, 'AI advice on one line');
    await noOverflow(page);
  }, 320);
  for (const dark of [false, true]) await check('AI advice fits mobile 375px' + (dark ? ' in dark mode' : '') + ' (S4-P004-017)', async page => {
    await page.goto(base + '/test?scenario=advice');
    await subject(page).waitFor();
    if (dark) await page.evaluate(() => document.body.classList.add('student-dark'));
    await page.getByRole('button', { name: 'Advise me', exact: true }).click();
    await page.getByText('Best for next semester', { exact: true }).waitFor();
    await noOverflow(page);
    await page.locator('.offerings-advice').screenshot({ path: resolve(artifacts, dark ? 'compact-dark.png' : 'compact-phone.png') });
    // The summary stacks above the list on phones.
    const tile = await page.locator('.offerings-advice-plan').boundingBox(), list = await page.getByRole('list', { name: 'Suggested subjects' }).boundingBox();
    assert.ok(tile.y + tile.height <= list.y + 1, 'tile above the list');
    await page.screenshot({ path: resolve(artifacts, dark ? 'advice-mobile-dark.png' : 'advice-mobile.png'), fullPage: true });
    await page.getByRole('button', { name: 'Use these picks' }).click();
    const undo = page.getByRole('button', { name: 'Undo' });
    await undo.waitFor();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    assert.ok(await undo.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return document.activeElement === el && rect.top >= 0 && rect.bottom <= innerHeight;
    }), 'Undo stays focused and visible after applying advice');
  }, 375);
  await check('offering groups: grouped fieldsets, radio swap at max limit, Clear button, No class checkbox, and Not ready yet (S4-P004-027)', async page => {
    await page.goto(base + '/test?scenario=groups');
    await subject(page, 'DEMO101').waitFor();
    await page.getByText('Choose up to one per group.', { exact: true }).waitFor();
    const colours = await page.locator('fieldset[data-offering-group] legend').evaluateAll(items => items.map(item => getComputedStyle(item).backgroundColor));
    assert.equal(new Set(colours).size, 4, 'three timetable groups and No class have different colours');
    assert.equal(await page.locator('fieldset[data-offering-group="1"]').count(), 1);
    assert.equal(await page.locator('fieldset[data-offering-group="2"]').count(), 1);
    assert.equal(await page.locator('fieldset[data-offering-group="3"]').count(), 1);
    assert.equal(await page.locator('fieldset[data-offering-group="NONE"]').count(), 1);
    // Not set subject renders without an input and displays "Not ready yet."
    const notSetRow = page.locator('.offerings-subject-row[data-subject="DEMO304"]');
    await notSetRow.getByText('Not ready yet.', { exact: true }).waitFor();
    assert.equal(await notSetRow.locator('input').count(), 0, 'no pick control for Not set');

    // Fill all 3 slots: Group 1 (DEMO101), Group 2 (DEMO102), Group 3 (DEMO202).
    await subject(page, 'DEMO101').check();
    await subject(page, 'DEMO102').check();
    await subject(page, 'DEMO202').check();
    assert.equal(await totals(page), '3 of 3 subjects · 9 of 10 credits');

    // Swapping within Group 1 at 3/3 subjects succeeds (net change 0, not blocked as 4/3).
    await subject(page, 'DEMO203').check();
    assert.equal(await subject(page, 'DEMO203').isChecked(), true);
    assert.equal(await subject(page, 'DEMO101').isChecked(), false);
    assert.equal(await totals(page), '3 of 3 subjects · 9 of 10 credits');

    // No class checkbox counts toward the 3-subject limit.
    await subject(page, 'SECJ3032').click();
    await page.getByRole('alert').filter({ hasText: 'You can pick at most 3 subjects and 10 credits for this semester.' }).waitFor();
    assert.equal(await subject(page, 'SECJ3032').isChecked(), false);

    // Clear Group 3, then pick No class (SECJ3032) cleanly.
    await page.getByRole('button', { name: 'Clear Group 3' }).click();
    assert.equal(await subject(page, 'DEMO202').isChecked(), false);
    await subject(page, 'SECJ3032').check();
    assert.equal(await subject(page, 'SECJ3032').isChecked(), true);
    assert.equal(await totals(page), '3 of 3 subjects · 9 of 10 credits');

    // Review and Saved show each subject's group pill.
    await review(page);
    await page.locator('.offerings-review-list > li').filter({ hasText: 'DEMO203' }).getByText('Group 1', { exact: true }).waitFor();
    await page.locator('.offerings-review-list > li').filter({ hasText: 'SECJ3032' }).getByText('No class', { exact: true }).waitFor();
    await page.screenshot({ path: resolve(artifacts, 'groups-review-desktop.png'), fullPage: true });
    await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByRole('button', { name: 'Edit offerings' }).waitFor();
  });

  await check('offering groups: saved clash shows red group, blocks Review with reason, and Keep this one resolves it (S4-P004-027)', async page => {
    await page.goto(base + '/test?scenario=group-clash');
    await page.locator('fieldset[data-offering-group="1"].is-clash').waitFor();
    await page.getByText('These now clash. Keep one.', { exact: true }).waitFor();
    await page.getByText('Keep one subject per group before reviewing.', { exact: true }).first().waitFor();
    assert.equal(await page.getByRole('button', { name: 'Review offerings' }).isDisabled(), true, 'Review is blocked while clashing');
    await page.screenshot({ path: resolve(artifacts, 'groups-clash-desktop.png'), fullPage: true });
    await page.getByRole('button', { name: 'Keep DEMO101 in Group 1' }).click();
    assert.equal(await page.locator('fieldset[data-offering-group="1"].is-clash').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Review offerings' }).isDisabled(), false, 'Review unlocks once resolved');
    assert.equal(await subject(page, 'DEMO101').isChecked(), true);
    assert.equal(await subject(page, 'DEMO102').isChecked(), false);
  });

  await check('offering groups: 409 PICK_GROUP_CLASH reloads groups while preserving draft and names the moved subject (S4-P004-027)', async page => {
    await page.goto(base + '/test?scenario=stale-group-clash');
    await subject(page, 'DEMO101').check();
    await subject(page, 'DEMO201').check();
    await subject(page, 'DEMO202').check();
    await review(page);
    await confirmation(page).check();
    await page.getByRole('button', { name: 'Confirm and save' }).click();
    // Reload preserves all 3 drafted picks, returns to select mode, and flags Group 1 clash naming DEMO201.
    await page.locator('.offerings-clash-banner').getByText(/DEMO201 moved to Group 1/).waitFor();
    await page.locator('fieldset[data-offering-group="1"].is-clash').waitFor();
    assert.equal(await subject(page, 'DEMO202').isChecked(), true, 'unrelated draft pick DEMO202 is preserved');
    await page.getByRole('button', { name: 'Keep DEMO101 in Group 1' }).click();
    await save(page);
    const calls = await page.evaluate(() => window.__offeringSaveCalls);
    assert.deepEqual(calls.at(-1).curriculumSubjectIds.sort(), ['101', '104']);
  });

  await check('offering groups: retained Not set pick can stay or be removed, and cannot be re-picked once removed (S4-P004-027)', async page => {
    await page.goto(base + '/test?scenario=group-not-set-saved');
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    const notSetRow = page.locator('.offerings-subject-row[data-subject="DEMO304"]');
    await notSetRow.getByText('Picked earlier · Not ready for new picks', { exact: true }).waitFor();
    await subject(page, 'DEMO101').check();
    await save(page);
    const firstCalls = await page.evaluate(() => window.__offeringSaveCalls);
    assert.deepEqual(firstCalls.at(-1).curriculumSubjectIds.sort(), ['101', '110']);
    // Removing DEMO304 turns it into "Not ready yet." with no input so it cannot be re-picked.
    await page.getByRole('button', { name: 'Edit offerings' }).click();
    await notSetRow.getByRole('button', { name: 'Remove DEMO304' }).click();
    await notSetRow.getByText('Not ready yet.', { exact: true }).waitFor();
    assert.equal(await notSetRow.locator('input').count(), 0);
  });

  for (const width of [320, 375]) {
    for (const dark of [false, true]) {
      await check(`offering groups: phone sticky bottom bar at ${width}px${dark ? ' in dark mode' : ''} (S4-P004-027)`, async page => {
        await page.goto(base + '/test?scenario=groups');
        await subject(page, 'DEMO101').waitFor();
        if (dark) await page.evaluate(() => document.body.classList.add('student-dark'));
        const mobileBar = page.locator('.offerings-mobile-bar');
        await mobileBar.waitFor();
        await subject(page, 'DEMO101').check();
        await mobileBar.getByText('1 / 3 subject · 3 credits', { exact: true }).waitFor();
        await noOverflow(page);
        if (width === 375) await page.screenshot({ path: resolve(artifacts, dark ? 'groups-mobile-dark.png' : 'groups-mobile.png'), fullPage: true });
        await mobileBar.getByRole('button', { name: 'Review', exact: true }).click();
        await page.getByRole('checkbox', { name: /I confirm my picks/ }).waitFor();
        await noOverflow(page);
      }, width);
    }
  }

  assert.deepEqual(consoleErrors, []);
  console.log(`${passed} browser checks passed. Screenshots: dist-offerings/review/. Fictional fixtures only.`);
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
