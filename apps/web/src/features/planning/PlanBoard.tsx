import { removeChange } from '../../../../../packages/shared/src/planning/placement';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { GraduationPlan, PlannedSemester, PlannedSubject, PlanningInput, ScenarioChange, SemesterRef } from '../../../../../packages/shared/src/planning/contracts';
import { checkChange, checkPlacement, placementTargets, type PlacementTarget } from '../../../../../packages/shared/src/planning/placement';
import { semesterAt, semesterLabel, semesterTypeOf } from '../../../../../packages/shared/src/planning/semesters';
import { GripIcon, LockIcon, NormalIcon, PinIcon, ShortIcon } from './icons';
import { bumpLoad, CHANGE_LABEL, replacementOptions, subjectNote, withLoads } from './plan-view';
import { useSortableLists } from './useSortableList';
import { DialogHead } from '../../components/dialog/DialogHead';

const keyOf = (ref: SemesterRef) => ref.academicYear + '-' + ref.semesterNo;
const POSTPONE_KEY = 'postpone';
const ClockIcon = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>;

interface Panel { semester: PlannedSemester; trailing: boolean; unconfigured: boolean }

/** Semesters of the plan grouped by academic year, plus one empty configured semester after the last when editable. */
function panelsByYear(input: PlanningInput, plan: GraduationPlan, editable: boolean): { year: string; panels: Panel[] }[] {
  const configured = (s: PlannedSemester) => input.limits.some(l => l.academicYear === s.academicYear && l.semesterNo === s.semesterNo);
  const panels: Panel[] = plan.semesters.map(semester => ({ semester, trailing: false, unconfigured: editable && !configured(semester) }));
  if (editable && input.start) {
    const ref = semesterAt(input.start, plan.semesters.length);
    const row = input.limits.find(l => l.academicYear === ref.academicYear && l.semesterNo === ref.semesterNo);
    if (row) panels.push({ trailing: true, unconfigured: false, semester: { ...ref, index: plan.semesters.length + 1, semesterType: semesterTypeOf(ref.semesterNo),
      label: semesterLabel(ref, plan.semesters.length + 1, true), maxSubjects: row.maxSubjects, maxCredits: row.maxCredits, subjects: [], credits: 0 } });
  }
  const years: { year: string; panels: Panel[] }[] = [];
  for (const panel of panels) {
    const last = years.at(-1);
    if (last && last.year === panel.semester.academicYear) last.panels.push(panel);
    else years.push({ year: panel.semester.academicYear, panels: [panel] });
  }
  return years;
}

function SubjectCard({ subject, editable, autoPostponed, onMove }: { subject: PlannedSubject; editable: boolean; autoPostponed: boolean; onMove: (s: PlannedSubject) => void }) {
  const locked = subject.failedAttempt;
  const note = subjectNote(subject);
  const classes = ['planning-subject-card', locked ? 'planning-locked planning-failed' : '', subject.pinned ? 'planning-pinned' : ''].filter(Boolean).join(' ');
  return <li className={classes} data-subject={subject.subjectCode} data-id={subject.curriculumSubjectId}>
    {editable && !locked && <span className="planning-grip" aria-hidden="true"><GripIcon /></span>}
    <div className="planning-card-body">
      <span className="planning-subject-name">{subject.subjectName}</span>
      <span className="planning-card-meta"><span className="planning-subject-code">{subject.subjectCode}</span><span className="planning-card-credits">{subject.creditHours} credits</span></span>
      {(note || locked || autoPostponed) && <span className="planning-card-badges">
        {subject.pinned && !locked && <span className="planning-badge planning-badge--pin"><PinIcon />{note}</span>}
        {locked && <span className="planning-badge planning-badge--lock"><LockIcon />Can&apos;t move</span>}
        {note && !subject.pinned && <span className="planning-badge">{note}</span>}
        {autoPostponed && note !== 'Postponed' && <span className="planning-badge">Postponed</span>}
      </span>}
    </div>
    {editable && !locked && <button type="button" className="planning-move" aria-label={'Move ' + subject.subjectCode} onClick={() => onMove(subject)}>Move…</button>}
  </li>;
}

function SemesterLoad({ semester, configuredMax, value, onLoad }: { semester: PlannedSemester; configuredMax: number; value: number; onLoad: (value: number | null) => boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const text = draft === 0 ? 'Skip this semester' : draft === configuredMax ? `Up to ${configuredMax} (full load)` : `Up to ${draft}`;
  const commit = (next: number) => {
    if (next === value) return;
    if (!onLoad(next === configuredMax ? null : next)) setDraft(value);
  };
  return <label className="planning-load-control">
    <span>Subjects to take</span>
    <input type="range" min={0} max={configuredMax} step={1} value={draft}
      aria-label={`Subjects to take in ${semester.label}`} aria-valuetext={text}
      onInput={event => setDraft(Number(event.currentTarget.value))} onChange={event => setDraft(Number(event.currentTarget.value))}
      onPointerUp={event => commit(Number(event.currentTarget.value))} onKeyUp={event => commit(Number(event.currentTarget.value))}
      onBlur={event => commit(Number(event.currentTarget.value))}/>
    <span className="planning-load-value">{text}</span>
  </label>;
}

function SemesterPanel({ panel, editable, blocked, baselineAt, scenario, configuredMax, load, onLoad, onMove, estimate = false }: {
  panel: Panel; editable: boolean; blocked: boolean; baselineAt: Map<number, number>; scenario: boolean; configuredMax: number | null; load: number | undefined;
  onLoad: (key: string, value: number | null) => boolean; onMove: (s: PlannedSubject) => void; estimate?: boolean;
}) {
  const { semester } = panel;
  const short = semester.semesterType === 'SHORT';
  const full = semester.subjects.filter(s => !s.failedAttempt).length >= semester.maxSubjects || semester.credits >= semester.maxCredits;
  return <li className={'planning-semester planning-semester--n' + semester.semesterNo + (panel.trailing ? ' planning-semester--trailing' : '') + (blocked ? ' planning-semester--blocked' : '') + (estimate ? ' planning-semester--estimate' : '')}
    data-semester={keyOf(semester)} data-semester-no={semester.semesterNo}>
    <div className="planning-semester-head">
      <h4>{semester.label}</h4>
      <span className="planning-semester-type">{short ? <ShortIcon /> : <NormalIcon />}{short ? 'Short semester' : 'Normal semester'}</span>
      {estimate && <span className="planning-estimate-note" role="note">Estimate</span>}
      <span className="planning-semester-load">{semester.subjects.length}/{semester.maxSubjects} subjects · {semester.credits}/{semester.maxCredits} credits
        {load !== undefined && <span className="planning-limited">{load === 0 ? 'Skipped' : 'Limited'}</span>}
        {full && <> <span className="planning-full">Full</span></>}</span>
      {editable && configuredMax !== null && configuredMax >= 1 && <SemesterLoad semester={semester} configuredMax={configuredMax}
        value={load ?? configuredMax} onLoad={value => onLoad(keyOf(semester), value)}/>}
    </div>
    <ul className="planning-cards" data-key={keyOf(semester)} aria-label={semester.label + ' subjects'}>
      {semester.subjects.map(s => <SubjectCard key={s.curriculumSubjectId + (s.failedAttempt ? '-failed' : '')} subject={s} editable={editable}
        autoPostponed={scenario && s.change === null && !s.pinned && !s.failedAttempt && (baselineAt.get(s.curriculumSubjectId) ?? Infinity) < semester.index}
        onMove={onMove} />)}
    </ul>
    {semester.subjects.length === 0 && <p className="planning-empty">{panel.unconfigured ? 'Not open yet'
      : panel.trailing ? 'Drop a subject here'
      : 'Nothing to take yet'}</p>}
    {semester.subjects.length > 0 && panel.unconfigured && <p className="planning-empty">Not open yet</p>}
  </li>;
}

function PlanLegend() {
  return <details className="planning-legend">
    <summary>What the labels mean</summary>
    <dl>
      <div><dt><span className="planning-badge planning-badge--pin"><PinIcon />Moved</span></dt><dd>You placed it in this semester.</dd></div>
      <div><dt><span className="planning-badge">Failed · retake</span> <span className="planning-badge planning-badge--lock"><LockIcon />Can&apos;t move</span></dt><dd>A failed attempt. It still uses this semester&apos;s credits.</dd></div>
      <div><dt><span className="planning-badge">Retake</span></dt><dd>Taken again after a fail or withdrawal.</dd></div>
      <div><dt><span className="planning-badge">Postponed</span></dt><dd>Later than in the initial plan, because of your changes.</dd></div>
      <div><dt><span className="planning-badge">Elective · 2 of 4</span></dt><dd>From an elective group: you need 2 of its 4 subjects.</dd></div>
      <div><dt><span className="planning-full">Full</span></dt><dd>No room for more subjects or credits.</dd></div>
      <div><dt><span className="planning-semester-type"><ShortIcon />Short semester</span> <span className="planning-semester-type"><NormalIcon />Normal semester</span></dt><dd>Short semesters are the shorter term between normal ones.</dd></div>
      <div><dt><span className="planning-estimate-note">Estimate</span></dt><dd>Offerings for this semester aren&apos;t confirmed yet.</dd></div>
    </dl>
  </details>;
}

export interface OtherChange { key: string; label: string; description: string; change: ScenarioChange }
/** The what-ifs besides moving: postpone or withdraw, fail and, for an elective, replace it with another option. */
function otherChanges(input: PlanningInput, baseline: GraduationPlan, subject: PlannedSubject, current: PlannedSemester | null): OtherChange[] {
  const id = subject.curriculumSubjectId;
  // Postpone and withdraw have the same effect on the plan, so they are one choice; WITHDRAW stays readable for older saved plans.
  const description: Record<'POSTPONE' | 'FAIL', string> = {
    POSTPONE: `${current ? `Don't take it in ${current.label}, or drop it partway. ` : ''}It leaves this semester and moves to a later one.`,
    FAIL: "You take it and fail. It still counts toward this semester's load, and a retake is added later.",
  };
  const simple = (['POSTPONE', 'FAIL'] as const).map(kind => ({ key: kind, label: CHANGE_LABEL[kind], description: description[kind], change: { kind, curriculumSubjectId: id } }));
  const replace = replacementOptions(input, baseline, subject).map(option => ({ key: 'REPLACE-' + option.curriculumSubjectId, label: `Replace with ${option.subjectName} (${option.subjectCode})`,
    description: "Take this elective instead. It's from the same elective group.",
    change: { kind: 'REPLACE' as const, curriculumSubjectId: id, replacementId: option.curriculumSubjectId } }));
  return [...simple, ...replace];
}

/**
 * Move… (S3-P004-034): one click on a semester moves the subject there, and one click on a what-if applies it. Only
 * semesters of a type the subject runs in are listed (a Normal subject never sees Short semesters), in the board's
 * semester colours; semesters of that type it cannot go to are folded away with their reasons.
 */
type ShownTarget = PlacementTarget & { loadNote?: string };
function MoveDialog({ subject, current, targets, others, onClose, onConfirm, onOther }: { subject: PlannedSubject; current: PlannedSemester | null; targets: ShownTarget[]; others: OtherChange[]; onClose: () => void; onConfirm: (target: SemesterRef) => void; onOther: (change: ScenarioChange) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal(); }, []);
  const listed = targets.filter(t => t.fits && (current === null || keyOf(t.semester) !== keyOf(current)));
  const open = listed.filter(t => t.ok);
  const closed = listed.filter(t => !t.ok);
  return <dialog ref={ref} className="planning-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}>
    <DialogHead onClose={onClose}><h3 id={titleId}>Move {subject.subjectName}</h3></DialogHead>
    {current && <p className="planning-dialog-lead">Now in <strong>{current.label}</strong></p>}
    <div className="planning-dialog-group" role="group" aria-labelledby={titleId + '-to'}>
      <h4 id={titleId + '-to'}>Move to</h4>
      {open.length > 0
        ? <div className="planning-target-grid">{open.map(target => <button key={keyOf(target.semester)} type="button"
          className={'planning-target planning-target--n' + target.semester.semesterNo} data-semester-no={target.semester.semesterNo}
          onClick={() => onConfirm(target.semester)}><span>{target.label}</span>{target.loadNote && <span className="planning-target-note">{target.loadNote}</span>}</button>)}</div>
        : <p className="planning-dialog-note">No other semester fits.</p>}
      {closed.length > 0 && <details className="planning-unavailable-list">
        <summary>{closed.length} unavailable</summary>
        <ul>{closed.map(target => <li key={keyOf(target.semester)} className="planning-unavailable"><strong>{target.label}</strong><span>{target.reason}</span></li>)}</ul>
      </details>}
    </div>
    {others.length > 0 && <div className="planning-dialog-group" role="group" aria-labelledby={titleId + '-if'}>
      <h4 id={titleId + '-if'}>What if…</h4>
      <div className="planning-whatif-list">{others.map(o => <button key={o.key} type="button" className="planning-whatif" onClick={() => onOther(o.change)}><span>{o.label}</span><span className="planning-whatif-description">{o.description}</span></button>)}</div>
    </div>}
  </dialog>;
}

/**
 * The plan as coloured semester panels with subject cards (S3-P004-010). When editable, cards can be dragged to another
 * semester or moved with "Move…"; every move goes through `checkPlacement`, and only accepted lists reach `onChange`.
 */
export function PlanBoard({ input, originalInput, loads, onLoad, onChangeWithLoad, plan, baseline, changes, editable, heading, onChange, onRefuse }: {
  input: PlanningInput; originalInput: PlanningInput; loads: Record<string, number>; onLoad: (key: string, value: number | null) => boolean;
  onChangeWithLoad: (next: ScenarioChange[], key: string, value: number | null) => void;
  plan: GraduationPlan; baseline: GraduationPlan; changes: ScenarioChange[]; editable: boolean; heading: string;
  onChange: (next: ScenarioChange[]) => void;
  /** A refused move; the page shows it as a toast so it is seen wherever the student dropped the card (S3-P004-028). */
  onRefuse: (reason: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  // Postponed subjects are listed inside the postpone area, with undo (S3-P004-047).
  const postponed = changes.map((change, index) => ({ change, index })).filter(({ change }) => change.kind === 'POSTPONE');
  const [moving, setMoving] = useState<PlannedSubject | null>(null);
  const [blocked, setBlocked] = useState<Set<string>>(new Set());
  // After the Move dialog closes, focus goes back to that subject's Move button (in its new semester when it moved).
  const [returnFocus, setReturnFocus] = useState<{ code: string } | null>(null);
  useEffect(() => {
    if (!returnFocus || moving) return;
    container.current?.querySelector<HTMLElement>('[data-subject="' + returnFocus.code + '"]:not(.planning-failed) .planning-move')?.focus();
    setReturnFocus(null);
  }, [returnFocus, moving, plan]);
  const canEdit = editable && input.start !== null;
  const years = useMemo(() => panelsByYear(input, plan, canEdit), [input, plan, canEdit]);
  const configuredMax = useMemo(() => new Map(originalInput.limits.map(limit => [keyOf(limit), limit.maxSubjects])), [originalInput]);
  const baselineAt = useMemo(() => {
    const result = new Map<number, number>();
    for (const semester of baseline.semesters) for (const subject of semester.subjects) if (!subject.failedAttempt) result.set(subject.curriculumSubjectId, semester.index);
    return result;
  }, [baseline]);
  const refByKey = useMemo(() => new Map(years.flatMap(y => y.panels).map(p => [keyOf(p.semester), { academicYear: p.semester.academicYear, semesterNo: p.semester.semesterNo }])), [years]);
  const movingCurrent = moving ? plan.semesters.find(s => s.subjects.some(x => x.curriculumSubjectId === moving.curriculumSubjectId && !x.failedAttempt)) ?? null : null;
  const bumpedPlacement = (subjectId: number, target: SemesterRef) => {
    const key = keyOf(target), bumped = bumpLoad(originalInput, loads, key);
    if (bumped === loads) return null;
    const check = checkPlacement(withLoads(originalInput, bumped), changes, subjectId, target);
    return check.ok ? { check, key, value: bumped[key] ?? null } : null;
  };
  const movingTargets: ShownTarget[] = moving ? placementTargets(input, plan, changes, moving.curriculumSubjectId).map(target => {
    if (target.ok) return target;
    const bumped = bumpedPlacement(moving.curriculumSubjectId, target.semester);
    if (!bumped) return target;
    return { ...target, ok: true, reason: null, loadNote: bumped.value === null ? 'Back to a full load' : `Raises this semester to up to ${bumped.value}` };
  }) : [];

  const move = (subjectId: number, target: SemesterRef) => {
    const check = checkPlacement(input, changes, subjectId, target);
    if (!check.ok) {
      const bumped = bumpedPlacement(subjectId, target);
      if (bumped) { onChangeWithLoad(bumped.check.changes, bumped.key, bumped.value); return; }
      onRefuse(check.reason); return;
    }
    onChange(check.changes);
  };
  const tryChange = (change: ScenarioChange) => {
    const check = checkChange(input, changes, change);
    if (!check.ok) { onRefuse(check.reason); return; }
    onChange(check.changes);
  };
  useSortableLists(container, canEdit, {
    onStart: id => setBlocked(new Set(placementTargets(input, plan, changes, id).filter(t => !t.ok && !bumpedPlacement(id, t.semester)).map(t => keyOf(t.semester)))),
    onEnd: () => setBlocked(new Set()),
    onMove: (id, key) => {
      if (key === POSTPONE_KEY) { tryChange({ kind: 'POSTPONE', curriculumSubjectId: id }); return; }
      const target = refByKey.get(key); if (target) move(id, target);
    },
  }, [years]);

  return <section className="planning-card planning-board" aria-labelledby="planning-timeline-heading">
    <div className="planning-board-head"><h2 id="planning-timeline-heading">{heading}</h2></div>
    <PlanLegend/>
    <div ref={container} className="planning-years">
      {canEdit && <div className="planning-postpone">
        <div className="planning-cards planning-postpone-zone" data-key={POSTPONE_KEY} aria-label="Postpone one semester"><ClockIcon />Drop here to postpone one semester</div>
        {postponed.length > 0 && <ul className="planning-postponed" aria-label="Postponed subjects">{postponed.map(({ change, index }) => {
          const name = input.subjects.find(s => s.curriculumSubjectId === change.curriculumSubjectId)?.subjectName ?? 'Subject';
          return <li key={index}><span>{name}</span><button type="button" className="planning-chip-remove" aria-label={'Undo postpone: ' + name} onClick={() => onChange(removeChange(changes, index))}>×</button></li>;
        })}</ul>}
      </div>}
      {years.map(year => <section key={year.year || 'plan'} className="planning-year" aria-label={year.year || 'Planned semesters'}>
        {year.year && <h3 className="planning-year-head">{year.year}</h3>}
        <ol className="planning-year-grid">{year.panels.map(panel => <SemesterPanel key={keyOf(panel.semester) + panel.semester.index} panel={panel} editable={canEdit}
          blocked={blocked.has(keyOf(panel.semester))} baselineAt={baselineAt} scenario={plan !== baseline} configuredMax={configuredMax.get(keyOf(panel.semester)) ?? null}
          load={loads[keyOf(panel.semester)]} onLoad={onLoad} onMove={setMoving} estimate={panel.semester.index === 1 && input.start !== null && input.offeringsReady === false} />)}</ol>
      </section>)}
    </div>
    {moving && <MoveDialog subject={moving} current={movingCurrent}
      targets={movingTargets} others={otherChanges(originalInput, baseline, moving, movingCurrent)}
      onClose={() => { setReturnFocus({ code: moving.subjectCode }); setMoving(null); }}
      onConfirm={target => { setReturnFocus({ code: moving.subjectCode }); setMoving(null); move(moving.curriculumSubjectId, target); }}
      onOther={change => { setReturnFocus({ code: moving.subjectCode }); setMoving(null); tryChange(change); }} />}
  </section>;
}
