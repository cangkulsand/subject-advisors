import { useMemo, useState, type ReactNode } from 'react';
import type { ForecastContext } from '../../../../../packages/shared/src/forecasting/contracts';
import type { SubjectRequestReply } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { SUBJECT_REQUEST_REASONS, SUBJECT_REQUEST_REASON_LABELS, SUBJECT_REQUEST_STATUS_LABELS, type SubjectRequestStatus } from '../../../../../packages/shared/src/offerings/subject-requests';
import type { CoordinatorClient } from './client';
import { chooseScope, PageHeading, Panel, readScope, ScopeFields, scopeHref, useRead, when, type ChosenScope } from './coordinator-ui';
import { phaseText } from './ForecastsPage';
import { SubjectRequestsDialog, type RequestListCache } from './SubjectRequestsDialog';
import { ClearFilters, FilterMenu, SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { IconButton, PagerButtons } from '../../components/icon-button/IconButton';
import { AppLink } from '../../app/navigation';
import { filterRequestGroups, groupRequests, loadRequestDashboard, requesterForecast, requestMetrics, type ForecastStudent, type RequestGroup } from './subject-requests-dashboard';
import './subject-requests-dashboard.css';

export const requestsPath = '/coordinator/subject-requests';
const PAGE_SIZE = 15;
const REASON_NAMES = { GRADUATION: 'Graduation', REPEATING: 'Repeat', PREREQUISITE: 'Prerequisite', TIMETABLE: 'Timetable', INTEREST: 'Interest' } as const;
const STATUS_CLASSES: Record<SubjectRequestStatus, string> = { WAITING: 'warning', ACCEPTED: 'success', DECLINED: 'danger', NOT_OFFERED: 'muted' };
const OUTCOME_LABELS: Record<ForecastStudent['outcome'], string> = { SUPPORTED: 'Eligible in forecast', PREREQUISITE_NOT_MET: 'Prerequisite not met', PASSED: 'Already passed', NOT_OFFERED: 'Not in semester type', UNCERTAIN: 'Unverified' };

function Status({ status }: { status: SubjectRequestStatus }) {
  return <span className={'admin-pill coordinator-pill-' + STATUS_CLASSES[status]}>{SUBJECT_REQUEST_STATUS_LABELS[status]}</span>;
}

function Eligibility({ student, loading }: { student: ForecastStudent | undefined; loading: boolean }) {
  if (loading) return <span className="admin-muted">Checking…</span>;
  if (!student) return <span className="admin-muted">Unavailable</span>;
  const tone = student.outcome === 'SUPPORTED' ? 'success' : student.outcome === 'UNCERTAIN' ? 'warning' : 'muted';
  return <><span className={'admin-pill coordinator-pill-' + tone}>{OUTCOME_LABELS[student.outcome]}</span>
    {student.nearGraduation && <span className="coordinator-subject-code">Near graduation</span>}
    {student.remainingCredits !== null && <span className="coordinator-subject-code">{student.remainingCredits} credits remaining</span>}</>;
}

function SubjectDetails({ client, scope, group, onReview }: { client: CoordinatorClient; scope: ChosenScope; group: RequestGroup; onReview: () => void }) {
  const { subject, list } = group;
  const live = useRead(signal => client.getLiveSubjectStudents(scope, subject.subjectId, signal), 'request-eligibility|' + subject.subjectId);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(list.requests.length / PAGE_SIZE)), current = Math.min(page, pages);
  const loading = !live.data && !live.error;
  const forecastStudents = list.requests.map(request => requesterForecast(live.data, request.studentId));
  const eligible = forecastStudents.filter(student => student?.outcome === 'SUPPORTED').length;
  const near = forecastStudents.filter(student => student?.outcome === 'SUPPORTED' && student.nearGraduation).length;
  const notEligible = forecastStudents.filter(student => student && ['PASSED', 'PREREQUISITE_NOT_MET', 'NOT_OFFERED'].includes(student.outcome)).length;
  const unknown = forecastStudents.filter(student => !student || student.outcome === 'UNCERTAIN').length;
  return <section className="admin-card request-dashboard-details" aria-labelledby="request-detail-heading">
    <div className="admin-card-title"><div><h2 id="request-detail-heading" tabIndex={-1}>{subject.subjectName}</h2><p className="admin-muted">{subject.subjectCode} · {subject.creditHours} credits</p></div>
      <button type="button" className="admin-primary" onClick={onReview}>Review requests</button></div>
    <div className="request-dashboard-detail-grid">
      <section aria-label="Request breakdown"><h3>Request breakdown</h3>
        <ul className="request-dashboard-bars">{SUBJECT_REQUEST_REASONS.map(reason => <li key={reason}>
          <span>{REASON_NAMES[reason]}</span><strong>{group.reasons[reason]}</strong>
          <div className="request-dashboard-track" aria-hidden="true"><div style={{ width: (group.reasons[reason] / list.requests.length * 100) + '%' }}/></div>
        </li>)}</ul></section>
      <section aria-label="Academic status"><h3>Academic status of requesters</h3>
        {loading ? <p role="status" className="admin-muted">Checking forecast eligibility…</p> : live.error ? <p className="admin-muted">Live eligibility unavailable. Requests can still be reviewed. <button type="button" className="admin-secondary" onClick={live.retry}>Retry</button></p>
          : <dl className="request-dashboard-academic"><div><dt>Eligible in forecast</dt><dd>{eligible}</dd></div><div><dt>Not eligible in forecast</dt><dd>{notEligible}</dd></div><div><dt>Eligible and near graduation</dt><dd>{near}</dd></div><div><dt>Unverified or unavailable</dt><dd>{unknown}</dd></div></dl>}
        <p className="admin-muted">Approving a subject accepts all its requests. Students still choose their subjects.</p>
        <p><Status status={group.status}/></p>
        {!group.offered && <AppLink className="coordinator-link-button" href={scopeHref('/coordinator/forecasts', scope)}>Open Subjects Offered</AppLink>}
      </section>
    </div>
    <h3>Individual requests ({list.requests.length})</h3>
    <div className="admin-table-scroll request-dashboard-individual" role="region" aria-label="Individual requests table" tabIndex={0}>
      <table><thead><tr><th scope="col">Student</th><th scope="col">Reason</th><th scope="col">Forecast eligibility</th><th scope="col">Status</th><th scope="col">Requested</th></tr></thead>
        <tbody>{list.requests.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(request => <tr key={request.requestId}>
          <td><strong>{request.studentName}</strong>{request.matricNo && <span className="coordinator-subject-code">{request.matricNo}</span>}</td>
          <td>{SUBJECT_REQUEST_REASON_LABELS[request.reason].label}{request.notes && <span className="request-dashboard-notes">{request.notes}</span>}</td>
          <td><Eligibility student={requesterForecast(live.data, request.studentId)} loading={loading}/></td><td><Status status={group.status}/></td>
          <td><time dateTime={request.createdAt}>{when(request.createdAt)}</time></td>
        </tr>)}</tbody></table>
    </div>
    {pages > 1 && <div className="admin-pagination"><span>Page {current} of {pages}</span><PagerButtons page={current} pages={pages} onPage={setPage}/></div>}
  </section>;
}

function Dashboard({ client, scope, fields, onRefresh }: { client: CoordinatorClient; scope: ChosenScope; fields: ReactNode; onRefresh: () => void }) {
  const read = useRead(signal => loadRequestDashboard(client, scope, signal), 'requests-dashboard');
  const [query, setQuery] = useState(''), [status, setStatus] = useState(''), [reason, setReason] = useState('');
  const [page, setPage] = useState(1), [selected, setSelected] = useState<number | null>(null), [review, setReview] = useState<number | null>(null);
  const [replies, setReplies] = useState<ReadonlyMap<number, SubjectRequestReply | null>>(new Map());
  const groups = useMemo(() => read.data ? groupRequests(read.data, replies) : [], [read.data, replies]);
  const metrics = requestMetrics(groups), matching = filterRequestGroups(groups, query, status, reason);
  const pages = Math.max(1, Math.ceil(matching.length / PAGE_SIZE)), current = Math.min(page, pages);
  const shown = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const active = matching.find(group => group.subject.subjectId === selected) ?? shown[0];
  const reviewed = groups.find(group => group.subject.subjectId === review);
  const cache: RequestListCache = useMemo(() => new Map(groups.map(group => [String(group.subject.subjectId), group.list])), [groups]);
  const change = (apply: () => void) => { apply(); setPage(1); setSelected(null); };
  return <>
    <section className="admin-card coordinator-forecast-card" aria-label="Subject requests scope">
      <div className="coordinator-offered-header"><div className="coordinator-forecast-scope">{fields}</div></div>
      {read.data && <div className="request-dashboard-state"><span>{phaseText(read.data.decisions)}</span><span className="admin-muted">Updated {when(read.data.decisions.asOf)}</span></div>}
    </section>
    <Panel error={read.error} retry={onRefresh} label="subject requests">{read.data && <>
      <dl className="request-dashboard-metrics" aria-label="Request totals">
        {([['Total requests', metrics.requests], ['Subjects requested', metrics.subjects], ['Pending review', metrics.pending], ['Subjects without an offer', metrics.notOffered]] as const).map(([label, value]) => <div className="admin-card" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <section className="admin-card request-dashboard-summary" aria-labelledby="request-summary-heading">
        <div className="admin-card-title"><h2 id="request-summary-heading">Requests by subject</h2><IconButton icon="refresh" label="Refresh subject requests" onClick={onRefresh}/></div>
        <TableToolbar label="Filter requested subjects">
          <SearchField label="Search subjects" placeholder="Subject name or code" value={query} onChange={value => change(() => setQuery(value))}/>
          <FilterMenu groups={[
            { id: 'status', heading: 'Request status', value: status, options: Object.entries(SUBJECT_REQUEST_STATUS_LABELS).map(([value, label]) => ({ value, label })), onChange: value => change(() => setStatus(value)) },
            { id: 'reason', heading: 'Request reason', value: reason, options: SUBJECT_REQUEST_REASONS.map(value => ({ value, label: REASON_NAMES[value] })), onChange: value => change(() => setReason(value)) },
          ]}/>
          {(query || status || reason) && <ClearFilters onClear={() => change(() => { setQuery(''); setStatus(''); setReason(''); })}/>}
        </TableToolbar>
        {groups.length === 0 ? <p role="status" className="admin-empty">No subject requests for this programme, learning centre and semester.</p> : !matching.length ? <p role="status" className="admin-empty">No subjects match these filters.</p> :
          <div className="admin-table-scroll request-dashboard-table" role="region" aria-label="Requests by subject table" tabIndex={0}>
            <table><thead><tr><th scope="col">Subject</th><th scope="col">Offered</th>{SUBJECT_REQUEST_REASONS.map(key => <th scope="col" className="admin-number" key={key}>{REASON_NAMES[key]}</th>)}<th scope="col" className="admin-number">Total</th><th scope="col">Status</th></tr></thead>
              <tbody>{shown.map(group => <tr key={group.subject.subjectId} className={group === active ? 'request-dashboard-selected' : undefined}>
                <td><button type="button" className="request-dashboard-subject" aria-pressed={group === active} onClick={() => {
                  setSelected(group.subject.subjectId);
                  requestAnimationFrame(() => document.getElementById('request-detail-heading')?.focus());
                }}><strong>{group.subject.subjectName}</strong><span className="coordinator-subject-code">{group.subject.subjectCode}</span></button></td>
                <td><span className={'admin-pill coordinator-pill-' + (group.offered ? 'success' : 'muted')}>{group.offered ? 'Offered' : 'Not offered'}</span></td>
                {SUBJECT_REQUEST_REASONS.map(key => <td className="admin-number" key={key}>{group.reasons[key]}</td>)}<td className="admin-number"><strong>{group.list.requests.length}</strong></td><td><Status status={group.status}/></td>
              </tr>)}</tbody></table>
          </div>}
        {pages > 1 && <div className="admin-pagination"><span>{matching.length} subjects · Page {current} of {pages}</span><PagerButtons page={current} pages={pages} onPage={value => { setPage(value); setSelected(null); }}/></div>}
      </section>
      {active && <SubjectDetails key={active.subject.subjectId} client={client} scope={scope} group={active} onReview={() => setReview(active.subject.subjectId)}/>}
      {reviewed && <SubjectRequestsDialog key={reviewed.subject.subjectId} client={client} scope={scope} subjectId={reviewed.subject.subjectId} subjectCode={reviewed.subject.subjectCode}
        editable={read.data.decisions.editable} approved={reviewed.offered} cache={cache} onClose={() => setReview(null)}
        onReplyChange={reply => setReplies(previous => new Map(previous).set(reviewed.subject.subjectId, reply))}/>}
    </>}</Panel>
  </>;
}

export function SubjectRequestsPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId } = readScope(search);
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  const [refresh, setRefresh] = useState(0);
  const fields = (data: ForecastContext) => <ScopeFields context={data} path={requestsPath} programmeId={programmeId} learningCentreId={learningCentreId}/>;
  return <>
    <PageHeading title="Subject Requests"/>
    <Panel error={context.error} retry={context.retry} label="subject requests scope">{context.data && (scope
      ? <Dashboard key={[scope.programmeId, scope.learningCentreId, scope.targetSemesterId, refresh].join('|')} client={client} scope={scope} fields={fields(context.data)} onRefresh={() => setRefresh(value => value + 1)}/>
      : <section className="admin-card coordinator-forecast-card" aria-label="Subject requests scope"><div className="coordinator-offered-header"><div className="coordinator-forecast-scope">{fields(context.data)}</div></div></section>)}</Panel>
  </>;
}
