import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DialogHead } from '../../components/dialog/DialogHead';
import { AdviceLoading } from '../../components/offerings/AdviceLoading';
import type { GroupPreview, GroupRow, Placement } from '../../../../../packages/shared/src/forecasting/smart-groups';
import type { SemesterOption } from '../../../../../packages/shared/src/forecasting/contracts';
import { labels } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { CoordinatorApiError, type CoordinatorClient } from './client';
import { errorText, type ChosenScope } from './coordinator-ui';

interface Props {
  scope: ChosenScope; semester: SemesterOption; client: CoordinatorClient;
  onCancel(): void; onSaved(count: number): void; onUncertain(): Promise<void>;
  summary(rows: GroupRow[], before: GroupRow[], max: number): ReactNode;
}

export function SmartGroupsDialog({ scope, semester, client, onCancel, onSaved, onUncertain, summary }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const submitting = useRef(false);
  const [data, setData] = useState<GroupPreview>();
  const [ids, setIds] = useState<number[]>([]);
  const [pins, setPins] = useState<Placement[]>([]);
  const [review, setReview] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const draft = { scope, subjectIds: ids, pins };

  async function load(mode: 'initial' | 'refresh' | 'preview') {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setPending(true); setError('');
    try {
      const result = await client.previewGroups(mode === 'preview' ? draft : { scope, subjectIds: [], pins: [] }, controller.signal);
      if (controller.signal.aborted) return;
      if (mode !== 'preview') {
        const keep = result.choices.filter(c => mode === 'initial' ? c.status === 'APPROVED' : ids.includes(c.subjectId));
        setIds(keep.map(c => c.subjectId));
        setPins(pins.filter(p => keep.some(c => c.subjectId === p.subjectId) && p.group <= result.maxGroups));
      }
      setData(result); setReview(mode === 'preview'); setDirty(false); setStale(false);
      content.current?.scrollTo(0, 0);
    } catch (reason) {
      if (controller.signal.aborted) return;
      const conflict = reason instanceof CoordinatorApiError && reason.code === 'DECISION_STALE';
      if (conflict) setStale(true);
      setError(conflict ? 'Offerings changed. Refresh to review the latest groups.' : errorText(reason));
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const modal = dialog.current!;
    modal.showModal();
    void load('initial');
    return () => {
      active.current?.abort();
      modal.close();
      opener?.focus();
    };
  }, []);

  async function apply() {
    if (!review || !data || dirty || pending || stale || submitting.current || !data.changes.length) return;
    submitting.current = true;
    setSaving(true); setError('');
    try {
      await client.applyGroups({ ...draft, revision: data.revision,
        changes: data.changes.map(({ subjectId, group, expectedStatus }) => ({ subjectId, group, expectedStatus })) });
      if (dialog.current) onSaved(data.changes.length);
    } catch (reason) {
      if (!dialog.current) return;
      setStale(true);
      if (reason instanceof CoordinatorApiError && reason.code === 'DECISION_STALE') {
        setError('Offerings changed. Refresh to review the latest groups.');
      } else {
        setError(reason instanceof CoordinatorApiError && reason.status === 409 ? errorText(reason) : 'Save could not be confirmed. Check the refreshed groups before trying again.');
      }
      await onUncertain();
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const approvals = data?.choices.filter(c => ids.includes(c.subjectId) && c.status === 'PENDING').length ?? 0;
  const fixes = ids.length - approvals;
  const projected = data?.rows.map(row => {
    const change = data.changes.find(c => c.subjectId === row.subjectId);
    return change ? { ...row, status: 'APPROVED' as const, effectiveGroup: change.group } : row;
  }) ?? [];
  const remaining = projected.filter(r => r.status === 'PENDING').length;
  function select(next: number[]) {
    setIds(next);
    setPins(pins.filter(p => next.includes(p.subjectId)));
    setDirty(true);
  }
  const busy = pending || saving;
  return <dialog ref={dialog} aria-labelledby="sg-title" className="admin-reason-dialog sg-dialog"
    onCancel={event => { event.preventDefault(); if (!submitting.current) onCancel(); }}>
    <div className="sg-frame">
      <header>
        <DialogHead onClose={onCancel} disabled={saving}><h2 id="sg-title">Smart groups</h2></DialogHead>
        <div>{scope.programmeLabel} · {scope.centreLabel} · Semester {semester.semesterNumber} · {semester.academicYear}</div>
      </header>
      <div ref={content} className="sg-body" aria-busy={busy}>
        {pending && <div role="status"><AdviceLoading message={data ? 'Calculating groups…' : 'Checking eligible subjects…'}/></div>}
        {!pending && data && !review && <>
          {data.choices.length ? <>
            <div className="sg-tools">
              <h3>Choose subjects</h3>
              <button type="button" disabled={stale || !data.choices.some(c => c.status === 'PENDING' && c.decision === 'OFFER')}
                onClick={() => select([...new Set([...ids, ...data.choices.filter(c => c.decision === 'OFFER' && c.status === 'PENDING').map(c => c.subjectId)])])}>
                Select recommended
              </button>
            </div>
            <p>Includes all forecast pages. Select exceptions and checks individually.</p>
            {data.choices.map(c => <label key={c.subjectId} className="sg-choice">
              <input type="checkbox" checked={ids.includes(c.subjectId)} disabled={stale}
                onChange={e => select(e.target.checked ? [...ids, c.subjectId] : ids.filter(id => id !== c.subjectId))}/>
              <span><strong>{c.subjectName}</strong><small>{c.subjectCode} · {c.eligible} eligible</small></span>
              <span>{c.status === 'APPROVED' ? 'Needs a group' : labels[c.decision]}</span>
            </label>)}
          </> : <p>No subjects to assign. Existing groups and registrations are locked.</p>}
          {!!data.locked.length && <details><summary>{data.locked.length} locked subjects</summary>
            {data.locked.map(l => <p key={l.subjectCode}>{l.subjectCode} · {l.reason}</p>)}
          </details>}
        </>}
        {!pending && data && review && <>
          {dirty ? <p role="status">Recalculate to update the group totals and overlap estimates.</p> : <>
            {summary(projected, data.rows, data.maxGroups)}
            <p>{data.hasOverlapData ? 'Overlap estimates use eligibility. Actual registrations may differ.' : 'Balanced by subject mix only.'}
              {data.maxGroups === 1 && ' Only one group is available.'}</p>
          </>}
          <h3>Review changes</h3>
          {data.changes.map(c => {
            const choice = data.choices.find(item => item.subjectId === c.subjectId)!;
            const pin = pins.find(p => p.subjectId === c.subjectId);
            const others = pins.filter(p => p.subjectId !== c.subjectId);
            return <div key={c.subjectId} className="sg-change">
              <div><strong>{choice.subjectName}</strong><small>{choice.subjectCode} · {c.expectedStatus === 'PENDING' ? 'Pending · ' + labels[choice.decision] : 'Not set'}</small></div>
              <div className="sg-tools">
                {pin && <button type="button" disabled={saving || stale} aria-label={'Unpin ' + choice.subjectCode}
                  onClick={() => { setPins(others); setDirty(true); }}>Unpin</button>}
                <select aria-label={'Group for ' + choice.subjectCode} disabled={saving || stale} value={pin?.group ?? c.group}
                  onChange={e => { setPins([...others, { subjectId: c.subjectId, group: Number(e.target.value) }]); setDirty(true); }}>
                  {Array.from({ length: data.maxGroups }, (_, i) => <option key={i} value={i + 1}>Group {i + 1}</option>)}
                </select>
              </div>
              {!dirty && <details><summary>Why?</summary>{c.explanation}</details>}
              {!dirty && pin && c.extraOverlap > 0 && <span className="coordinator-warning">This pin adds {c.extraOverlap} to the overlap estimate compared with the lowest-overlap group.</span>}
            </div>;
          })}
        </>}
      </div>
      <footer>
        {ids.length > 128 && <p role="alert">Select up to 128 subjects at a time.</p>}
        {error && <p className="admin-form-error" role="alert">{error}</p>}
        {data && !!data.choices.length && <div role="status">
          {approvals} new {approvals === 1 ? 'approval' : 'approvals'}{fixes > 0 && ` · ${fixes} missing ${fixes === 1 ? 'group' : 'groups'}`}
          {review && !dirty && ` · ${projected.length - remaining} of ${projected.length} reviewed · ${remaining} pending`}
        </div>}
        <div className="sg-tools">
          <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>
          {review && !stale && <button type="button" disabled={busy} onClick={() => setReview(false)}>Back</button>}
          {stale || (!data && error) ? <button type="button" className="admin-primary" disabled={busy}
            onClick={() => void load(data ? 'refresh' : 'initial')}>Refresh preview</button>
          : data && !!data.choices.length && (review && !dirty
            ? <button type="button" className="admin-primary" disabled={busy || !data.changes.length}
                onClick={() => void apply()}>{saving ? 'Saving…' : approvals ? 'Approve & apply' : 'Apply groups'}</button>
            : <button type="button" className="admin-primary" disabled={busy || !ids.length || ids.length > 128}
                onClick={() => void load('preview')}>{review ? 'Recalculate' : 'Preview groups'}</button>)}
        </div>
      </footer>
    </div>
  </dialog>;
}
