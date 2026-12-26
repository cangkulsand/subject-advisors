// Offline study helper. Reads local tables only.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';

const args = process.argv.slice(2);
const out = args.indexOf('--out');
if ((out !== -1 && out !== args.length - 2) || (out < 0 ? args.length : out) < 2) {
  throw new Error('Usage: node tools/coordinator/compare-advice.mjs rules.md run1.md [run2.md ...] [--out report.md]');
}
const output = out < 0 ? undefined : args.splice(out,2)[1];
const source = new URL('../../packages/shared/src/forecasting/rule-advice/compare.ts', import.meta.url);
const bundle = await build({ entryPoints: [fileURLToPath(source)], bundle: true, write: false, platform: 'node', format: 'esm' });
const { parseResultTable, compareResults, chatgptConsistency } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const [rules,...runs] = await Promise.all(args.map(async file => {
  const rows = parseResultTable(await readFile(file, 'utf8'));
  if (!rows.length) throw new Error('No Code | Decision | Classes | Reason table in ' + file);
  return rows;
}));
const pct = n => n === null ? 'n/a' : n + '%';
const summary = [];
const results = runs.map((run,i) => {
  const c = compareResults(rules,run);
  summary.push('Run ' + (i+1) + ' · ' + c.rows.length + ' shared subjects · decisions ' + pct(c.decisionAgreement) +
    ' · classes ' + pct(c.classAgreement) + ' · missing ' + (c.missing.join(', ') || 'none') + ' · extra ' + (c.extra.join(', ') || 'none'));
  return new Map(c.rows.map(row => [row.code,row]));
});
if (runs.length > 1) summary.push('Decision consistency across runs ' + pct(chatgptConsistency(runs)));
const columns = ['Code','Rules',...runs.map((_,i) => 'ChatGPT run ' + (i+1)),'Same decision','Same classes','Who is right'];
const display = row => row ? (row.decision?.replaceAll('_',' ') ?? 'Unknown') +
  (row.classes === null ? ' (unknown sizes)' : row.classes.length ? ' (' + row.classes.join(', ') + ')' : '') : 'Missing';
const indexes = runs.map(run => new Map(run.map(row => [row.code,row])));
const report = [columns.join(' | '),columns.map(() => '---').join(' | ')];
for (const row of rules) {
  const flags = key => results.map(result => !result.has(row.code) ? '–' : result.get(row.code)[key] ? 'Yes' : 'No').join(', ');
  report.push([row.code,display(row),...indexes.map(index => display(index.get(row.code))),flags('sameDecision'),flags('sameClasses'),' '].join(' | '));
}
const text = [...report,'',...summary].join('\n') + '\n';
if (output) await writeFile(output,text,{ flag: 'wx' });
console.log(output ? summary.join('\n') : text);
