import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { AdviceRulesDialog } from './AdviceRulesPage';
import { IconButton } from '../../components/icon-button/IconButton';
import { SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { decisions, labels, unverifiedDefinition, type RuleAdvice, type Recommendation, type Decision } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { primaryExplanation } from '../../../../../packages/shared/src/forecasting/rule-advice/presentation';
import { advisedStatus, classesText, reason, warnings } from '../../../../../packages/shared/src/forecasting/rule-advice/copy';
import { approvedOfferingLabel } from '../../../../../packages/shared/src/offerings/groups';
import type { GroupSuggestions } from './useGroupSuggestions';
import type { SubjectRow } from './ForecastsPage';
import { ReadOnlyDialog } from './coordinator-ui';
import { comparisonPrompt, resultTable } from '../../../../../packages/shared/src/forecasting/rule-advice/compare';
import { ADVICE_COMPARE_ENABLED } from './compare-visibility';
import './rule-advice.css';

export interface AdviceActions {
  groups: GroupSuggestions; saving: boolean;
  rows: SubjectRow[]; editable: boolean; onPick: (code: string) => void;
  decide: (row: SubjectRow, status: 'APPROVED' | 'REMOVED', close?: () => void) => ReactNode;
}
function Badge({ decision }: { decision: Decision }) {
  const icon = { OFFER: '✓', OFFER_EXCEPTION: '⚑', CHECK: '?', DO_NOT_OFFER: '–' };
  return <span className={'ra-badge ra-' + decision}><span aria-hidden="true">{icon[decision]}</span>{labels[decision]}</span>;
}
function Marker({ label }: { label: string }) {
  return <span className="ra-marker"><span aria-hidden="true">✓</span>{label}</span>;
}
function Trace({ subject: s, data, row, close, action, groups }: {
  groups: GroupSuggestions;
  subject: Recommendation; data: RuleAdvice; row: SubjectRow | undefined; close: () => void; action: ReactNode;
}) {
  const { rows, flags } = primaryExplanation(s, row?.status ?? 'PENDING', data.targetType, data.subjects.indexOf(s) + 1, data.subjects.length);
  const f = s.facts, c = f.rule;
  const draft = groups.selection;
  const placement = draft?.ids.includes(s.subjectId) && draft.data.changes.find(item => item.subjectId === s.subjectId);
  const locked = draft?.data.locked.find(l => l.subjectCode === s.subjectCode);
  const [showRules, setShowRules] = useState(false);
  return <><ReadOnlyDialog title={s.subjectName} onClose={close}>
    <div className="ra-trace">
      <div className="ra-summary"><strong>{s.subjectCode}</strong><Badge decision={s.decision}/>{classesText(s.classSizes)}</div>
      <dl className="ra-facts">
        <div><dt>Eligible</dt><dd>{f.eligible}</dd></div><div><dt>Unverified</dt><dd>{f.uncertain}</dd></div>
        <div><dt>Near graduation</dt><dd>{f.nearGraduation}</dd></div><div><dt>Waiting on a prerequisite</dt><dd>{f.blocked}</dd></div>
      </dl>
      {f.uncertain > 0 && <p>{unverifiedDefinition}</p>}
      <p>{c ? `Minimum ${c.minimum} · Break-even ${c.breakEven} · Normal ${c.normal} · Exception ${c.exception ?? 'not set'}` : f.problem ?? 'No scheduled class'}</p>
      <section><h3>How the rules applied</h3>
        <ul>{rows.map(rule => <li key={rule.id} className={rule.matched ? 'ra-hit' : undefined}>
          <b>{rule.id}</b><span><strong>{rule.title}{rule.matched && <Marker label="Deciding rule"/>}</strong>{rule.text}</span>
        </li>)}</ul>
      </section>
      {draft && (placement || locked || draft.ids.includes(s.subjectId)) && <section>
        <h3>Why this group?</h3>
        {locked ? <p>Locked · {locked.reason}</p> : draft.dirty || groups.stale
          ? <p>Recalculate to see the updated reason.</p> : placement && <div className="ra-group-reason">
            <strong>Group {placement.group}{placement.singleReason && <Marker label="Group reason"/>}</strong>
            {placement.explanation}
            {draft.data.hasOverlapData && <div>Estimates only. Actual registrations may differ.</div>}
            {draft.data.partialRecommendations && <div>Some plans use eligibility because combinations were unavailable.</div>}
          </div>}
      </section>}
      <section><h3>Warnings</h3>
        {flags.length ? <ul>{flags.map(flag => <li key={flag.id} className="ra-warn">
          <b>{flag.id}</b><span>{flag.text}</span>
        </li>)}</ul> : <p>No warnings.</p>}
      </section>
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

function DraftGroup({ subject, groups, disabled }: { subject: Recommendation; groups: GroupSuggestions; disabled: boolean }) {
  const { subjectId: id, subjectCode: code } = subject;
  const draft = groups.selection!;
  if (!draft.ids.includes(id)) return <button type="button" className="ra-table" disabled={disabled || draft.ids.length >= 128}
    aria-label={'Include ' + code} onClick={() => groups.edit(id, 'include')}>Include</button>;
  const pin = draft.pins.find(p => p.subjectId === id);
  const value = pin?.group ?? draft.data.changes.find(c => c.subjectId === id)?.group;
  return <div className="ra-placement">
    <select aria-label={'Suggested group for ' + code} value={value ?? ''} disabled={disabled} data-offering-group={value}
      onChange={e => groups.edit(id, e.target.value === 'remove' ? 'remove' : Number(e.target.value))}>
      {!value && <option disabled value="">Included</option>}
      {Array.from({ length: draft.data.maxGroups }, (_, i) => <option key={i} value={i + 1}>Group {i + 1}</option>)}
      <option value="remove">Remove from draft</option>
    </select>
    {pin && <button type="button" className="ra-why" aria-label={'Unpin ' + code} disabled={disabled}
      onClick={() => groups.edit(id, 'unpin')}>Unpin</button>}
  </div>;
}

export function RuleResults({ data, rows, editable, onPick, decide, groups, saving }: AdviceActions & { data: RuleAdvice }) {
  const [filter, setFilter] = useState('ALL'), [all, setAll] = useState(false);
  const [current, setCurrent] = useState<Recommendation | null>(null);
  const focusAfterSave = useRef<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const byId = new Map(rows.map(r => [r.subjectId, r]));
  const draft = editable ? groups.selection : undefined;
  const disabled = saving || groups.pending || groups.stale;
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
    if (draft && draft.data.choices.some(c => c.subjectId === s.subjectId)) {
      return <DraftGroup subject={s} groups={groups} disabled={disabled}/>;
    }
    const locked = draft?.data.locked.find(l => l.subjectCode === s.subjectCode);
    if (locked) {
      const saved = draft?.data.rows.find(r => r.subjectId === s.subjectId);
      return <span className="ra-saved" data-offering-group={saved?.effectiveGroup ?? undefined}>{locked.reason} · Locked</span>;
    }
    if (!editable || (expected === row.status && !(row.status === 'APPROVED' && row.effectiveGroup === null))) {
      return <span className="ra-saved">{row.status === 'APPROVED' ? '✓ ' + approvedOfferingLabel(row.effectiveGroup)
        : row.status === 'REMOVED' ? 'Not offered' : 'Pending'}</span>;
    }
    if (!expected) return <button type="button" className="ra-table" onClick={() => { close?.(); onPick(s.subjectCode); }}>Show in table</button>;
    return <div onFocus={() => { focusAfterSave.current = s.subjectId; }}>{decide(row, expected, close)}</div>;
  };
  const traceRow = current ? byId.get(current.subjectId) : undefined;
  return <div className="ra-results" ref={list}>
    <TableToolbar label="Advice filters"><SegmentedFilter label="Show advice" options={options} value={filter}
      onChange={value => { setFilter(value); setAll(false); }}/></TableToolbar>
    {draft && draft.data.choices.length > 0 && <div className="ra-draft">
      <span role="status">{draft.ids.length} in draft · {draft.dirty ? 'Recalculate to update suggestions' : 'All forecast pages'}</span>
      {draft.ids.length >= 128 && <span>Up to 128 subjects per batch.</span>}
      {groups.error && <span role="alert">{groups.error}</span>}
      <button type="button" className="ra-table" disabled={saving} onClick={() => groups.reset()}>Cancel</button>
      <button type="button" className="admin-primary" disabled={disabled || !draft.ids.length}
        aria-haspopup={draft.dirty ? undefined : 'dialog'} onClick={draft.dirty ? () => void groups.calculate() : groups.review}>
        {groups.pending ? 'Calculating…' : draft.dirty ? 'Recalculate' : 'Review groups'}
      </button>
    </div>}
    {editable && data.groups && !draft && <p role="status">Run Advise me again for updated group suggestions.</p>}
    <span className="ra-sr" role="status">{matching.length} subjects</span>
    {!matching.length && <p>{data.subjects.length ? 'No subjects here.' : 'No subjects are available for advice this semester.'}</p>}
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
          <div className="ra-actions">
            {row && action(s, row)}
            <IconButton icon="info" className="ra-why" data-why={s.subjectId} aria-haspopup="dialog"
              label={'Why ' + labels[s.decision] + ' for ' + s.subjectCode} onClick={() => setCurrent(s)}/>
          </div>
        </li>;
      })}</ul>
    </section>)}
    {matching.length > 10 && !all && <button type="button" className="ra-more" onClick={() => setAll(true)}>Show all {matching.length}</button>}
    {ADVICE_COMPARE_ENABLED && data.subjects.length > 0 && <Comparison data={data}/>}
    {current && <Trace groups={groups} data={data} subject={current} row={traceRow} action={traceRow && action(current, traceRow, true)} close={() => setCurrent(null)}/>}
  </div>;
}
