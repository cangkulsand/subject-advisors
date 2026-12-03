import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  SUBJECT_REQUEST_NOTES_MAX, SUBJECT_REQUEST_NOTICE, SUBJECT_REQUEST_REASON_LABELS, SUBJECT_REQUEST_REASONS, SUBJECT_REQUEST_STATUS_LABELS,
  type CreateSubjectRequestInput, type RequestableSubject, type StudentSubjectRequest, type SubjectRequestReason, type SubjectRequestsPageData,
} from '../../../../../packages/shared/src/offerings/subject-requests';
import { readViewAs } from '../auth/view-as-header';
import { SubjectRequestApiError, type SubjectRequestsClient } from './client';
import '../../app/typography.css';
import './subject-requests.css';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const errorText = (error: unknown) => error instanceof Error && error.message ? error.message : 'Something went wrong. Please retry.';
const label = (subject: RequestableSubject) => `${subject.code} · ${subject.name}`;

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

/** Searchable subject list (ARIA combobox with a listbox popup). */
function SubjectPicker({ subjects, value, onChange, error }: { subjects: RequestableSubject[]; value: RequestableSubject | null; onChange: (subject: RequestableSubject | null) => void; error?: string }) {
  const id = useId(), [query, setQuery] = useState(''), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const term = query.trim().toLowerCase();
  const matches = value ? [] : subjects.filter(subject => !term || subject.code.toLowerCase().includes(term) || subject.name.toLowerCase().includes(term)).slice(0, 8);
  const choose = (subject: RequestableSubject) => { onChange(subject); setQuery(label(subject)); setOpen(false); };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); setActive(index => Math.min(index + 1, Math.max(matches.length - 1, 0))); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(index - 1, 0)); }
    else if (event.key === 'Enter' && open && matches[active]) { event.preventDefault(); choose(matches[active]!); }
    else if (event.key === 'Escape') setOpen(false);
  };
  const shown = open && matches.length > 0;
  return <div className="requests-field requests-combobox">
    <label htmlFor={id + 'input'}>Subject</label>
    <div className="requests-search">
      <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>
      <input id={id + 'input'} role="combobox" aria-expanded={shown} aria-controls={id + 'list'} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={shown ? id + 'option' + active : undefined} aria-invalid={error ? true : undefined} aria-describedby={error ? id + 'error' : undefined}
        placeholder="Search code or name" value={query} onKeyDown={keys} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); if (value) onChange(null); }}/>
    </div>
    {shown && <ul id={id + 'list'} role="listbox" className="requests-options" aria-label="Subjects">
      {matches.map((subject, index) => <li key={subject.subjectId} id={id + 'option' + index} role="option" aria-selected={index === active}
        onMouseDown={event => { event.preventDefault(); choose(subject); }} onMouseEnter={() => setActive(index)}>
        <strong>{subject.code}</strong><span>{subject.name}</span></li>)}
    </ul>}
    {open && !value && term && matches.length === 0 && <p className="requests-hint" role="status">No matching subject.</p>}
    {error && <p id={id + 'error'} className="requests-error">{error}</p>}
  </div>;
}

function RequestForm({ data, readOnly, onSend }: { data: SubjectRequestsPageData; readOnly: boolean; onSend: (input: CreateSubjectRequestInput) => Promise<void> }) {
  const [subject, setSubject] = useState<RequestableSubject | null>(null), [reason, setReason] = useState<SubjectRequestReason | ''>(''), [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<{ subject?: string; reason?: string }>({}), [failure, setFailure] = useState(''), [busy, setBusy] = useState(false);
  const notesId = useId(), reasonId = useId(), [round, setRound] = useState(0);
  // A new key empties the search box too.
  const clear = () => { setSubject(null); setReason(''); setNotes(''); setErrors({}); setFailure(''); setRound(value => value + 1); };
  const submit = async () => {
    const next = { ...(subject ? {} : { subject: 'Choose a subject.' }), ...(reason ? {} : { reason: 'Choose a reason.' }) };
    setErrors(next); setFailure('');
    if (!subject || !reason) return;
    setBusy(true);
    try { await onSend({ subjectId: subject.subjectId, reason, notes: notes.trim() || null }); clear(); }
    catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  };
  return <form className="requests-card requests-form" aria-labelledby="requests-new" noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
    <h2 id="requests-new">New request</h2>
    <SubjectPicker key={round} subjects={data.requestable} value={subject} onChange={value => { setSubject(value); setErrors(current => ({ ...current, subject: undefined })); }} error={errors.subject}/>
    {subject && (subject.otherRequests > 0 || subject.prerequisiteNotice.length > 0) && <div className="requests-insights">
      {subject.otherRequests > 0 && <p className="requests-demand"><span aria-hidden="true">●</span>{subject.otherRequests === 1 ? '1 other student asked for this.' : `${subject.otherRequests} other students asked for this.`}</p>}
      {subject.prerequisiteNotice.length > 0 && <div className="requests-warning"><strong>Check prerequisites</strong>{subject.prerequisiteNotice.map(text => <p key={text}>{text}</p>)}</div>}
    </div>}
    <fieldset className="requests-field" aria-describedby={errors.reason ? reasonId : undefined}>
      <legend>Reason</legend>
      <div className="requests-reasons">{SUBJECT_REQUEST_REASONS.map(code => {
        const { label: text, tag } = SUBJECT_REQUEST_REASON_LABELS[code];
        return <label key={code} className={'requests-reason' + (reason === code ? ' is-checked' : '')}>
          <input type="radio" name="requests-reason" value={code} checked={reason === code} onChange={() => { setReason(code); setErrors(current => ({ ...current, reason: undefined })); }}/>
          <span>{text}</span>{tag && <span className={'requests-tag ' + (tag === 'Highest priority' ? 'is-highest' : 'is-high')}>{tag}</span>}
        </label>;
      })}</div>
      {errors.reason && <p id={reasonId} className="requests-error">{errors.reason}</p>}
    </fieldset>
    <div className="requests-field">
      <label htmlFor={notesId}>Notes</label>
      <textarea id={notesId} rows={3} maxLength={SUBJECT_REQUEST_NOTES_MAX} placeholder="Optional" value={notes} onChange={event => setNotes(event.target.value)}/>
    </div>
    {failure && <p className="requests-error" role="alert">{failure}</p>}
    <div className="requests-actions">
      <p className="requests-muted">{SUBJECT_REQUEST_NOTICE}</p>
      <button type="button" className="requests-secondary" onClick={clear} disabled={busy}>Clear</button>
      <button type="submit" className="requests-primary" disabled={busy || readOnly} title={readOnly ? 'Read only while viewing as a student' : undefined}>Send request</button>
    </div>
  </form>;
}

const statusClass: Record<StudentSubjectRequest['status'], string> = { WAITING: 'is-waiting', ACCEPTED: 'is-accepted', DECLINED: 'is-declined', NOT_OFFERED: 'is-not-offered' };

function MyRequests({ requests, semester, canWithdraw, readOnly, onWithdraw }: { requests: StudentSubjectRequest[]; semester: string | null; canWithdraw: boolean; readOnly: boolean; onWithdraw: (request: StudentSubjectRequest) => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null), [failure, setFailure] = useState('');
  const withdraw = async (request: StudentSubjectRequest) => {
    setBusy(request.requestId); setFailure('');
    try { await onWithdraw(request); } catch (error) { setFailure(errorText(error)); } finally { setBusy(null); }
  };
  return <section className="requests-card" aria-labelledby="requests-mine">
    <div className="requests-card-head"><h2 id="requests-mine">My requests</h2>
      {requests.length > 0 && <span className="requests-count">{requests.length === 1 ? '1 request' : `${requests.length} requests`}</span>}</div>
    {failure && <p className="requests-error" role="alert">{failure}</p>}
    {requests.length === 0 ? <p className="requests-empty">No requests yet.</p>
      : <ul className="requests-list" aria-label="My requests">{requests.map(request => {
        const note = request.status === 'DECLINED' ? request.remark : request.status === 'ACCEPTED' ? (semester ? `Approved for ${semester}.` : 'Approved.') : null;
        return <li key={request.requestId} className="requests-item">
          <div className="requests-item-main">
            <p><strong>{request.code}</strong> <span>{request.name}</span></p>
            <p className="requests-muted">{SUBJECT_REQUEST_REASON_LABELS[request.reason].label} · {day(request.createdAt)}</p>
            {note && <p className={'requests-note ' + statusClass[request.status]}>{note}</p>}
          </div>
          <div className="requests-item-side">
            <span className={'requests-status ' + statusClass[request.status]}>{SUBJECT_REQUEST_STATUS_LABELS[request.status]}</span>
            {canWithdraw && request.status === 'WAITING' && <button type="button" className="requests-link" aria-label={`Withdraw ${request.code}`}
              disabled={readOnly || busy !== null} title={readOnly ? 'Read only while viewing as a student' : undefined} onClick={() => void withdraw(request)}>Withdraw</button>}
          </div>
        </li>;
      })}</ul>}
  </section>;
}

/** Subject requests (S4-P004-005, FR-C7): ask the coordinator to offer a subject missing from next semester's list. */
export function SubjectRequestsPage({ client }: { client: SubjectRequestsClient }) {
  const [data, setData] = useState<SubjectRequestsPageData | null>(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0), [notice, setNotice] = useState('');
  const readOnly = readViewAs()?.role === 'STUDENT';
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    client.load(controller.signal).then(loaded => { if (!controller.signal.aborted) setData(loaded); }, failure => { if (!controller.signal.aborted) setError(errorText(failure)); });
    return () => controller.abort();
  }, [client, attempt]);
  const reload = async () => { const loaded = await client.load(); if (mounted.current) setData(loaded); };
  const send = async (input: CreateSubjectRequestInput) => {
    setNotice('');
    try { await client.create(input); }
    catch (failure) {
      // The window moved or the subject changed meanwhile: show the current state.
      if (failure instanceof SubjectRequestApiError && ['PICKS_CLOSED', 'PICKS_NOT_OPEN', 'SUBJECT_NOT_REQUESTABLE', 'ALREADY_REQUESTED'].includes(failure.code)) void reload().catch(() => undefined);
      throw failure;
    }
    setNotice('Request sent.');
    await reload().catch(() => undefined);
  };
  const withdraw = async (request: StudentSubjectRequest) => {
    setNotice('');
    try { await client.withdraw(request.requestId); }
    catch (failure) { void reload().catch(() => undefined); throw failure; }
    setNotice('Request withdrawn.');
    await reload().catch(() => undefined);
  };
  const semester = data?.semester ? `${data.semester.academicYear} · Semester ${data.semester.semesterNo}` : null;
  const closed = data ? closedText(data) : null;
  return <div className="requests" aria-busy={!data && !error}>
    <header className="requests-head">
      <h1>Subject requests</h1>
      {semester && <p className="requests-semester">{semester}</p>}
    </header>
    <p className="requests-sr" role="status">{notice}</p>
    {error && <section className="requests-card" role="alert"><p>{error}</p><button type="button" className="requests-secondary" onClick={() => setAttempt(value => value + 1)}>Retry</button></section>}
    {!data && !error && <section className="requests-card requests-loading" role="status">Loading…</section>}
    {data && <>
      {closed ? <section className="requests-card requests-closed"><p>{closed}</p>
        {data.window.status === 'NO_LEARNING_CENTRE' && <a href="/student/profile">Open profile</a>}</section>
        : <RequestForm data={data} readOnly={readOnly} onSend={send}/>}
      <MyRequests requests={data.requests} semester={semester} canWithdraw={!closed} readOnly={readOnly} onWithdraw={withdraw}/>
    </>}
  </div>;
}
