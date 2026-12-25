import { useEffect, useId, useRef, useState } from 'react';
import type { ForecastContext, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecisionAuditEntry } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { offeringGroupLabel } from '../../../../../packages/shared/src/offerings/groups';
import type { CoordinatorClient } from './client';
import { CellLabel, PageHeading, semesterLabel, usePagedList, useRead } from './coordinator-ui';
import { AuditTable } from './ForecastsPage';
import { closedSemesters, historyRows } from './offering-history';
import { ClearFilters, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { SubjectPickersDialog, type PickerListCache } from './SubjectPickersDialog';

const DESCRIPTION = 'Past decisions and registrations.';
const NO_CLOSED = 'No semester has closed subject selection yet.';
const NO_DECISIONS = 'No offering decisions were recorded for this programme, learning centre and semester.';

function ErrorBox({ message, retry }: { message: string; retry: () => void }) {
  return <section className="admin-card admin-error"><p role="alert">{message}</p><button type="button" onClick={retry}>Try again</button></section>;
}

/** Decisions and pick counts of one scope and past semester: read only. */
function History({ client, scope }: { client: CoordinatorClient; scope: ForecastScope }) {
  const key = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|');
  const decisions = useRead(signal => client.getDecisions(scope, signal), 'history|' + key);
  const audit = usePagedList<OfferingDecisionAuditEntry>(signal => client.listDecisionAudit(scope, { limit: 20 }, signal), cursor => client.listDecisionAudit(scope, { limit: 20, cursor }), 'history-audit|' + key);
  const pickerCache = useRef<PickerListCache>(new Map());
  const [viewing, setViewing] = useState<{ subjectId: number; code: string } | null>(null);
  const [decision, setDecision] = useState(''), [query, setQuery] = useState('');
  // Picker lists hold personal data: memory only. Chooser remounts History per scope (key), so each scope or
  // semester gets a fresh cache and dialog state; a late response from an old scope lands in a discarded cache.
  useEffect(() => { const cache = pickerCache.current; return () => cache.clear(); }, []);
  if (decisions.error) return <ErrorBox message={decisions.error} retry={decisions.retry}/>;
  if (!decisions.data) return <section className="admin-card admin-loading" role="status">Loading offering history…</section>;
  // S4-P004-011: the shared toolbar filters by decision and searches code or name.
  const all = historyRows(decisions.data), needle = query.trim().toLowerCase(), filtering = decision !== '' || needle !== '';
  const rows = all.filter(row => (!decision || row.decision === decision) && (!needle || row.code.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle)));
  return <>
    <section className="admin-card" aria-labelledby="coordinator-history-heading">
      <div className="admin-card-title"><div><h2 id="coordinator-history-heading">Decisions and registrations</h2></div></div>
      {all.length > 0 && <TableToolbar label="Filter offering history">
        <SegmentedFilter label="Decision" value={decision} onChange={setDecision} options={[{ value: '', label: 'All' }, { value: 'Approved', label: 'Approved' }, { value: 'Removed', label: 'Not offered' }]}/>
        <SearchField label="Search subjects" value={query} placeholder="Search subject code or name" maxLength={100} onChange={setQuery}/>
        {filtering && <ClearFilters onClear={() => { setDecision(''); setQuery(''); }}/>}
      </TableToolbar>}
      {all.length === 0 ? <p className="admin-empty" role="status">{NO_DECISIONS}</p>
        : rows.length === 0 ? <p className="admin-empty" role="status">No subjects match these filters.</p>
        : <div className="admin-table-scroll coordinator-table coordinator-cards" role="region" aria-label="Offering history table" tabIndex={0}>
          <table><thead><tr><th scope="col">Subject</th><th scope="col">Credits</th><th scope="col">Decision</th><th scope="col">Registered by</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.subjectId} data-subject={row.code}>
              <th scope="row"><strong>{row.name}</strong><span className="coordinator-subject-code">{row.code}</span></th>
              <td><CellLabel>Credits</CellLabel>{row.credits}</td>
              <td><CellLabel>Decision</CellLabel><span className={'admin-pill ' + (row.decision === 'Approved' ? 'coordinator-pill-success' : 'coordinator-pill-muted')}>
                {row.decision === 'Approved' ? (row.group !== null ? `Approved · ${offeringGroupLabel(row.group, 'coordinator')}` : 'Approved') : 'Not offered'}
              </span></td>
              <td><CellLabel>Registered by</CellLabel>{row.picks
                ? <button type="button" className="coordinator-count-button" aria-haspopup="dialog" aria-label={`View students for ${row.code}`} title="View students" onClick={() => setViewing({ subjectId: row.subjectId, code: row.code })}><span className="coordinator-number">{row.picks}</span>{studentsIcon}</button>
                : <strong className={'coordinator-number' + (row.picks === 0 ? ' coordinator-number-zero' : '')}>{row.picks ?? '—'}</strong>}</td>
            </tr>)}</tbody></table></div>}
      {viewing && <SubjectPickersDialog client={client} scope={scope} subjectId={viewing.subjectId} subjectCode={viewing.code} cache={pickerCache.current} onClose={() => setViewing(null)}/>}
    </section>
    <AuditTable audit={audit}/>
  </>;
}

const studentsIcon = <svg className="coordinator-count-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
interface Pair { programmeId: number; learningCentreId: number }
const assignedPairs = (context: ForecastContext): Pair[] => context.assignedScopes ?? [];

function Chooser({ client, context }: { client: CoordinatorClient; context: ForecastContext }) {
  const programmeField = useId(), centreField = useId(), semesterField = useId();
  const pairs = assignedPairs(context), semesters = closedSemesters(context.semesters ?? [], new Date());
  const [programmeId, setProgramme] = useState<number | null>(pairs[0]?.programmeId ?? null);
  const [centreId, setCentre] = useState<number | null>(pairs[0]?.learningCentreId ?? null);
  const [semesterId, setSemester] = useState<number | null>(semesters[0]?.semesterId ?? null);
  if (pairs.length === 0) return <section className="admin-card"><p className="admin-notice" role="status">You are not assigned to any programme and learning centre yet. Ask a system administrator to assign you in Coordinators.</p></section>;
  if (semesters.length === 0) return <section className="admin-card"><p className="admin-empty" role="status">{NO_CLOSED}</p></section>;
  const programmes = context.programmes.filter(programme => pairs.some(pair => pair.programmeId === programme.programmeId));
  const centres = context.learningCentres.filter(centre => pairs.some(pair => pair.programmeId === programmeId && pair.learningCentreId === centre.learningCentreId));
  const scope: ForecastScope | null = programmeId !== null && centreId !== null && semesterId !== null && pairs.some(pair => pair.programmeId === programmeId && pair.learningCentreId === centreId)
    ? { programmeId, learningCentreId: centreId, targetSemesterId: semesterId } : null;
  return <>
    <section className="admin-card coordinator-setup" aria-label="Scope">
      <div className="coordinator-scope-grid">
        <div className="admin-field"><label htmlFor={programmeField} className="coordinator-field-label">Programme</label>
          <select id={programmeField} value={programmeId ?? ''} onChange={event => { const next = Number(event.target.value); setProgramme(next); setCentre(pairs.find(pair => pair.programmeId === next)?.learningCentreId ?? null); }}>
            {programmes.map(item => <option key={item.programmeId} value={item.programmeId}>{item.programmeCode} · {item.programmeName}</option>)}
          </select></div>
        <div className="admin-field"><label htmlFor={centreField} className="coordinator-field-label">Learning centre</label>
          <select id={centreField} value={centreId ?? ''} onChange={event => setCentre(Number(event.target.value))}>
            {centres.map(item => <option key={item.learningCentreId} value={item.learningCentreId}>{item.centreCode} · {item.centreName}</option>)}
          </select></div>
        <div className="admin-field"><label htmlFor={semesterField} className="coordinator-field-label">Semester</label>
          <select id={semesterField} value={semesterId ?? ''} onChange={event => setSemester(Number(event.target.value))}>
            {semesters.map(item => <option key={item.semesterId} value={item.semesterId}>{semesterLabel(item)}</option>)}
          </select></div>
      </div>
    </section>
    {scope && <History key={[scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|')} client={client} scope={scope}/>}
  </>;
}

export function OfferingHistoryPage({ client }: { client: CoordinatorClient }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  return <>
    <PageHeading title="Offering History" text={DESCRIPTION}/>
    {context.error ? <ErrorBox message={context.error} retry={context.retry}/>
      : context.data ? <Chooser client={client} context={context.data}/>
        : <section className="admin-card admin-loading" role="status">Loading offering history…</section>}
  </>;
}
