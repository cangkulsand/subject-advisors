import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import {
  REQUEST_ACADEMIC_STATUS_LABELS, REQUEST_OFFERING_STATUS_LABELS, SUBJECT_REQUEST_NOTES_MAX, SUBJECT_REQUEST_NOTICE, SUBJECT_REQUEST_REASON_LABELS, SUBJECT_REQUEST_REASONS, SUBJECT_REQUEST_STATUS_LABELS,
  type CreateSubjectRequestInput, type RequestableSubject, type StudentSubjectRequest, type SubjectRequestReason, type SubjectRequestsPageData,
} from '../../../../../packages/shared/src/offerings/subject-requests';
import { ClearFilters, FilterMenu, SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { readViewAs } from '../auth/view-as-header';
import { SubjectRequestApiError, type SubjectRequestsClient } from './client';
import '../../app/typography.css';
import './subject-requests.css';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const errorText = (error: unknown) => error instanceof Error && error.message ? error.message : 'Something went wrong. Please retry.';

/** Why the form is hidden, in one short sentence; null while requests are open. */
function closedText(data: SubjectRequestsPageData): string | null {
  const { window } = data;
  if (window.status === 'OPEN') return null;
  if (window.status === 'CLOSED') return 'Requests are closed for this semester.';
  if (window.status === 'NOT_OPEN') return `Requests open on ${window.selectionOpensAt ? day(window.selectionOpensAt) : 'a date to be announced'}.`;
  if (window.status === 'NOT_SCHEDULED') return "Requests aren't open yet.";
  if (window.status === 'NO_LEARNING_CENTRE') return 'Choose your learning centre in your profile first.';
  return 'No upcoming semester yet.';
}

/** The curriculum stays visible even after a request, and when selection is closed. */
function CurriculumTable({ data, selected, readOnly, busy, onSelect }: { data: SubjectRequestsPageData; selected: string | null; readOnly: boolean; busy: boolean; onSelect: (id: string) => void }) {
  const [query, setQuery] = useState(''), [academic, setAcademic] = useState(''), [offering, setOffering] = useState('');
  const needle = query.trim().toLowerCase();
  const available = new Set(data.requestable.map(subject => subject.subjectId));
  // Older servers only send the permitted list. Neither display metadata nor filters grant permission.
  const curriculum = data.curriculumSubjects ?? data.requestable.map(item => ({
    ...item, academicStatus: 'UNKNOWN' as const, offeringStatus: 'NOT_OFFERED' as const, alreadyRequested: false,
  }));
  const subjects = curriculum.filter(subject =>
    (!needle || subject.code.toLowerCase().includes(needle) || subject.name.toLowerCase().includes(needle)) &&
    (!academic || subject.academicStatus === academic) && (!offering || subject.offeringStatus === offering))
    .sort((a, b) => Number(available.has(b.subjectId)) - Number(available.has(a.subjectId)) || a.code.localeCompare(b.code));
  const filtered = !!(query || academic || offering);
  return <section className="requests-card requests-curriculum" aria-labelledby="requests-curriculum">
    <div className="requests-card-head"><h2 id="requests-curriculum">Subjects</h2><span className="requests-count">{subjects.length} of {curriculum.length}</span></div>
    <TableToolbar label="Filter curriculum subjects">
      <FilterMenu label="Academic status" showValue groups={[{ id: 'academic', heading: 'Academic status', allLabel: 'All', value: academic, onChange: setAcademic, options: Object.entries(REQUEST_ACADEMIC_STATUS_LABELS).map(([value, label]) => ({ value, label })) }]}/>
      <FilterMenu label="Offering status" showValue groups={[{ id: 'offering', heading: 'Offering status', allLabel: 'All', value: offering, onChange: setOffering, options: Object.entries(REQUEST_OFFERING_STATUS_LABELS).map(([value, label]) => ({ value, label })) }]}/>
      <SearchField label="Search subject code or name" value={query} onChange={setQuery} placeholder="Search subject code or name"/>
      {filtered && <ClearFilters onClear={() => { setQuery(''); setAcademic(''); setOffering(''); }}/>}
    </TableToolbar>
    {subjects.length === 0 ? <p className="requests-empty" role="status">{filtered ? 'No matching subjects.' : 'No curriculum subjects are available.'}</p> :
      <div className="requests-table-scroll" role="region" aria-label="Curriculum subjects table" tabIndex={0}>
        <table className="requests-table">
          <thead><tr><th scope="col">Subject</th><th scope="col">Academic status</th><th scope="col">Offering status</th><th scope="col">Action</th></tr></thead>
          <tbody>{subjects.map(subject => {
            const active = selected === subject.subjectId;
            const disabled = !available.has(subject.subjectId) || readOnly || busy;
            return <tr key={subject.subjectId} className={active ? 'requests-selected' : undefined}>
              <td><strong>{subject.name}</strong><span className="requests-code">{subject.code} · {subject.creditHours} credits</span></td>
              <td><span className="requests-mobile-label" aria-hidden="true">Academic status</span><span className={'requests-status academic-' + subject.academicStatus.toLowerCase()}>{REQUEST_ACADEMIC_STATUS_LABELS[subject.academicStatus]}</span></td>
              <td><span className="requests-mobile-label" aria-hidden="true">Offering status</span><span className={'requests-status offering-' + subject.offeringStatus.toLowerCase()}>{REQUEST_OFFERING_STATUS_LABELS[subject.offeringStatus]}</span></td>
              <td><button type="button" className={active ? 'requests-primary' : 'requests-secondary requests-select'} aria-label={(subject.alreadyRequested ? 'Requested ' : 'Request ') + subject.code}
                aria-pressed={active} disabled={disabled} onClick={() => onSelect(subject.subjectId)}>{subject.alreadyRequested ? 'Requested' : 'Request'}</button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    <p className="requests-muted">The list shows saved academic results.{data.requestable.length > 0 && ' Subjects you can request appear first.'}</p>
  </section>;
}

function RequestForm({ subject, readOnly, busy, setBusy, onClear, onSend, headingRef }: {
  subject: RequestableSubject | null; readOnly: boolean; busy: boolean; setBusy: (value: boolean) => void;
  onClear: () => void; onSend: (input: CreateSubjectRequestInput) => Promise<void>; headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const [reason, setReason] = useState<SubjectRequestReason | ''>(''), [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ subject?: string; reason?: string }>({}), [failure, setFailure] = useState('');
  const notesId = useId(), reasonId = useId();
  const clear = () => { setReason(''); setNotes(''); setErrors({}); setFailure(''); onClear(); };
  const submit = async () => {
    if (busy || readOnly) return;
    const next = { ...(subject ? {} : { subject: 'Choose a subject.' }), ...(!subject || reason ? {} : { reason: 'Choose a reason.' }) };
    setErrors(next); setFailure('');
    if (!subject || !reason) return;
    setBusy(true);
    try { await onSend({ subjectId: subject.subjectId, reason, notes: notes.trim() || null }); clear(); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  };
  return <form className="requests-card requests-form" aria-labelledby="requests-new" noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
    <h2 id="requests-new" ref={headingRef} tabIndex={-1}>New request</h2>
    {subject ? <div className="requests-selection">
      <strong>{subject.name}</strong><span className="requests-code">{subject.code} · {subject.creditHours} credits</span>
    </div> : <p className="requests-empty">Select a subject from your curriculum to start.</p>}
    {errors.subject && <p className="requests-error" role="alert">{errors.subject}</p>}
    {subject && (subject.otherRequests > 0 || subject.prerequisiteNotice.length > 0) && <div className="requests-insights">
      {subject.otherRequests > 0 && <p className="requests-demand">{subject.otherRequests === 1 ? '1 other student asked for this.' : `${subject.otherRequests} other students asked for this.`}</p>}
      {subject.prerequisiteNotice.length > 0 && <div className="requests-warning"><strong>Check prerequisites</strong>{subject.prerequisiteNotice.map(text => <p key={text}>{text}</p>)}</div>}
    </div>}
    <fieldset className="requests-field" aria-describedby={errors.reason ? reasonId : undefined} disabled={!subject || busy || readOnly}>
      <legend>Reason</legend>
      <div className="requests-reasons">{SUBJECT_REQUEST_REASONS.map(code => {
        const { label: text, tag } = SUBJECT_REQUEST_REASON_LABELS[code];
        return <label key={code} className={'requests-reason' + (reason === code ? ' is-checked' : '')}>
          <input type="radio" name="requests-reason" value={code} checked={reason === code} onChange={() => { setReason(code); setErrors(current => ({ ...current, reason: undefined })); }}/>
          <span>{text}</span>{tag && <span className={'requests-tag ' + (tag === 'Highest priority' ? 'is-highest' : 'is-high')}>{tag}</span>}
        </label>
      })}</div>
      {errors.reason && <p id={reasonId} className="requests-error">{errors.reason}</p>}
    </fieldset>
    <div className="requests-field">
      <label htmlFor={notesId}>Notes</label>
      <textarea id={notesId} rows={3} maxLength={SUBJECT_REQUEST_NOTES_MAX} placeholder="Optional" disabled={!subject || busy || readOnly} value={notes} onChange={event => setNotes(event.target.value)}/>
    </div>
    {failure && <p className="requests-error" role="alert">{failure}</p>}
    <p className="requests-muted">{SUBJECT_REQUEST_NOTICE} It does not register you for a subject.</p>
    <div className="requests-actions">
      <button type="button" className="requests-secondary" onClick={clear} disabled={busy || readOnly}>Clear</button>
      <button type="submit" className="requests-primary" disabled={busy || readOnly} title={readOnly ? 'Read only while viewing as a student' : undefined}>Send request</button>
    </div>
  </form>;
}

type RequestActivity = { busy: boolean; setBusy: (value: boolean) => void };

function RequestWorkspace({ data, closed, readOnly, onSend, busy, setBusy }: RequestActivity & { data: SubjectRequestsPageData; closed: boolean; readOnly: boolean; onSend: (input: CreateSubjectRequestInput) => Promise<void> }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const subject = data.requestable.find(item => item.subjectId === selectedId) ?? null;
  const activeId = subject?.subjectId;
  useEffect(() => { if (activeId) heading.current?.focus(); }, [activeId]);
  return <div className={'requests-workspace' + (closed ? ' is-closed' : '')}>
    <CurriculumTable data={data} selected={subject?.subjectId ?? null} readOnly={readOnly || closed} busy={busy} onSelect={setSelectedId}/>
    {!closed && <RequestForm key={selectedId ?? 'empty'} subject={subject} readOnly={readOnly} busy={busy} setBusy={setBusy} onClear={() => setSelectedId(null)} onSend={onSend} headingRef={heading}/>}
  </div>;
}

const statusClass: Record<StudentSubjectRequest['status'], string> = { WAITING: 'is-waiting', ACCEPTED: 'is-accepted', DECLINED: 'is-declined', NOT_OFFERED: 'is-not-offered' };

function MyRequests({ requests, semester, canWithdraw, readOnly, onWithdraw, busy, setBusy }: RequestActivity & { requests: StudentSubjectRequest[]; semester: string | null; canWithdraw: boolean; readOnly: boolean; onWithdraw: (request: StudentSubjectRequest) => Promise<void> }) {
  const [failure, setFailure] = useState('');
  const withdraw = async (request: StudentSubjectRequest) => {
    if (busy || readOnly) return;
    setBusy(true); setFailure('');
    try { await onWithdraw(request); } catch (error) { setFailure(errorText(error)); } finally { setBusy(false); }
  };
  return <section className="requests-card" aria-labelledby="requests-mine">
    <div className="requests-card-head"><h2 id="requests-mine">My requests</h2>
      {requests.length > 0 && <span className="requests-count">{requests.length === 1 ? '1 request' : `${requests.length} requests`}</span>}</div>
    {failure && <p className="requests-error" role="alert">{failure}</p>}
    {requests.length === 0 ? <p className="requests-empty">No requests yet.</p>
      : <ul className="requests-list" aria-label="My requests">{requests.map(request => {
        const note = request.status === 'DECLINED' ? request.remark : request.status === 'ACCEPTED' ? (semester ? `Subject offered for ${semester}.` : 'Subject offered.') : null;
        return <li key={request.requestId} className="requests-item">
          <div className="requests-item-main">
            <p><strong>{request.code}</strong> <span>{request.name}</span></p>
            <p className="requests-muted">{SUBJECT_REQUEST_REASON_LABELS[request.reason].label} · {day(request.createdAt)}</p>
            {request.notes && <p className="requests-muted">{request.notes}</p>}
            {note && <p className={'requests-note ' + statusClass[request.status]}>{note}</p>}
          </div>
          <div className="requests-item-side">
            <span className={'requests-status ' + statusClass[request.status]}>{SUBJECT_REQUEST_STATUS_LABELS[request.status]}</span>
            {canWithdraw && request.status === 'WAITING' && <button type="button" className="requests-link" aria-label={`Withdraw ${request.code}`}
              disabled={readOnly || busy} title={readOnly ? 'Read only while viewing as a student' : undefined} onClick={() => void withdraw(request)}>Withdraw</button>}
          </div>
        </li>;
      })}</ul>}
  </section>;
}

/** Subject requests (S4-P004-005, FR-C7): only server-listed subjects can be requested. */
export function SubjectRequestsPage({ client }: { client: SubjectRequestsClient }) {
  const [data, setData] = useState<SubjectRequestsPageData | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [notice, setNotice] = useState('');
  const readOnly = readViewAs()?.role === 'STUDENT';
  // Serialize changes and their refreshes so older responses cannot restore a withdrawn request.
  const [busy, setBusy] = useState(false);
  const session = useRef<AbortSignal | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    session.current = controller.signal;
    setError(''); setData(null); setBusy(false); setNotice('');
    client.load(controller.signal).then(loaded => { if (!controller.signal.aborted) setData(loaded); }, failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [client, attempt]);
  const reload = async (signal: AbortSignal) => {
    if (signal.aborted) return;
    const loaded = await client.load(signal);
    if (!signal.aborted) setData(loaded);
  };
  const send = async (input: CreateSubjectRequestInput) => {
    const signal = session.current;
    if (!signal || signal.aborted) return;
    setNotice(''); setError('');
    try {
      const created = await client.create(input);
      if (signal.aborted) return;
      setData(current => current ? { ...current, requestable: current.requestable.filter(item => item.subjectId !== created.subjectId),
        curriculumSubjects: current.curriculumSubjects?.map(item => item.subjectId === created.subjectId ? { ...item, alreadyRequested: true } : item),
        requests: [created, ...current.requests.filter(item => item.requestId !== created.requestId)] } : current);
    }
    catch (failure) {
      // The window moved or the subject changed meanwhile: show the current state.
      if (failure instanceof SubjectRequestApiError && ['PICKS_CLOSED', 'PICKS_NOT_OPEN', 'SUBJECT_NOT_REQUESTABLE', 'ALREADY_REQUESTED'].includes(failure.code)) await reload(signal).catch(() => undefined);
      throw failure;
    }
    setNotice('Request sent.');
    await reload(signal).catch(() => undefined);
  };
  const withdraw = async (request: StudentSubjectRequest) => {
    const signal = session.current;
    if (!signal || signal.aborted) return;
    setNotice(''); setError('');
    try { await client.withdraw(request.requestId); }
    catch (failure) { await reload(signal).catch(() => undefined); throw failure; }
    if (signal.aborted) return;
    setData(current => {
      if (!current) return current;
      const curriculumSubjects = current.curriculumSubjects?.map(item => item.subjectId === request.subjectId ? { ...item, alreadyRequested: false } : item);
      // Wait for the server to recheck eligibility before letting the student request it again.
      return { ...current, curriculumSubjects, requests: current.requests.filter(item => item.requestId !== request.requestId) };
    });
    setNotice('Request withdrawn.');
    await reload(signal).catch(() => { if (!signal.aborted) setError('Request withdrawn. Refresh to update available subjects.'); });
  };
  const semester = data?.semester ? `${data.semester.academicYear} · Semester ${data.semester.semesterNo}` : null;
  const closed = data ? closedText(data) : null;
  return <div className="requests" aria-busy={!data && !error}>
    <header className="requests-head">
      <h1>Subject requests</h1>
      {semester && <p className="requests-semester">{semester}</p>}
      <p>Your coordinator reviews requests. You still need to select any subject they offer.</p>
    </header>
    {notice && <p className="requests-card requests-notice" role="status">{notice}</p>}
    {error && <section className="requests-card" role="alert"><p>{error}</p><button type="button" className="requests-secondary" onClick={() => setAttempt(value => value + 1)}>Retry</button></section>}
    {!data && !error && <section className="requests-card requests-loading" role="status">Loading…</section>}
    {data && <>
      {closed && <section className="requests-card requests-closed"><p>{closed}</p>
        {data.window.status === 'NO_LEARNING_CENTRE' && <a href="/student/profile">Open profile</a>}</section>}
      <RequestWorkspace busy={busy} setBusy={setBusy} data={data} closed={!!closed} readOnly={readOnly} onSend={send}/>
      <MyRequests busy={busy} setBusy={setBusy} requests={data.requests} semester={semester} canWithdraw={!closed} readOnly={readOnly} onWithdraw={withdraw}/>
    </>}
  </div>;
}
