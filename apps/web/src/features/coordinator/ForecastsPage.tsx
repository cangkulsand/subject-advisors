import { AdvicePanel } from './AdvicePanel';
import { coordinatorAdviceEnabled } from './advice-visibility';
import { ClearFilters, FilterMenu, SearchField, SegmentedFilter, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ToastStack } from '../../components/feedback/ToastStack';
import { useToastNotifications } from '../../components/feedback/useToastNotifications';
import { CoordinatorApiError, type CoordinatorClient } from './client';
import {
  ActionDialog, ActionIcon, CellLabel, LoadMore, PageHeading, Panel, ScopeFields, chooseScope, errorText, readScope, usePagedList, useRead, when,
  type ChosenScope,
} from './coordinator-ui';
import { SubjectPickersDialog, type PickerListCache } from './SubjectPickersDialog';
import { SubjectRequestsDialog, type RequestListCache } from './SubjectRequestsDialog';
import { SUBJECT_REQUESTS_COORDINATOR_VISIBLE } from '../subject-requests/visibility';
import { SubjectStudentsDialog, type StudentListCache } from './SubjectStudentsDialog';
import { HELP, Help } from './coordinator-help';
import type { ClassType, ForecastContext, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { LiveForecast, LiveSubject } from '../../../../../packages/shared/src/forecasting/live';
import type { OfferingDecision, OfferingDecisionAuditEntry, OfferingDecisionSet, OfferingDecisionStatus } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { IconButton, PagerButtons } from '../../components/icon-button/IconButton';

const statusLabels: Record<OfferingDecisionStatus, string> = { PENDING: 'Pending', APPROVED: 'Approved', REMOVED: 'Not offered' };
const statusClass: Record<OfferingDecisionStatus, string> = { PENDING: 'coordinator-pill-warning', APPROVED: 'coordinator-pill-success', REMOVED: 'coordinator-pill-muted' };
const plural = (count: number, one: string, many = one + 's') => `${count} ${count === 1 ? one : many}`;

/** One row of the decisions table: a live forecast subject merged with its stored decision (no decision = Pending). Subjects decided earlier but absent from the live forecast have no counts. */
export interface SubjectRow {
  subjectId: number; subjectCode: string; subjectName: string; creditHours: number; classType: ClassType;
  status: OfferingDecisionStatus; inForecast: boolean; run: LiveSubject | null;
  /** Students whose curriculum has the subject and who have not passed it; null without a breakdown or outside the forecast. */
  notTaken: number | null;
  /** Supported eligible students; null when the subject is not in the live forecast. */
  eligible: number | null;
}
export function buildRows(forecast: LiveForecast, decisions: OfferingDecision[], requestCounts: OfferingDecisionSet['requestCounts'] = []): SubjectRow[] {
  const decided = new Map(decisions.map(decision => [decision.subjectId, decision]));
  const rows: SubjectRow[] = forecast.subjects.filter(subject => !subject.excluded && !subject.semesterTypeExcluded).map(subject => ({
    subjectId: subject.subjectId, subjectCode: subject.subjectCode, subjectName: subject.subjectName, creditHours: subject.creditHours, classType: subject.classType,
    status: decided.get(subject.subjectId)?.status ?? 'PENDING', inForecast: true, run: subject,
    notTaken: subject.breakdown ? subject.breakdown.inCurriculum - subject.breakdown.alreadyPassed : null, eligible: subject.supportedEligibleCount,
  }));
  const listed = new Set(rows.map(row => row.subjectId));
  for (const decision of decisions) if (!listed.has(decision.subjectId)) rows.push({
    subjectId: decision.subjectId, subjectCode: decision.subjectCode, subjectName: decision.subjectName, creditHours: decision.creditHours, classType: decision.classType,
    status: decision.status, inForecast: false, run: null, notTaken: null, eligible: null,
  });
  // A requested subject missing from the forecast still gets a row, so its requests are visible (S4-P004-004).
  for (const requested of requestCounts) if (!rows.some(row => row.subjectId === requested.subjectId)) rows.push({
    subjectId: requested.subjectId, subjectCode: requested.subjectCode, subjectName: requested.subjectName, creditHours: requested.creditHours, classType: requested.classType,
    status: 'PENDING', inForecast: false, run: null, notTaken: null, eligible: null,
  });
  return rows;
}

const studentsIcon = <svg className="coordinator-count-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>;
const SORT_LABELS = { eligible: 'Eligible to take', name: 'Subject name', code: 'Subject code' } as const;
type SubjectSort = keyof typeof SORT_LABELS;
interface SubjectFilters { q: string; type: string; status: string; sort: SubjectSort }
const NO_FILTERS: SubjectFilters = { q: '', type: '', status: '', sort: 'eligible' };
function matchesFilters(row: SubjectRow, { q, type, status }: SubjectFilters) {
  const term = q.trim().toLowerCase();
  if (term && !row.subjectCode.toLowerCase().includes(term) && !row.subjectName.toLowerCase().includes(term)) return false;
  if (type && (row.classType ?? 'NONE') !== type) return false;
  if (status && row.status !== status) return false;
  return true;
}
const byName = (left: SubjectRow, right: SubjectRow) => left.subjectName.localeCompare(right.subjectName, undefined, { sensitivity: 'base' }) || left.subjectCode.localeCompare(right.subjectCode);
/** Default order: most eligible students first (subjects outside the forecast last), then by name. */
function sortRows(list: SubjectRow[], sort: SubjectSort) {
  return [...list].sort((left, right) => sort === 'code' ? left.subjectCode.localeCompare(right.subjectCode)
    : sort === 'name' ? byName(left, right) : ((right.eligible ?? -1) - (left.eligible ?? -1)) || byName(left, right));
}
const SUBJECT_PAGE_SIZE = 20;
const classTypeLabel = (classType: ClassType) => classType === 'LAB' ? 'Lab' : classType === 'LECTURE' ? 'Lecture' : 'Class type not set';
const restoreIcon = <ActionIcon><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></ActionIcon>;

/**
 * A subject's decision (S4-P004-009): two toggle buttons, Approved and Not offered, applied at once. Pressing the pressed one
 * again sets the subject back to Pending (neither pressed).
 */
function DecisionToggle({ row, saving, onDecide }: { row: SubjectRow; saving: boolean; onDecide: (row: SubjectRow, status: OfferingDecisionStatus) => void }) {
  // While a save runs the buttons are aria-disabled (not disabled), so keyboard focus stays where it was.
  const button = (status: 'APPROVED' | 'REMOVED') => <button type="button" className={'coordinator-decision-option is-' + status.toLowerCase()} aria-pressed={row.status === status} aria-disabled={saving || undefined}
    onClick={() => { if (!saving) onDecide(row, row.status === status ? 'PENDING' : status); }}>{status === 'APPROVED' && checkIcon}{statusLabels[status]}</button>;
  return <div className="coordinator-decision" role="group" aria-label={`Decision for ${row.subjectCode}`}>{button('APPROVED')}{button('REMOVED')}</div>;
}
const checkIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m5 12 4.5 4.5L19 7"/></svg>;
/** Read-only status: once selection has closed, a subject still Pending was never offered, so it shows as Not offered. */
function StatusPill({ status, closed }: { status: OfferingDecisionStatus; closed: boolean }) {
  const shown = closed && status === 'PENDING' ? 'REMOVED' : status;
  return <span className={'admin-pill ' + statusClass[shown]}>{statusLabels[shown]}</span>;
}

/**
 * Row motion (owner, S4-P004-010): while a subject saves as Not offered (or is added back) its row fades and slides out;
 * after the reload it flashes as it arrives in the other list. CSS turns the motion off for reduced-motion users.
 */
interface Motion { leaving: number | null; arriving: number | null }
const motionClass = (motion: Motion, row: SubjectRow) => row.subjectId === motion.leaving ? 'is-leaving' : row.subjectId === motion.arriving ? 'is-arriving' : '';
/** Not offered subjects, beside the Subjects table: name and code only, with an add-back action (back to Pending) while decisions are editable. Always shown, empty or not (owner, S4-P004-010). */
function RemovedSubjects({ rows, editable, onRestore, picked, requests, motion }: { motion: Motion; rows: SubjectRow[]; editable: boolean; onRestore: (row: SubjectRow) => void; picked?: string | null; requests: (row: SubjectRow) => ReactNode }) {
  return <aside className="coordinator-removed" aria-labelledby="coordinator-removed-heading">
    <h3 id="coordinator-removed-heading">Not offered <span className="admin-pill coordinator-pill-muted">{rows.length}</span></h3>
    {rows.length === 0 ? <p className="coordinator-removed-empty">No subjects</p> : <div className="admin-table-scroll coordinator-table" role="region" aria-label="Not offered table" tabIndex={0}>
      <table><thead><tr><th scope="col">Subject</th>{SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <th scope="col">Requests</th>}{editable && <th scope="col"><span className="admin-sr-only">Action</span></th>}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.subjectId} data-subject={row.subjectCode} aria-current={row.subjectCode === picked ? 'true' : undefined} className={[row.subjectCode === picked ? 'coordinator-removed-picked' : '', motionClass(motion, row)].filter(Boolean).join(' ') || undefined}>
          <th scope="row"><strong>{row.subjectName}</strong><span className="coordinator-subject-code">{row.subjectCode}</span>{!row.inForecast && <span className="admin-pill coordinator-pill-muted">not in the forecast</span>}</th>
          {SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <td className="coordinator-requests-cell">{requests(row)}</td>}
          {editable && <td><button type="button" className="coordinator-icon-button" aria-label={`Add back ${row.subjectCode}`} title="Add back" onClick={() => onRestore(row)}>{restoreIcon}</button></td>}
        </tr>)}</tbody></table></div>}
  </aside>;
}

function SubjectTable({ client, scope, rows, studentCache, pickerCache, requestCache, editable, closed, pickCounts, requestCounts, onDecide, onApproveAll, search, saving, motion }: { motion: Motion; saving: string | null; search?: { q: string; seq: number } | null; client: CoordinatorClient; scope: ForecastScope; rows: SubjectRow[]; studentCache: StudentListCache; pickerCache: PickerListCache; requestCache: RequestListCache; editable: boolean; closed: boolean; pickCounts: Map<number, number>; requestCounts: Map<number, number>; onDecide: (row: SubjectRow, status: OfferingDecisionStatus) => void; onApproveAll: (rows: SubjectRow[]) => void }) {
  const [studentsFor, setStudentsFor] = useState<SubjectRow | null>(null), [pickersFor, setPickersFor] = useState<SubjectRow | null>(null), [requestsFor, setRequestsFor] = useState<SubjectRow | null>(null);
  const requestCell = (row: SubjectRow) => {
    const count = requestCounts.get(row.subjectId) ?? 0;
    return count > 0
      ? <button type="button" className="coordinator-count-button" aria-haspopup="dialog" aria-label={`View requests for ${row.subjectCode}`} onClick={() => setRequestsFor(row)}><span className="coordinator-number">{count}</span></button>
      : <span className="coordinator-requests-none">—</span>;
  };
  // Not offered subjects leave the main table and are listed beside it, where they can be added back. Once selection has closed,
  // a subject still Pending was never offered, so it is listed there too and the count matches the chip (S4-P004-009 review).
  const notOffered = (row: SubjectRow) => row.status === 'REMOVED' || (closed && row.status === 'PENDING');
  const subjects = rows.filter(row => !notOffered(row)), removed = sortRows(rows.filter(notOffered), 'name');
  const [filters, setFilters] = useState(NO_FILTERS), [requested, setPage] = useState(1), filtering = filters.q !== '' || filters.type !== '' || filters.status !== '';
  const matching = sortRows(subjects.filter(row => matchesFilters(row, filters)), filters.sort);
  // S4-P004-009: approve every pending subject the filters show (all pages), one request each.
  const pendingShown = matching.filter(row => row.status === 'PENDING' && row.inForecast);
  const pages = Math.max(1, Math.ceil(matching.length / SUBJECT_PAGE_SIZE)), page = Math.min(requested, pages);
  const change = (patch: Partial<SubjectFilters>) => { setFilters(current => ({ ...current, ...patch })); setPage(1); };
  const clear = () => { setFilters(current => ({ ...NO_FILTERS, sort: current.sort })); setPage(1); };
  const [picked, setPicked] = useState<string | null>(null), removedCodes = removed.map(row => row.subjectCode);
  // A subject picked in the AI advice (S4-P004-001) becomes the table search, whatever page or filter was showing.
  useEffect(() => {
    if (!search) return;
    // A Removed subject is not in the main table: highlight it in the Removed list instead (review).
    if (removedCodes.includes(search.q)) {
      setPicked(search.q);
      document.querySelector(`.coordinator-removed tr[data-subject="${CSS.escape(search.q)}"]`)?.scrollIntoView({ block: 'center' });
      return;
    }
    setPicked(null);
    setFilters(current => ({ ...NO_FILTERS, sort: current.sort, q: search.q })); setPage(1);
    document.getElementById('coordinator-subjects-heading')?.scrollIntoView({ block: 'start' });
  }, [search]); // runs once per pick
  const toolbar = <TableToolbar label="Filter and sort subjects">
    <SegmentedFilter label="Status" value={filters.status} onChange={status => change({ status })} options={[{ value: '', label: 'All' }, ...(closed ? [] : [{ value: 'PENDING', label: 'Pending' }]), { value: 'APPROVED', label: 'Approved' }]}/>
    <FilterMenu groups={[
      { id: 'type', heading: 'Class type', value: filters.type, onChange: type => change({ type }), options: [{ value: 'LECTURE', label: 'Lecture' }, { value: 'LAB', label: 'Lab' }, { value: 'NONE', label: 'Not set' }] },
    ]}/>
    <FilterMenu label="Sort" icon="sort" showValue groups={[{ id: 'sort', heading: 'Sort by', noAll: true, value: filters.sort, onChange: sort => change({ sort: sort as SubjectSort }), options: Object.entries(SORT_LABELS).map(([value, label]) => ({ value, label })) }]}/>
    <SearchField label="Search subjects" value={filters.q} placeholder="Search subject code or name" onChange={q => change({ q })}/>
    {filtering && <ClearFilters onClear={clear}/>}
  </TableToolbar>;
  const bulk = editable && pendingShown.length > 0 && <div className="coordinator-bulk">
    <button type="button" className="admin-button coordinator-approve-all" aria-disabled={saving !== null || undefined} onClick={() => { if (saving === null) onApproveAll(pendingShown); }}>{checkIcon}{saving ? `Approving ${saving}…` : `Approve ${pendingShown.length} pending`}</button></div>;
  const side = <RemovedSubjects motion={motion} rows={removed} editable={editable} onRestore={row => onDecide(row, 'PENDING')} picked={picked} requests={requestCell}/>;
  const requestsDialog = requestsFor && <SubjectRequestsDialog client={client} scope={scope} subjectId={requestsFor.subjectId} subjectCode={requestsFor.subjectCode} editable={editable} approved={requestsFor.status === 'APPROVED'} cache={requestCache} onClose={() => setRequestsFor(null)}/>;
  const pickersDialog = pickersFor && <SubjectPickersDialog client={client} scope={scope} subjectId={pickersFor.subjectId} subjectCode={pickersFor.subjectCode} cache={pickerCache} onClose={() => setPickersFor(null)}/>;
  const studentsDialog = studentsFor && <SubjectStudentsDialog load={signal => client.getLiveSubjectStudents(scope, studentsFor.subjectId, signal)} cacheKey={String(studentsFor.subjectId)} subjectCode={studentsFor.subjectCode} expectedCounted={studentsFor.eligible ?? 0} cache={studentCache} onClose={() => setStudentsFor(null)}/>;
  if (matching.length === 0) return <div className="coordinator-subjects-layout"><div className="coordinator-subjects-main">{toolbar}<div className="admin-empty" role="status"><p>{subjects.length === 0 ? 'Every subject is set to not offered.' : 'No subjects match these filters.'}</p>{filtering && <button type="button" onClick={clear}>Clear filters</button>}</div></div>{side}{studentsDialog}{pickersDialog}{requestsDialog}</div>;
  return <div className="coordinator-subjects-layout"><div className="coordinator-subjects-main">{toolbar}{bulk}<div className="admin-table-scroll coordinator-table coordinator-subjects coordinator-decisions" role="region" aria-label="Subjects table" aria-busy={saving !== null} tabIndex={0}>
    <table><thead><tr><th scope="col">Subject</th><th scope="col"><Help label="Not taken yet" text={HELP.notTakenYet}/></th><th scope="col"><Help label="Eligible to take" text={HELP.eligible}/></th><th scope="col"><Help label="Decision" text={HELP.action}/></th>{SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <th scope="col">Requests</th>}{closed && <th scope="col"><Help label="Registered" text={HELP.picked}/></th>}</tr></thead>
      <tbody>{matching.slice((page - 1) * SUBJECT_PAGE_SIZE, page * SUBJECT_PAGE_SIZE).map(row => <tr key={row.subjectId} data-subject={row.subjectCode} className={motionClass(motion, row)}>
        <th scope="row"><strong>{row.subjectName}</strong><span className="coordinator-subject-code">{row.subjectCode}</span><span className="admin-audit-id">{classTypeLabel(row.classType)} · {row.creditHours} credit hours</span>
          {!row.inForecast && <span className="admin-pill coordinator-pill-muted">not in the forecast</span>}</th>
        <td><CellLabel>Not taken yet</CellLabel><strong className="coordinator-number">{row.notTaken ?? '—'}</strong></td>
        <td><CellLabel>Eligible</CellLabel>{row.run
          ? <button type="button" className="coordinator-count-button" aria-haspopup="dialog" aria-label={`View students for ${row.subjectCode}`} title="View students" onClick={() => setStudentsFor(row)}>
            <span className="coordinator-number">{row.eligible ?? 0}</span>{studentsIcon}</button>
          : <strong className="coordinator-number">{row.eligible ?? '—'}</strong>}</td>
        <td className="coordinator-decision-cell">{editable ? <DecisionToggle row={row} saving={saving !== null} onDecide={onDecide}/> : <StatusPill status={row.status} closed={closed}/>}</td>
        {SUBJECT_REQUESTS_COORDINATOR_VISIBLE && <td className="coordinator-requests-cell">{requestCell(row)}</td>}
        {closed && <td className="coordinator-picked-cell"><CellLabel>Registered</CellLabel>{row.status === 'APPROVED'
          ? <><strong className="coordinator-number">{pickCounts.get(row.subjectId) ?? 0}</strong>
            <button type="button" className="coordinator-expander coordinator-students-button" aria-haspopup="dialog" aria-label={`View registered students for ${row.subjectCode}`} onClick={() => setPickersFor(row)}>View students</button></>
          : <strong className="coordinator-number">—</strong>}</td>}
      </tr>)}</tbody></table>
  </div>
  {pages > 1 && <div className="admin-pagination"><span>{filtering ? `${matching.length} of ${subjects.length}` : matching.length} subjects · Page {page} of {pages}</span><PagerButtons page={page} pages={pages} onPage={setPage}/></div>}</div>{side}{studentsDialog}{pickersDialog}{requestsDialog}</div>;
}

/** Audit history, collapsed until opened (S4-P004-013). */
function AuditTable({ audit }: { audit: ReturnType<typeof usePagedList<OfferingDecisionAuditEntry>> }) {
  const [open, setOpen] = useState(false);
  return <section className={'admin-card coordinator-audit' + (open ? ' is-open' : '')} aria-labelledby="coordinator-audit-heading">
    <h2 id="coordinator-audit-heading" className="coordinator-audit-heading"><button type="button" aria-expanded={open} aria-controls={open ? 'coordinator-audit-body' : undefined} onClick={() => setOpen(value => !value)}>
      Audit history<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m6 9 6 6 6-6"/></svg></button></h2>
    {open && <div id="coordinator-audit-body"><Panel error={audit.error} retry={audit.retry} label="audit history">{audit.data && (audit.items.length === 0 ? <p className="admin-empty">No decisions recorded yet.</p> :
      <><div className="admin-table-scroll coordinator-table" role="region" aria-label="Audit history table" tabIndex={0}>
        <table><thead><tr><th scope="col">When</th><th scope="col">Change</th><th scope="col">Subject</th><th scope="col">By</th></tr></thead>
          <tbody>{audit.items.map(entry => <tr key={entry.auditId}><td>{when(entry.recordedAt)}</td><td>{statusLabels[entry.beforeStatus]} → {statusLabels[entry.afterStatus]}</td>
            <th scope="row"><strong>{entry.subjectName}</strong><span className="coordinator-subject-code">{entry.subjectCode}</span></th><td className="admin-actor">{entry.recordedBy}{entry.recordedByAdmin ? ' · Admin' : ''}</td></tr>)}</tbody></table></div>
        {audit.loadMoreError && <p className="admin-form-error" role="alert">{audit.loadMoreError}</p>}
        <LoadMore cursor={audit.cursor} busy={audit.loadingMore} onMore={() => void audit.more()} label="Load older entries"/></>)}
    </Panel></div>}
  </section>;
}

/** The selection badge (S4-P004-009): "Not scheduled" / "Opens …" / "Open until …" / "Closed …". */
/** Also used by Student Picks (S4-P004-015). */
export function phaseText(set: Pick<OfferingDecisionSet, 'phase' | 'semester'>) {
  const { selectionOpensAt, selectionClosesAt } = set.semester;
  if (set.phase === 'PLANNING') return selectionOpensAt ? `Opens ${when(selectionOpensAt)}` : 'Not scheduled';
  if (set.phase === 'OPEN') return selectionClosesAt ? `Open until ${when(selectionClosesAt)}` : 'Open';
  return `Closed ${when(selectionClosesAt)}`;
}
/** Selection badge, decision counts as chips, and when the numbers were calculated. Once closed, Pending counts as Not offered. */
/** Also used by the Overview cards (S4-P004-011), without the update time. */
export function StateBar({ set, rows, calculatedAt }: { set: OfferingDecisionSet; rows: SubjectRow[]; calculatedAt?: string }) {
  const closed = set.phase === 'CLOSED', count = (status: OfferingDecisionStatus) => rows.filter(row => row.status === status).length;
  const pending = count('PENDING'), approved = count('APPROVED'), notOffered = count('REMOVED') + (closed ? pending : 0);
  return <div className="coordinator-state-row">
    <div className="coordinator-state" role="status">
      <span className={'coordinator-state-badge is-' + set.phase.toLowerCase()}><span className="coordinator-state-dot" aria-hidden="true"/>{phaseText(set)}</span>
      <ul className="coordinator-state-chips" aria-label="Decisions">
        {!closed && <li className={pending > 0 ? 'is-pending' : undefined}>{pending} pending</li>}
        <li className="is-approved">{approved} approved</li>
        {notOffered > 0 && <li>{notOffered} not offered</li>}
      </ul>
    </div>
    {calculatedAt && <span className="coordinator-updated">Updated {when(calculatedAt)}</span>}
  </div>;
}
/** The live forecast of one scope, with the decision of every subject (S3-P004-032). The semester is always the next Normal one (`targetSemesterId`); there is no snapshot or semester choice. */
function Forecast({ client, scope, scopeFields }: { client: CoordinatorClient; scope: ChosenScope; scopeFields: ReactNode }) {
  const scopeKey = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|');
  const { toasts, notify, dismissToast, onToastAnimationEnd } = useToastNotifications();
  // Calculated from the students in the system on every read; nothing is stored.
  const forecast = useRead(signal => client.getLiveForecast(scope, signal), 'live|' + scopeKey);
  const decisions = useRead(signal => client.getDecisions(scope, signal), 'decisions|' + scopeKey);
  const audit = usePagedList<OfferingDecisionAuditEntry>(signal => client.listDecisionAudit(scope, { limit: 20 }, signal), cursor => client.listDecisionAudit(scope, { limit: 20, cursor }), 'decision-audit|' + scopeKey);
  const studentCache = useRef<StudentListCache>(new Map()), pickerCache = useRef<PickerListCache>(new Map()), requestCache = useRef<RequestListCache>(new Map()), busy = useRef(false);
  const [adviceSearch, setAdviceSearch] = useState<{ q: string; seq: number } | null>(null);
  /** Null when idle; '' while one decision saves; "3/12" during Approve all (S4-P004-009 review). */
  const [saving, setSaving] = useState<string | null>(null);
  const [motion, setMotion] = useState<Motion>({ leaving: null, arriving: null }), arrivalTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(arrivalTimer.current), []);
  type Confirm = { kind: 'withdraw'; row: SubjectRow; status: OfferingDecisionStatus; picks: number } | { kind: 'bulk'; rows: SubjectRow[] };
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const pickCountOf = (subjectId: number) => decisions.data?.pickCounts.find(item => item.subjectId === subjectId)?.pickCount ?? 0;
  /** While selection is open, taking away an approved subject that students picked withdraws their picks: ask first. */
  function request(row: SubjectRow, status: OfferingDecisionStatus) {
    const picks = pickCountOf(row.subjectId);
    if (decisions.data?.phase === 'OPEN' && row.status === 'APPROVED' && status !== 'APPROVED' && picks > 0) setConfirming({ kind: 'withdraw', row, status, picks });
    else void decide(row, status);
  }
  function requestAll(list: SubjectRow[]) {
    if (list.length > 1) setConfirming({ kind: 'bulk', rows: list });
    else if (list[0]) void decide(list[0], 'APPROVED');
  }
  const live = forecast.data, set = decisions.data;
  // Student and picker lists hold personal data: memory only, dropped when the scope changes or the page is left (Refresh clears them too).
  useEffect(() => { const students = studentCache.current, pickers = pickerCache.current, requests = requestCache.current; students.clear(); pickers.clear(); requests.clear(); return () => { students.clear(); pickers.clear(); requests.clear(); }; }, [scopeKey]);

  /** One click applies the change: no dialog, no reason. A toast confirms it; a stale or locked answer reloads the decisions. */
  async function decide(row: SubjectRow, status: OfferingDecisionStatus) {
    if (busy.current) return;
    busy.current = true; setSaving('');
    // Moving between the table and the Not offered list: animate the row out now and in after the reload.
    const moves = (status === 'REMOVED') !== (row.status === 'REMOVED');
    if (moves) setMotion({ leaving: row.subjectId, arriving: null });
    let arrived = false;
    try {
      const outcome = await save(row, status);
      if (outcome) {
        await Promise.all([decisions.reload(), audit.refresh()]);
        // Only a saved move animates in; a stale or locked answer shows the other session's state without motion (review).
        if (moves && outcome === 'saved') { arrived = true; setMotion({ leaving: null, arriving: row.subjectId }); window.clearTimeout(arrivalTimer.current); arrivalTimer.current = window.setTimeout(() => setMotion({ leaving: null, arriving: null }), 1600); }
      }
    } finally { busy.current = false; setSaving(null); if (!arrived) setMotion({ leaving: null, arriving: null }); }
  }
  /** Approves the given pending subjects one by one (S4-P004-009), stopping at the first failure; one reload at the end. */
  async function approveAll(list: SubjectRow[]) {
    if (busy.current) return;
    busy.current = true;
    let done = 0;
    try {
      for (const row of list) { setSaving(`${done + 1}/${list.length}`); if (await save(row, 'APPROVED', true) !== 'saved') break; done++; }
      if (done > 0) notify(`${plural(done, 'subject')} approved.`);
      await Promise.all([decisions.reload(), audit.refresh()]);
    } finally { busy.current = false; setSaving(null); }
  }
  /** One decision; false when it failed in a way that needs no reload. `quiet` skips the success toast (bulk approval). */
  async function save(row: SubjectRow, status: OfferingDecisionStatus, quiet = false): Promise<'saved' | 'reload' | false> {
    try {
      const result = await client.decide({ scope, subjectId: row.subjectId, status, expectedStatus: row.status, importBatchId: null });
      // While selection is open, taking an approved subject away withdraws it from the students who picked it.
      if (quiet) return 'saved';
      if (result.phase === 'OPEN' && result.beforeStatus === 'APPROVED' && result.afterStatus !== 'APPROVED') notify(result.affectedPicks > 0 ? `${row.subjectCode} withdrawn. ${plural(result.affectedPicks, 'student')} who registered it will see a note.` : `${row.subjectCode} withdrawn.`);
      else if (result.beforeStatus !== result.afterStatus) notify(result.afterStatus === 'APPROVED' ? `${row.subjectCode} approved.` : result.afterStatus === 'REMOVED' ? `${row.subjectCode} not offered.`
        : result.beforeStatus === 'REMOVED' ? `${row.subjectCode} added back.` : `${row.subjectCode} set back to pending.`);
    } catch (error) {
      if (error instanceof CoordinatorApiError && error.code === 'DECISION_STALE') notify('This subject was changed by someone else; reloaded.', 'warning');
      else if (error instanceof CoordinatorApiError && ['SEMESTER_READ_ONLY', 'SELECTION_CLOSED'].includes(error.code)) notify(error.message, 'warning');
      else { notify(errorText(error), 'danger'); return false; }
      return 'reload'; // stale or locked: stop a bulk run; the caller reloads
    }
    return 'saved';
  }
  const refresh = () => { studentCache.current.clear(); pickerCache.current.clear(); requestCache.current.clear(); void forecast.reload(); void decisions.reload(); void audit.refresh(); };

  // The server forecasts the next Normal semester at the time of the read; decisions use the semester the page opened with.
  const shifted = live !== undefined && live !== null && live.targetSemesterId !== scope.targetSemesterId;
  const rows = live && set && !shifted ? buildRows(live, set.decisions, SUBJECT_REQUESTS_COORDINATOR_VISIBLE ? set.requestCounts : []) : null;
  // S4-P004-012 (owner): AI advice sits above the one card (scope, state and subjects) and only once the table has subjects.
  return <>
    {coordinatorAdviceEnabled() && set?.editable && rows && rows.length > 0 && <AdvicePanel client={client} scope={scope} editable={set.editable} onPick={code => setAdviceSearch(current => ({ q: code, seq: (current?.seq ?? 0) + 1 }))}
      decide={subjectId => { const row = rows?.find(item => item.subjectId === subjectId); return row ? <DecisionToggle row={row} saving={saving !== null} onDecide={request}/> : null; }}/>}
    <section className="admin-card coordinator-forecast-card" aria-labelledby="coordinator-subjects-heading">
      <div className="coordinator-forecast-scope">{scopeFields}</div>
      {set && rows && live && <div className="coordinator-forecast-state"><StateBar set={set} rows={rows} calculatedAt={live.calculatedAt}/></div>}
      <div className="admin-card-title"><div><h2 id="coordinator-subjects-heading">Subjects</h2></div>
        <IconButton icon="refresh" label="Refresh" onClick={refresh}/></div>
      {shifted && <p className="admin-form-error" role="alert">The target semester changed since this page was opened. Reload the page to see the new semester.</p>}
      <Panel error={forecast.error ?? decisions.error} retry={() => { forecast.retry(); decisions.retry(); }} label="forecast">{rows && live && set && <>
        {live.studentsInScope === 0 && <p className="admin-empty">No students in this programme and learning centre yet.</p>}
        {rows.length === 0 ? live.studentsInScope > 0 && <p className="admin-empty">No subjects are forecast for this scope.</p>
        : <SubjectTable client={client} scope={scope} rows={rows} studentCache={studentCache.current} pickerCache={pickerCache.current} requestCache={requestCache.current} editable={set.editable} closed={set.phase === 'CLOSED'} pickCounts={new Map(set.pickCounts.map(item => [item.subjectId, item.pickCount]))} requestCounts={new Map(set.requestCounts.map(item => [item.subjectId, item.requestCount]))} onDecide={request} onApproveAll={requestAll} saving={saving} search={adviceSearch} motion={motion}/>}</>}
      </Panel>
    </section>
    <AuditTable audit={audit}/>
    {confirming?.kind === 'withdraw' && <ActionDialog title={`Withdraw ${confirming.row.subjectCode}?`} confirmLabel="Withdraw" danger reasonLabel={null}
      description={`${plural(confirming.picks, 'student')} registered it. They will see a note.`} onCancel={() => setConfirming(null)}
      onSubmit={async () => { const { row, status } = confirming; setConfirming(null); await decide(row, status); }}/>}
    {confirming?.kind === 'bulk' && <ActionDialog title={`Approve ${confirming.rows.length} subjects?`} confirmLabel="Approve" reasonLabel={null}
      description={decisions.data?.phase === 'OPEN' ? 'Students can pick them straight away.' : confirming.rows.map(row => row.subjectCode).join(', ')} onCancel={() => setConfirming(null)}
      onSubmit={async () => { const { rows } = confirming; setConfirming(null); await approveAll(rows); }}/>}
    <ToastStack toasts={toasts} onDismiss={dismissToast} onExitAnimationEnd={onToastAnimationEnd}/>
  </>;
}

export function ForecastsPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId } = readScope(search);
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  const fields = (data: ForecastContext) => <ScopeFields context={data} path="/coordinator/forecasts" programmeId={programmeId} learningCentreId={learningCentreId}/>;
  return <>
    <PageHeading title="Offering Forecast" text="Decide which subjects run next semester."/>
    <Panel error={context.error} retry={context.retry} label="forecast scope">{context.data && (scope
      ? <Forecast key={`${scope.programmeId}-${scope.learningCentreId}`} client={client} scope={scope} scopeFields={fields(context.data)}/>
      : <section className="admin-card coordinator-setup" aria-label="Forecast scope">
        <div className="coordinator-setup-section">{fields(context.data)}</div>
        {context.data.programmes.length > 0 && context.data.targetSemesterId != null && <div className="coordinator-setup-section"><p className="admin-muted">Select a programme and a learning centre to see its forecast.</p></div>}
      </section>)}
    </Panel>
  </>;
}
