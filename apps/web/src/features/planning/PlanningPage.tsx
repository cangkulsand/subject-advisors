import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { GraduationPlan, PlanningInput, ScenarioChange } from '../../../../../packages/shared/src/planning/contracts';
import type { PlanAssessment, RequirementProgress } from '../../../../../packages/shared/src/planning/assessment';
import { assessPlan } from '../../../../../packages/shared/src/planning/assessment';
import { comparePlans, planBaseline, planScenario } from '../../../../../packages/shared/src/planning/engine';
import { removeChange, validateChanges } from '../../../../../packages/shared/src/planning/placement';
import { toSaved } from '../../../../../packages/shared/src/planning/saved';
import { semesterIndex, semesterLabel } from '../../../../../packages/shared/src/planning/semesters';
import { AcademicApiError, errorMessage } from '../profile/client';
import type { PlanningClient } from './client';
import { CheckIcon, SpinnerIcon, WarningIcon } from './icons';
import { PlanBoard } from './PlanBoard';
import { PlanOverview } from './PlanOverview';
import { describeChange, differenceText, restoreChanges, withLoads } from './plan-view';
import { SaveQueue, type SaveStatus } from './save-queue';
import '../../app/typography.css';
import './planning-page.css';
import { DialogHead } from '../../components/dialog/DialogHead';
import { IconButton } from '../../components/icon-button/IconButton';
import { ToastStack } from '../../components/feedback/ToastStack';
import { useToastNotifications } from '../../components/feedback/useToastNotifications';

const STATUS_LABEL: Record<RequirementProgress['status'], string> = {
  MET: 'Met', PROJECTED: 'Projected', OUTSTANDING: 'Outstanding', UNVERIFIED: 'Cannot verify',
};

/** What the board alone cannot say: nothing left to plan, or subjects that cannot be placed at all. */
function PlanNotices({ plan }: { plan: GraduationPlan }) {
  return <>
    {plan.status === 'DONE' && <p className="planning-status planning-status--met" role="status">No subjects left to plan</p>}
    {plan.unplanned.length > 0 && <div className="planning-warning" role="status"><h3>Some subjects cannot be planned</h3>
      <ul>{plan.unplanned.map(u => <li key={u.curriculumSubjectId}><strong>{u.subjectCode}</strong> {u.subjectName}: {u.reason}</li>)}</ul></div>}
  </>;
}

/** The what-if changes as a compact list with Remove, and Reset (the changes themselves are made on the board). */
function ChangesBar({ input, changes, loads, apply, removeLoad, confirmReset, onRefuse }: { input: PlanningInput; changes: ScenarioChange[]; loads: Record<string, number>; apply: (next: ScenarioChange[] | null) => string | null; removeLoad: (key: string) => void; confirmReset: (trigger: HTMLElement) => void; onRefuse: (reason: string) => void }) {
  const loadItems = input.limits.flatMap(limit => {
    const key = `${limit.academicYear}-${limit.semesterNo}`;
    const value = loads[key];
    if (value === undefined) return [];
    const label = semesterLabel(limit, (semesterIndex(input.start, limit) ?? 0) + 1, input.start !== null);
    return [{ key, text: `${label}: ${value === 0 ? 'skipped' : `up to ${value} subject${value === 1 ? '' : 's'}`}` }];
  });
  if (changes.length === 0 && loadItems.length === 0) return null;
  return <section className="planning-changes-bar" aria-label="Your changes">
    <ul className="planning-changes">{changes.map((change, index) => change.kind === 'POSTPONE' ? null : <li key={index}><span>{describeChange(change, input)}</span>
      <button type="button" className="planning-chip-remove" aria-label={'Remove: ' + describeChange(change, input)} onClick={() => { const refusal = apply(removeChange(changes, index)); if (refusal) onRefuse(refusal); }}>×</button></li>)}</ul>
    <ul className="planning-changes">{loadItems.map(item => <li key={item.key}><span>{item.text}</span>
      <button type="button" className="planning-chip-remove" aria-label={'Remove: ' + item.text} onClick={() => removeLoad(item.key)}>×</button></li>)}</ul>
    <button type="button" className="planning-button" onClick={event => confirmReset(event.currentTarget)}>Reset and optimise plan</button>
  </section>;
}

function Comparison({ input, scenarioInput, baseline, scenario }: { input: PlanningInput; scenarioInput: PlanningInput; baseline: GraduationPlan; scenario: GraduationPlan }) {
  const comparison = comparePlans(baseline, scenario);
  const before = assessPlan(input, baseline);
  const after = assessPlan(scenarioInput, scenario);
  const reliable = before.complete && after.complete;
  const sideLabel = (assessment: PlanAssessment, plan: GraduationPlan, completion: GraduationPlan['completion']) =>
    !assessment.complete ? 'Cannot confirm yet'
      : plan.status === 'DONE' ? 'Nothing left to schedule'
      : completion?.label ?? 'Cannot be completed';
  const afterByKey = new Map(after.requirements.map(r => [r.key, r]));
  return <section className="planning-card" aria-labelledby="planning-compare-heading">
    <h2 id="planning-compare-heading">Effect of your changes</h2>
    <dl className="planning-summary">
      <div><dt>Your plan</dt><dd>{sideLabel(before, baseline, comparison.baseline)}</dd></div>
      <div><dt>With changes</dt><dd>{sideLabel(after, scenario, comparison.scenario)}</dd></div>
      <div><dt>Difference</dt><dd className={reliable && comparison.semesterDifference && comparison.semesterDifference > 0 ? 'planning-later' : undefined}>
        {reliable ? differenceText(comparison.semesterDifference) : "Can't compare yet"}</dd></div>
    </dl>
    <details className="planning-requirements">
      <summary>Requirement changes</summary>
      <div className="planning-table-scroll" role="region" aria-label="Requirement comparison" tabIndex={0}>
        <table className="planning-table">
          <thead><tr><th scope="col">Requirement</th><th scope="col">Your plan</th><th scope="col">With changes</th></tr></thead>
          <tbody>{before.requirements.map(row => {
            const other = afterByKey.get(row.key);
            const cell = (r: RequirementProgress | undefined) => r === undefined ? '—'
              : `${STATUS_LABEL[r.status]}${r.status === 'PROJECTED' && r.completion ? ` by ${r.completion.label}` : ''}`;
            return <tr key={row.key}><th scope="row">{row.name}</th><td>{cell(row)}</td><td>{cell(other)}</td></tr>;
          })}</tbody>
        </table>
      </div>
    </details>
    {comparison.moved.length > 0 && <div className="planning-table-scroll" role="region" aria-label="Subjects that move" tabIndex={0}><table className="planning-table">
        <thead><tr><th scope="col">Subject</th><th scope="col">Your plan</th><th scope="col">With changes</th></tr></thead>
        <tbody>{comparison.moved.map(m => <tr key={m.curriculumSubjectId} data-subject={m.subjectCode}>
          <th scope="row"><span className="planning-subject-name">{m.subjectName}</span><span className="planning-subject-code">{m.subjectCode}</span></th>
          <td>{m.from ?? 'Not in plan'}</td><td>{m.to ?? 'Not in plan'}</td></tr>)}</tbody></table></div>}
  </section>;
}

function SaveState({ status, retry }: { status: SaveStatus; retry?: () => void }) {
  return <div className="planning-save" role="status">
    {status === 'saving' && <><SpinnerIcon /><span>Saving…</span></>}
    {status === 'saved' && <><CheckIcon /><span>Saved</span></>}
    {status === 'failed' && <><WarningIcon /><span>Not saved</span>{retry && <button type="button" className="planning-button" onClick={retry}>Try again</button>}</>}
  </div>;
}

function ConfirmDialog({ title, lead, confirm, onCancel, onConfirm }: { title: string; lead: string; confirm: string; onCancel: () => void; onConfirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const leadId = useId();
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  return <dialog ref={ref} className="planning-dialog" aria-labelledby={titleId} aria-describedby={leadId} onCancel={event => { event.preventDefault(); onCancel(); }}>
    <DialogHead onClose={onCancel}><h3 id={titleId}>{title}</h3></DialogHead>
    <p className="planning-dialog-lead" id={leadId}>{lead}</p>
    <div className="planning-dialog-actions">
      <button type="button" className="planning-button" onClick={onCancel}>Cancel</button>
      <button type="button" className="planning-button planning-button--primary" onClick={onConfirm}>{confirm}</button>
    </div>
  </dialog>;
}

export function PlanningPage({ api }: { api: PlanningClient }) {
  const [input, setInput] = useState<PlanningInput>(), [error, setError] = useState(''), [refresh, setRefresh] = useState(0);
  const [changes, setChanges] = useState<ScenarioChange[]>([]);
  const [loads, setLoads] = useState<Record<string, number>>({});
  const [stale, setStale] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmRefresh, setConfirmRefresh] = useState(false);
  const [guideOpen, setGuideOpen] = useState(() => {
    try { return window.localStorage.getItem('subject-advisors:planning-guide') !== 'closed'; } catch { return true; }
  });
  const queueRef = useRef<SaveQueue | null>(null);
  const refreshButtonRef = useRef<HTMLButtonElement>(null);
  const dialogTriggerRef = useRef<HTMLElement | null>(null);
  const [pendingFocus, setPendingFocus] = useState<HTMLElement | null>(null);
  // Errors are toasts as well as inline state, so the student sees them without scrolling back to the top (S3-P004-028).
  const { toasts, notify, dismissToast, onToastAnimationEnd } = useToastNotifications();
  const warn = (reason: string) => notify(reason, 'warning');
  useEffect(() => { if (status === 'failed' && !outdated) notify('Change not saved.', 'danger'); }, [status]);
  useEffect(() => {
    if (confirmReset || confirmRefresh || !pendingFocus) return;
    const target = pendingFocus.isConnected ? pendingFocus : refreshButtonRef.current;
    if (!target) { setPendingFocus(null); return; }
    if (target instanceof HTMLButtonElement && target.disabled) return;
    target.focus();
    setPendingFocus(null);
  }, [confirmReset, confirmRefresh, pendingFocus, status]);
  useEffect(() => {
    const controller = new AbortController();
    const queue = new SaveQueue(async (value, version) => {
      if (value === null || value.length === 0) await api.clearScenario(); else await api.saveScenario(value, version);
    }, setStatus, reason => {
      if (reason instanceof AcademicApiError && (reason.code === 'PLANNING_BASELINE_CHANGED' || reason.code === 'SCENARIO_INVALID')) { setOutdated(true); return true; }
      return false;
    });
    queueRef.current = queue;
    setInput(undefined); setError(''); setChanges([]); setLoads({}); setStale(false); setOutdated(false); setStatus('idle');
    Promise.all([api.load(controller.signal), api.loadScenario(controller.signal)]).then(([value, saved]) => {
      if (controller.signal.aborted) return;
      const restored = restoreChanges(value, saved);
      const validLoads: Record<string, number> = {};
      if (value.baselineVersion !== undefined) {
        try {
          const stored = JSON.parse(window.localStorage.getItem(`subject-advisors:planning-loads:${value.baselineVersion}`) ?? '{}') as Record<string, unknown>;
          for (const limit of value.limits) {
            const key = `${limit.academicYear}-${limit.semesterNo}`, item = stored[key];
            if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < limit.maxSubjects) validLoads[key] = item;
          }
        } catch { /* Invalid or unavailable browser storage leaves the default plan unchanged. */ }
      }
      setInput(value); setChanges(restored.changes); setLoads(validLoads);
      if (restored.dropped > 0) { setStale(true); queue.push(toSaved(value, restored.changes), value.baselineVersion); }
    }).catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); });
    return () => { controller.abort(); queue.dispose(); queueRef.current = null; };
  }, [api, refresh]);
  const baseline = useMemo(() => input ? planBaseline(input) : null, [input]);
  const planned = useMemo(() => input ? withLoads(input, loads) : null, [input, loads]);
  const scenario = useMemo(() => planned && (changes.length > 0 || Object.keys(loads).length > 0) ? planScenario(planned, changes) : null, [planned, changes, loads]);
  useEffect(() => {
    if (input?.baselineVersion === undefined) return;
    try {
      const key = `subject-advisors:planning-loads:${input.baselineVersion}`;
      if (Object.keys(loads).length > 0) window.localStorage.setItem(key, JSON.stringify(loads));
      else window.localStorage.removeItem(key);
    } catch { /* Browser storage is optional; the current session still works. */ }
  }, [input, loads]);
  /** Shows and saves a list already checked by the engine; null resets. Returns a refusal when the list no longer holds. */
  const apply = (next: ScenarioChange[] | null): string | null => {
    if (!input) return null;
    if (outdated) return 'This view is out of date. Refresh the plan to keep working.';
    if (next !== null && next.length) {
      const check = validateChanges(planned ?? input, next);
      if (!check.ok) return check.reason;
    }
    const list = next ?? [];
    setChanges(list); setStale(false);
    queueRef.current?.push(list.length ? toSaved(input, list) : null, input.baselineVersion);
    return null;
  };
  const setLoad = (key: string, value: number | null): boolean => {
    if (!input) return false;
    const limit = input.limits.find(item => `${item.academicYear}-${item.semesterNo}` === key);
    if (!limit) return false;
    const next = { ...loads };
    if (value === null || value === limit.maxSubjects) delete next[key];
    else next[key] = value;
    const check = validateChanges(withLoads(input, next), changes);
    if (!check.ok) { warn(check.reason); return false; }
    setLoads(next);
    return true;
  };
  const applyWithLoad = (list: ScenarioChange[], key: string, value: number | null) => {
    if (!input || outdated) return;
    const nextLoads = { ...loads };
    if (value === null) delete nextLoads[key]; else nextLoads[key] = value;
    const check = validateChanges(withLoads(input, nextLoads), list);
    if (!check.ok) { warn(check.reason); return; }
    setLoads(nextLoads); setChanges(list); setStale(false);
    queueRef.current?.push(list.length ? toSaved(input, list) : null, input.baselineVersion);
    const limit = input.limits.find(item => `${item.academicYear}-${item.semesterNo}` === key)!;
    const label = semesterLabel(limit, (semesterIndex(input.start, limit) ?? 0) + 1, input.start !== null);
    notify(value === null ? `${label} is back to a full load.` : `${label} now takes up to ${value} subject${value === 1 ? '' : 's'}.`, 'info');
  };
  const clearLoads = () => {
    if (input?.baselineVersion !== undefined) {
      try { window.localStorage.removeItem(`subject-advisors:planning-loads:${input.baselineVersion}`); } catch { /* Browser storage is optional. */ }
    }
    setLoads({});
  };
  const requestRefresh = (trigger: HTMLElement | null) => {
    dialogTriggerRef.current = trigger;
    if (changes.length > 0 || Object.keys(loads).length > 0) setConfirmRefresh(true);
    else setRefresh(n => n + 1);
  };
  const shown = scenario ?? baseline;
  const saving = status === 'saving';
  const closeDialog = (after: 'trigger' | 'refresh') => {
    setPendingFocus(after === 'trigger' ? dialogTriggerRef.current : refreshButtonRef.current);
  };
  return <section className="planning-page" aria-label="Study Plan">
    <header className="planning-head"><div><h1>When could you finish?</h1></div>
      <div className="planning-header-actions">
        <IconButton ref={refreshButtonRef} icon="refresh" label="Refresh plan" disabled={saving} onClick={() => requestRefresh(refreshButtonRef.current)}/>
        <SaveState status={status} retry={outdated ? undefined : () => queueRef.current?.retry()}/>
      </div></header>
    {error && <div role="alert" className="planning-error"><p>{error}</p><button type="button" className="planning-button" onClick={() => setRefresh(n => n + 1)}>Try again</button></div>}
    {!input && !error && <p role="status">Loading…</p>}
    {input && baseline && shown && <>
      {outdated && <div className="planning-stale" role="status"><WarningIcon /><span>Plan is out of date. Your changes weren&apos;t saved.</span>
        <button type="button" className="planning-button" disabled={saving} onClick={event => requestRefresh(event.currentTarget)}>Refresh plan</button></div>}
      {stale && <p className="planning-stale" role="status"><WarningIcon />Some saved changes no longer apply and were removed.</p>}
      <PlanNotices plan={shown}/>
      <PlanOverview input={input} scenarioInput={planned ?? input} baseline={baseline} scenario={scenario} outdated={outdated}/>
      {baseline.status !== 'DONE' && <details className="planning-guide" open={guideOpen}>
        <summary onClick={event => {
          event.preventDefault();
          const open = !guideOpen;
          setGuideOpen(open);
          try { window.localStorage.setItem('subject-advisors:planning-guide', open ? 'open' : 'closed'); } catch { /* Storage can be unavailable without blocking the guide. */ }
        }}>How this plan works</summary>
        <ol>
          <li><strong>We placed your remaining subjects</strong><span>Each subject goes in the earliest semester where its prerequisites are done, it&apos;s offered, and there&apos;s room.</span></li>
          <li><strong>Try a what-if</strong><span>Drag a subject to another semester, press Move… for other what-ifs, or use Subjects to take to lighten or skip a semester. Your records don&apos;t change.</span></li>
          <li><strong>See the effect</strong><span>The timeline shows when you&apos;d finish with your changes. Reset and optimise plan undoes them all.</span></li>
        </ol>
      </details>}
      {!outdated && (changes.length > 0 || Object.keys(loads).length > 0) && <div className="planning-toolbar">
        <ChangesBar input={input} changes={changes} loads={loads} apply={apply} removeLoad={key => { setLoad(key, null); }}
          confirmReset={trigger => { dialogTriggerRef.current = trigger; setConfirmReset(true); }} onRefuse={warn}/>
      </div>}
      {shown && shown.semesters.length > 0 && <PlanBoard input={planned ?? input} originalInput={input} loads={loads} onLoad={setLoad}
        onChangeWithLoad={applyWithLoad}
        plan={shown} baseline={baseline} changes={changes} editable={!outdated && baseline.status !== 'DONE'}
        heading={shown === scenario ? 'Plan with your changes' : 'Your plan'}
        onChange={next => { const refusal = apply(next); if (refusal) warn(refusal); }} onRefuse={warn}/>}
      {!outdated && scenario && <Comparison input={input} scenarioInput={planned ?? input} baseline={baseline} scenario={scenario}/>}
      {baseline.bottlenecks.length > 0 && <section className="planning-card" aria-labelledby="planning-bottleneck-heading">
        <h2 id="planning-bottleneck-heading">Subjects not to delay</h2>
        <ul className="planning-bottlenecks">{baseline.bottlenecks.map(b => <li key={b.curriculumSubjectId}><strong>{b.subjectName}</strong> <span className="planning-subject-code">{b.subjectCode}</span><p>{b.explanation}</p></li>)}</ul>
      </section>}
      {/* A quiet footnote; the rules sit in a closed "About this plan" (student batch 1). */}
      <div className="student-footnote planning-about"><p>Advice only. Not a registration.</p>
        <details><summary>About this plan</summary><ul>{(shown ?? baseline).assumptions.map(a => <li key={a}>{a}</li>)}</ul></details></div>
    </>}
    {confirmReset && <ConfirmDialog title="Go back to the suggested plan?" lead="Your changes and semester limits will be removed, and the planner's suggested plan is shown again."
      confirm="Reset and optimise plan" onCancel={() => { setConfirmReset(false); closeDialog('trigger'); }}
      onConfirm={() => { setConfirmReset(false); apply(null); clearLoads(); closeDialog('refresh'); }}/>}
    {confirmRefresh && <ConfirmDialog title="Refresh the plan?" lead="Loads the latest plan and removes your changes and semester limits."
      confirm="Refresh plan" onCancel={() => { setConfirmRefresh(false); closeDialog('trigger'); }}
      onConfirm={() => { setConfirmRefresh(false); clearLoads(); setRefresh(n => n + 1); closeDialog('refresh'); }}/>}
    <ToastStack toasts={toasts} onDismiss={dismissToast} onExitAnimationEnd={onToastAnimationEnd}/>
  </section>;
}
