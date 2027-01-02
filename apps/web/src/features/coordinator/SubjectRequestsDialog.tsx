import { useEffect, useId, useRef, useState } from 'react';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { SubjectRequestList } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { SUBJECT_REQUEST_REASON_LABELS, SUBJECT_REQUEST_REMARK_MAX } from '../../../../../packages/shared/src/offerings/subject-requests';
import type { CoordinatorClient } from './client';
import { errorText, Panel, ReadOnlyDialog, useRead } from './coordinator-ui';

/**
 * Requests already loaded on the open forecast page, keyed by `subjectId` (S4-P004-004). Memory only: they hold personal data,
 * so they are never written to browser storage. The page clears the cache on Refresh and when it is left.
 */
export type RequestListCache = Map<string, SubjectRequestList>;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** Decline with one message every requester sees; edit or undo while decisions are open. */
function Reply({ data, editable, approved, onSave, onUndo }: { data: SubjectRequestList; editable: boolean; approved: boolean; onSave: (remark: string) => Promise<void>; onUndo: () => Promise<void> }) {
  const [editing, setEditing] = useState(false), [remark, setRemark] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const fieldId = useId(), box = useRef<HTMLDivElement>(null), refocus = useRef(false);
  // The control that triggered a change unmounts: move focus to the control that replaces it (Edit or Decline).
  useEffect(() => {
    if (!refocus.current || editing || busy) return;
    refocus.current = false;
    box.current?.querySelector<HTMLButtonElement>('[data-next-focus]')?.focus();
  });
  const done = () => { refocus.current = true; setEditing(false); };
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); done(); } catch (failure) { setError(errorText(failure)); } finally { setBusy(false); }
  };
  // An approved subject's requests are accepted; a decline would never reach the students (review).
  if (approved) return <div className="coordinator-request-decline"><span className="admin-muted">{data.requests.length === 1 ? '1 student' : `${data.requests.length} students`}</span>
    <span className="admin-pill coordinator-request-approved-pill">Approved</span></div>;
  return <div ref={box}>{body()}</div>;
  function body() {
  if (editing) return <form className="coordinator-request-reply" onSubmit={event => { event.preventDefault(); if (remark.trim()) void run(() => onSave(remark.trim())); }}>
    <label htmlFor={fieldId}>Message to students</label>
    <textarea id={fieldId} rows={2} maxLength={SUBJECT_REQUEST_REMARK_MAX} value={remark} required autoFocus onChange={event => setRemark(event.target.value)}/>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    <div className="coordinator-request-reply-actions">
      <button type="button" className="admin-secondary" onClick={() => { setError(''); done(); }} disabled={busy}>Cancel</button>
      <button type="submit" className="admin-primary" disabled={busy || !remark.trim()}>Save</button>
    </div>
  </form>;
  if (data.reply) return <div className="coordinator-request-declined" role="status">
    <span className="admin-pill coordinator-request-declined-pill">Declined</span>
    <p>{data.reply.remark}</p>
    {editable && <div className="coordinator-request-reply-actions">
      <button type="button" className="admin-secondary" data-next-focus disabled={busy} onClick={() => { setRemark(data.reply!.remark); setEditing(true); }}>Edit</button>
      <button type="button" className="admin-secondary" disabled={busy} onClick={() => void run(onUndo)}>Undo</button>
    </div>}
    {error && <p className="admin-form-error" role="alert">{error}</p>}
  </div>;
  return editable && data.requests.length > 0
    ? <div className="coordinator-request-decline"><span className="admin-muted">{data.requests.length === 1 ? '1 student' : `${data.requests.length} students`}</span>
      <button type="button" className="admin-secondary" data-next-focus onClick={() => { setRemark(''); setEditing(true); }}>Decline</button></div>
    : null;
  }
}

function Requests({ data, editable, approved, onSave, onUndo }: { data: SubjectRequestList; editable: boolean; approved: boolean; onSave: (remark: string) => Promise<void>; onUndo: () => Promise<void> }) {
  return <>
    <Reply data={data} editable={editable} approved={approved} onSave={onSave} onUndo={onUndo}/>
    {data.requests.length === 0 ? <div className="admin-empty" role="status"><p>No requests yet.</p></div>
      : <ul className="coordinator-request-list">{data.requests.map(request => {
        const reason = SUBJECT_REQUEST_REASON_LABELS[request.reason];
        return <li key={request.requestId} className="coordinator-request-card">
          <div className="coordinator-request-who"><strong>{request.studentName}</strong>{request.matricNo && <span className="coordinator-subject-code">{request.matricNo}</span>}
            <time dateTime={request.createdAt}>{day(request.createdAt)}</time></div>
          <div className="coordinator-request-why"><span>{reason.label}</span>
            {reason.tag && <span className={'admin-pill ' + (reason.tag === 'Highest priority' ? 'coordinator-priority-highest' : 'coordinator-priority-high')}>{reason.tag}</span>}</div>
          {request.notes && <p className="coordinator-request-notes">{request.notes}</p>}
        </li>;
      })}</ul>}
  </>;
}

/** The students who asked for one subject, highest priority first; decline or undo while decisions are open (FR-H18). */
export function SubjectRequestsDialog({ client, scope, subjectId, subjectCode, editable, approved, cache, onClose, onReplyChange }: { client: CoordinatorClient; scope: ForecastScope; subjectId: number; subjectCode: string; editable: boolean; approved: boolean; cache: RequestListCache; onClose: () => void; onReplyChange?: (reply: SubjectRequestList['reply']) => void }) {
  const key = String(subjectId);
  const [data, setData] = useState<SubjectRequestList | undefined>(() => cache.get(key));
  const update = (reply: SubjectRequestList['reply']) => setData(current => {
    if (!current) return current;
    const next = { ...current, reply }; cache.set(key, next); return next;
  });
  const save = async (remark: string) => { const reply = await client.setRequestReply(scope, subjectId, remark); update(reply); onReplyChange?.(reply); };
  const undo = async () => { await client.deleteRequestReply(scope, subjectId); update(null); onReplyChange?.(null); };
  return <ReadOnlyDialog title={`Requests · ${subjectCode}`} onClose={onClose}>
    {data ? <Requests data={data} editable={editable} approved={approved} onSave={save} onUndo={undo}/>
      : <LoadRequests load={signal => client.getRequests(scope, subjectId, signal)} cacheKey={key} onLoaded={loaded => { cache.set(key, loaded); setData(loaded); }}/>}
  </ReadOnlyDialog>;
}

function LoadRequests({ load, cacheKey, onLoaded }: { load: (signal: AbortSignal) => Promise<SubjectRequestList>; cacheKey: string; onLoaded: (data: SubjectRequestList) => void }) {
  const read = useRead(async signal => { const data = await load(signal); onLoaded(data); return data; }, 'requests|' + cacheKey);
  return <Panel error={read.error} retry={read.retry} label="requests"/>;
}
