import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AdviceRulesDialog } from './AdviceRulesPage';
import { SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { decisions, labels, stageIds, stages, type RuleAdvice, type Recommendation, type Decision } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { advisedStatus, classesText, explanation, reason, warnings } from '../../../../../packages/shared/src/forecasting/rule-advice/copy';
import { offeringGroupLabel } from '../../../../../packages/shared/src/offerings/groups';
import type { SubjectRow } from './ForecastsPage';
import { ReadOnlyDialog } from './coordinator-ui';
import { comparisonPrompt, resultTable } from '../../../../../packages/shared/src/forecasting/rule-advice/compare';
import { ADVICE_COMPARE_ENABLED } from './compare-visibility';
import './rule-advice.css';

export interface AdviceActions {
  rows: SubjectRow[]; editable: boolean; onPick: (code: string) => void;
  decide: (row: SubjectRow, status: 'APPROVED' | 'REMOVED', close?: () => void) => ReactNode;
}
function Badge({ decision }: { decision: Decision }) {
  const icon = { OFFER: '✓', OFFER_EXCEPTION: '⚑', CHECK: '?', DO_NOT_OFFER: '–' };
  return <span className={'ra-badge ra-' + decision}><span aria-hidden="true">{icon[decision]}</span>{labels[decision]}</span>;
}
function Trace({ subject: s, data, row, close, action }: {
  subject: Recommendation; data: RuleAdvice; row: SubjectRow | undefined; close: () => void; action: ReactNode;
}) {
  const { lines, flags } = explanation(s, row?.status ?? 'PENDING', data.targetType, data.subjects.indexOf(s) + 1, data.subjects.length);
  const f = s.facts, c = f.rule;
  const [showRules, setShowRules] = useState(false);
  return <><ReadOnlyDialog title={s.subjectName} onClose={close}>
    <div className="ra-trace">
      <div className="ra-summary"><strong>{s.subjectCode}</strong><Badge decision={s.decision}/>{classesText(s.classSizes)}</div>
      <dl className="ra-facts">
        <div><dt>Eligible</dt><dd>{f.eligible}</dd></div><div><dt>Uncertain</dt><dd>{f.uncertain}</dd></div>
        <div><dt>Near graduation</dt><dd>{f.nearGraduation}</dd></div><div><dt>Waiting on a prerequisite</dt><dd>{f.blocked}</dd></div>
      </dl>
      <p>{c ? `Minimum ${c.minimum} · Break-even ${c.breakEven} · Normal ${c.normal} · Exception ${c.exception ?? 'not set'}` : f.problem ?? 'No scheduled class'}</p>
      {stageIds.map((ids, i) => {
        const skipped: string[] = [];
        const steps = ids.map(id => {
          const outcome = s.trace.find(t => t.id === id)?.outcome;
          if (outcome === 'SKIPPED' && !(id === 'R13' && lines.R13)) { skipped.push(id); return null; }
          const warning = flags.some(flag => flag.id === id);
          const matched = i !== 4 && outcome === 'MATCHED';
          return <li key={id} className={warning ? 'ra-warn' : matched ? 'ra-hit' : ''}>
            <b>{id}</b><span>{warning ? 'Warning · ' : matched ? '✓ ' : ''}{lines[id]}</span>
          </li>;
        });
        return <section key={i}><h3>{stages[i]}</h3><ul>{steps}
          {skipped.length > 0 && <li className="ra-skipped">Not checked · {skipped.join(', ')}</li>}</ul></section>;
      })}
      <footer><button type="button" className="ra-why" aria-haspopup="dialog" onClick={() => setShowRules(true)}>All rules</button>{action}</footer>
    </div>
  </ReadOnlyDialog>
    {showRules && <AdviceRulesDialog highlight={s.decidedBy} onClose={() => setShowRules(false)}/>}
  </>;
}

function Comparison({ data }: { data: RuleAdvice }) {
  const [message, setMessage] = useState('');
  async function copy(value: string) {
    setMessage('');
    try { await navigator.clipboard.writeText(value); setMessage('Copied'); }
    catch { setMessage('Allow clipboard access and try again.'); }
  }
  return <details className="ra-comparison">
    <summary>Compare results</summary>
    <p>Copy aggregate subject data or the full results. No student names or IDs are included.</p>
    <button type="button" className="ra-table" onClick={() => void copy(comparisonPrompt(data,'DATA_ONLY'))}>Copy data</button>
    <button type="button" className="ra-table" onClick={() => void copy(comparisonPrompt(data,'WITH_RULES'))}>Copy data with rules</button>
    <button type="button" className="ra-table" onClick={() => void copy(resultTable(data))}>Copy result</button>
    <span role="status">{message}</span>
  </details>;
}

function group(s: Recommendation) {
  return s.level <= 2 ? 'Students near graduation' : s.level <= 5 ? 'Offer' : labels[s.decision];
}

export function RuleResults({ data, rows, editable, onPick, decide }: AdviceActions & { data: RuleAdvice }) {
  const [filter, setFilter] = useState('ALL'), [all, setAll] = useState(false);
  const [current, setCurrent] = useState<Recommendation | null>(null);
  const focusAfterSave = useRef<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const byId = new Map(rows.map(r => [r.subjectId, r]));
  const matching = data.subjects.filter(s => filter === 'ALL' || filter === s.decision);
  const visible = all ? matching : matching.slice(0, 10);
  const options = [{ value: 'ALL', label: 'All ' + data.subjects.length }, ...decisions.map(d => ({
    value: d, label: (d === 'OFFER_EXCEPTION' ? 'Exception' : labels[d]) + ' ' + data.counts[d],
  }))];
  useLayoutEffect(() => {
    const id = focusAfterSave.current;
    if (!id || current) return;
    const why = list.current?.querySelector<HTMLButtonElement>('[data-why="' + id + '"]');
    // Wait for the saved badge to replace the action. Saving also causes a render.
    if (why?.parentElement?.querySelector('.ra-saved')) {
      if (document.activeElement === document.body) why.focus({ preventScroll: true });
      focusAfterSave.current = null;
    } else if (!why) focusAfterSave.current = null;
  }, [rows, current]);
  const action = (s: Recommendation, row: SubjectRow, inDialog = false) => {
    const expected = advisedStatus(s.decision);
    const close = inDialog ? () => setCurrent(null) : undefined;
    if (!editable || (expected === row.status && !(row.status === 'APPROVED' && row.effectiveGroup === null))) {
      return <span className="ra-saved">{row.status === 'APPROVED' ? '✓ Approved · ' + offeringGroupLabel(row.effectiveGroup, 'coordinator')
        : row.status === 'REMOVED' ? 'Not offered' : 'Pending'}</span>;
    }
    if (!expected) return <button type="button" className="ra-table" onClick={() => { close?.(); onPick(s.subjectCode); }}>Show in table</button>;
    return <div onFocus={() => { focusAfterSave.current = s.subjectId; }}>{decide(row, expected, close)}</div>;
  };
  const traceRow = current ? byId.get(current.subjectId) : undefined;
  return <div className="ra-results" ref={list}>
    <TableToolbar label="Advice filters"><SegmentedFilter label="Show advice" options={options} value={filter}
      onChange={value => { setFilter(value); setAll(false); }}/></TableToolbar>
    <span className="ra-sr" role="status">{matching.length} subjects</span>
    {!matching.length && <p>{data.subjects.length ? 'No subjects here.' : 'No students in this scope yet.'}</p>}
    {[...new Set(visible.map(group))].map(heading => <section key={heading}>
      <h3>{heading}</h3>
      <ul className="ra-list">{visible.filter(s => group(s) === heading).map(s => {
        const row = byId.get(s.subjectId);
        const flags = warnings(s, row?.status ?? 'PENDING');
        return <li key={s.subjectId} data-subject={s.subjectCode}>
          {row ? <button className="ra-subject" type="button" onClick={() => onPick(s.subjectCode)}>
            <strong>{s.subjectName}</strong><span>{s.subjectCode}</span>
          </button> : <div className="ra-subject"><strong>{s.subjectName}</strong><span>{s.subjectCode}</span></div>}
          <div><Badge decision={s.decision}/><div className="ra-sizes">{classesText(s.classSizes)}</div></div>
          <div className="ra-reason">{reason(s, data.targetType)}
            {flags.length > 0 && <div className="ra-flags">{flags.map(w => <span key={w.id}>⚠ {w.text}</span>)}</div>}
          </div>
          <div className="ra-actions">{row && action(s, row)}<button type="button" className="ra-why" data-why={s.subjectId}
            aria-haspopup="dialog" aria-label={'Why ' + labels[s.decision] + ' for ' + s.subjectCode} onClick={() => setCurrent(s)}>Why?</button></div>
        </li>;
      })}</ul>
    </section>)}
    {matching.length > 10 && !all && <button type="button" className="ra-more" onClick={() => setAll(true)}>Show all {matching.length}</button>}
    {ADVICE_COMPARE_ENABLED && data.subjects.length > 0 && <Comparison data={data}/>}
    {current && <Trace data={data} subject={current} row={traceRow} action={traceRow && action(current, traceRow, true)} close={() => setCurrent(null)}/>}
  </div>;
}
