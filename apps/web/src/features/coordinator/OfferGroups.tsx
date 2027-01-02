import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { TableToolbar } from '../../components/table-toolbar/TableToolbar';
import type { Recommendation } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { classesText, warnings } from '../../../../../packages/shared/src/forecasting/rule-advice/copy';
import type { GroupSelection } from './useGroupSuggestions';
import type { SubjectRow } from './ForecastsPage';

/** A removed subject can still have a placement in the last calculated preview. */
export function draftGroup(draft: GroupSelection, id: number) {
  if (!draft.ids.includes(id)) return undefined;
  return draft.pins.find(p => p.subjectId === id)?.group ?? draft.data.changes.find(c => c.subjectId === id)?.group;
}

function compactSizes(sizes: number[]) {
  const counts = new Map<number, number>();
  for (const size of sizes) counts.set(size, (counts.get(size) ?? 0) + 1);
  return [...counts].map(([size, count]) => count + ' × ' + size).join(' + ') || '—';
}

const groupLabel = (number: number) => number ? 'Group ' + number : 'Unassigned';

export function OfferGroups({ subjects, draft, byId, inspectingId, renderSubject, renderActions }: {
  subjects: Recommendation[];
  draft: GroupSelection;
  byId: ReadonlyMap<number, SubjectRow>;
  inspectingId?: number;
  renderSubject: (s: Recommendation, details: ReactNode) => ReactNode;
  renderActions: (s: Recommendation) => ReactNode;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef<{ id: number; info: boolean } | null>(null);
  // Partition the full Offer result in ranking order, independently of forecast pagination.
  const sections = Array.from({ length: draft.data.maxGroups }, (_, i) => ({ number: i + 1, rows: [] as Recommendation[] }));
  const unassigned = { number: 0, rows: [] as Recommendation[] };
  for (const s of subjects) {
    const group = draftGroup(draft, s.subjectId);
    const section = group ? sections[group - 1] : undefined;
    (section ?? unassigned).rows.push(s);
  }
  if (unassigned.rows.length) sections.push(unassigned);
  const active = sections.find(section => section.number === selected);
  const activeNumber = active?.number ?? null;
  const visible = active ? [active] : sections.filter(section => section.rows.length);

  useLayoutEffect(() => {
    if (selected !== activeNumber) setSelected(activeNumber);
    // An edit in the info dialog can detach its opener. Wait for the dialog to close.
    if (inspectingId !== undefined) {
      focused.current = { id: inspectingId, info: true };
      return;
    }
    const previous = focused.current;
    focused.current = null;
    if (!previous || !root.current || (!previous.info && document.activeElement !== document.body)) return;
    const selector = previous.info ? `[data-why="${previous.id}"]`
      : `[data-offer-id="${previous.id}"] .ra-actions :is(select,button):enabled`;
    const control = root.current.querySelector<HTMLElement>(selector) ?? root.current.querySelector<HTMLElement>('[aria-pressed="true"]');
    control?.focus();
  }, [draft, selected, activeNumber, inspectingId]);

  return <div ref={root} className="ra-offers">
    <TableToolbar label="Offer groups">
      <div className="tt-segmented ra-group-tabs" role="group" aria-label="Suggested groups">
        <button type="button" className="tt-segment" aria-pressed={!active} onClick={() => setSelected(null)}>All groups</button>
        {sections.map(({ number, rows }) => <button key={number} type="button" className="tt-segment" data-offering-group={number}
          aria-label={groupLabel(number) + ', ' + rows.length + (rows.length === 1 ? ' subject' : ' subjects')}
          aria-pressed={active?.number === number} onClick={() => setSelected(number)}>
          {groupLabel(number)} <span>{rows.length}</span>
        </button>)}
      </div>
    </TableToolbar>
    <span className="ra-sr" role="status">{active?.rows.length ?? subjects.length} subjects</span>
    {active && !active.rows.length ? <p role="status">No subjects in {groupLabel(active.number)}.</p> :
      <div className="ra-offer-head" aria-hidden="true"><span>Subject</span><span>Eligible</span><span>Classes</span><span>Group</span></div>}
    {visible.map(({ number, rows }) => <section key={number}>
      {!active && <h3 data-offering-group={number}>{groupLabel(number)}</h3>}
      <ul className="ra-list">{rows.map(s => {
        const flags = warnings(s, byId.get(s.subjectId)?.status ?? 'PENDING');
        return <li key={s.subjectId} data-subject={s.subjectCode} data-offer-id={s.subjectId}
          onFocusCapture={() => { focused.current = { id: s.subjectId, info: false }; }}>
          {renderSubject(s, <>
            {s.facts.nearGraduation > 0 && <span className="ra-graduating">{s.facts.nearGraduation} near graduation</span>}
            {flags.map(w => <span className="ra-caution" key={w.id}>{w.text}</span>)}
          </>)}
          <div className="ra-eligible">{s.facts.eligible}<span> eligible</span></div>
          <div className="ra-classes"><span aria-hidden="true">{compactSizes(s.classSizes)}</span>
            <span className="ra-sr">{classesText(s.classSizes)}</span></div>
          {renderActions(s)}
        </li>;
      })}</ul>
    </section>)}
  </div>;
}
