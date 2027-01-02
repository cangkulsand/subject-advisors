import { decisions, labels, unverifiedDefinition, type RuleAdvice, type Decision } from './catalogue';
import { normalRules, primaryRules, ruleGuide } from './presentation';
import { classesText, reason } from './copy';

const header = 'Code | Decision | Classes | Reason\n--- | --- | --- | ---';
const cell = (s: string) => s.replace(/[|\r\n]/g, ' ').trim();
export function comparisonPrompt(data: RuleAdvice, mode: 'DATA_ONLY' | 'WITH_RULES') {
  const short = data.targetType === 'SHORT';
  const columns = ['Code','Subject','Eligible','Unverified','Near graduation','Waiting on a prerequisite','Minimum',
    'Break-even','Normal max','Exception max','Scheduled class','Excluded','Allowed this semester','Core','Later subjects requiring it'];
  if (short) columns.push('Short only');
  const lines = [
    'Decide for each subject whether to Offer, Offer as exception, Needs a check or Do not offer. Give class sizes and one short reason.',
    'Target semester type is ' + data.targetType + '. Eligible students meet the requirements.',
    unverifiedDefinition + ' Count them separately from students who have not met a prerequisite.',
    'Near graduation counts eligible students within ' + data.settings.nearGraduationSemesters + ' semesters of finishing. Students waiting on a prerequisite are blocked.',
    'Minimum is the enrollment threshold. Break-even is the class size needed to cover costs. Normal and exception maxima are per class. Missing limits are marked none.',
    'Later subjects count direct mandatory dependencies.',
    ...(short ? ['Short only means the subject runs only in short semesters.'] : []),
  ];
  if (mode === 'WITH_RULES') lines.push('', ruleGuide,
    ...(short ? primaryRules : normalRules).map(rule => rule.id + ' ' + rule.title + ' — ' + rule.description));
  lines.push('', columns.join(' | '), columns.map(() => '---').join(' | '));
  // No implicit priority signal or saved decisions in either benchmark.
  for (const s of [...data.subjects].sort((a,b) => a.subjectCode.localeCompare(b.subjectCode))) {
    const f = s.facts, r = f.rule;
    lines.push([cell(s.subjectCode),cell(s.subjectName),f.eligible,f.uncertain,f.nearGraduation,f.blocked,
      r?.minimum ?? 'none',r?.breakEven ?? 'none',r?.normal ?? 'none',r?.exception ?? 'none',
      f.scheduled,f.excluded,!f.semesterTypeExcluded,f.core,f.unlocks,...(short ? [f.shortOnly] : [])].join(' | '));
  }
  return [...lines, '', 'Answer only with a table. Use a comma-separated list of class sizes or a dash for no classes.', header].join('\n');
}
export function resultTable(data: RuleAdvice) {
  return [header, ...data.subjects.map(s => [cell(s.subjectCode),labels[s.decision],classesText(s.classSizes) || '–',
    cell(reason(s,data.targetType))].join(' | '))].join('\n');
}

export interface ResultRow { code: string; decision: Decision | null; classes: number[] | null; reason: string }
function sizes(value: string): number[] | null {
  if (/^(?:[-–—]|none|0|no classes|n\/a)?$/i.test(value)) return [];
  const parts = value.replace(/^\d+ classes\s*\((.*)\)$/i,'$1').split(/,|\band\b/i);
  const result: number[] = [];
  for (const part of parts) {
    const match = /^(?:(\d+)\s*(?:x|×|class(?:es)? of)\s*)?(\d+)$/i.exec(part.trim());
    if (!match) return null;
    const count = parts.length > 1 && /classes of/i.test(part) ? 1 : Number(match[1] ?? 1);
    const size = Number(match[2]);
    if (count < 1 || count + result.length > 10000 || size < 1 || !Number.isSafeInteger(size)) return null;
    for (let i = 0; i < count; i++) result.push(size);
  }
  return result.sort((a,b) => b-a);
}
export function parseResultTable(text: string): ResultRow[] {
  const result: ResultRow[] = [];
  const seen = new Set<string>();
  let table = false;
  for (const line of text.split(/\r?\n/)) {
    const cells = line.trim().replace(/^\||\|$/g,'').replace(/\*\*/g,'').split('|').map(s => s.trim());
    if (cells.slice(0,4).join(' ').toLowerCase() === 'code decision classes reason') { table = true; continue; }
    if (!table || /^:?-+:?$/.test(cells[0]!)) continue;
    if (cells.length < 4) break;
    const code = cells[0]!.toUpperCase();
    if (!code || seen.has(code)) throw new Error('Missing or duplicate code ' + code);
    seen.add(code);
    result.push({ code, decision: decisions.find(d => labels[d].toLowerCase() === cells[1]!.toLowerCase()) ?? null,
      classes: sizes(cells[2]!), reason: cells.slice(3).join('|') });
  }
  return result;
}
const percent = (n: number, total: number) => total ? Math.round(100*n/total) : null;
export function compareResults(rules: ResultRow[], other: ResultRow[]) {
  const expected = new Set(rules.map(r => r.code));
  const actual = new Map(other.map(r => [r.code,r]));
  const rows = rules.flatMap(r => {
    const o = actual.get(r.code);
    if (!o) return [];
    return [{ code: r.code, rule: r.decision, other: o.decision, sameDecision: !!r.decision && r.decision === o.decision,
      sameClasses: !!r.classes && !!o.classes && r.classes.join() === o.classes.join() }];
  });
  return { rows, decisionAgreement: percent(rows.filter(r => r.sameDecision).length,rows.length),
    classAgreement: percent(rows.filter(r => r.sameClasses).length,rows.length),
    missing: rules.filter(r => !actual.has(r.code)).map(r => r.code), extra: other.filter(r => !expected.has(r.code)).map(r => r.code) };
}
export function chatgptConsistency(runs: ResultRow[][]) {
  const indexes = runs.map(run => new Map(run.map(r => [r.code,r.decision])));
  const common = (runs[0] ?? []).filter(r => indexes.every(index => index.has(r.code)));
  return percent(common.filter(r => r.decision && indexes.every(index => index.get(r.code) === r.decision)).length, common.length);
}
