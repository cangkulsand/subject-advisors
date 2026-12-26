import { SearchField, TableToolbar } from '../../components/table-toolbar/TableToolbar';
import { useEffect, useRef, useState } from 'react';
import type { OfferingPageData, OfferingSubject, OfferingsClient, OfferingWindow, OfferingWindowStatus } from '../../../../../packages/shared/src/offerings/offerings';
import { applyStudentGroupPick, clashingGroups, offeringGroupLabel, type OfferingGroup, type StudentGroupPickSubject } from '../../../../../packages/shared/src/offerings/groups';
import { evaluateOfferingEligibility, OFFERING_ELIGIBILITY_LABELS, type OfferingEligibility } from '../../../../../packages/shared/src/offerings/eligibility';
import { selectionPhase } from '../../../../../packages/shared/src/forecasting/selection-window';
import { OfferingApiError } from './client';
import { offeringHistoryState } from './academic-history';
import { offeringCategoryLabel, shownInOfferingSemester } from './display-filter';
import { offeringCategoryGroup, offeringCategoryPillLabel, sortOfferingSubjectsByCategory, summarizeOfferingCategories } from './category-history-summary';
import { PrerequisiteDisplay } from './PrerequisiteDisplay';
import { OfferingsAdvicePanel } from './OfferingsAdvicePanel';
import { ToastStack } from '../../components/feedback/ToastStack';
import { useToastNotifications } from '../../components/feedback/useToastNotifications';
import { registerUnsavedChanges } from '../../app/navigation';
import { SUBJECT_REQUESTS_STUDENT_VISIBLE } from '../subject-requests/visibility';
import '../../app/typography.css';
import './offerings.css';

function sameSet(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every(id => right.includes(id));
}
function errorMessage(error: unknown): string {
  return error instanceof OfferingApiError ? error.message : "Couldn't connect. Try again.";
}
function historyLabel(subject: OfferingSubject, data: OfferingPageData): string {
  const state = offeringHistoryState(subject, data.academicHistory);
  return state === 'taken' ? 'Taken' : state === 'exempted' ? 'Exempted' : state === 'ambiguous' ? 'History ambiguous' : state === 'unknown' ? 'History unknown' : 'Remaining';
}
/** Legacy demo/test fixtures without a group field behave as No class checkboxes; explicit null is Not set. */
function subjectGroupOf(subject: OfferingSubject): OfferingGroup {
  return subject.group === undefined ? 'NONE' : subject.group;
}
function SelectionTotals({ count, credits, limits }: {
  count: number; credits: number; limits: OfferingPageData['limits'];
}) {
  return <div className="offerings-totals">
    {[{ label: 'Subjects', value: count, max: limits?.maxSubjects },
      { label: 'Credits', value: credits, max: limits?.maxCredits }].map(({ label, value, max }) =>
      <div key={label}>
        <div>{label} <strong>{value}{max != null && <>/{max}</>}</strong></div>
        {max != null && max > 0 && <meter aria-label={label} min={0} max={max} value={value}
          aria-valuetext={value + ' of ' + max + ' ' + label.toLowerCase()} />}
      </div>)}
  </div>;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
/** The server answer ages while a snapshot is cached; move OPEN/CLOSED locally from the window dates. */
function liveStatus(window: OfferingWindow | undefined, now: Date): OfferingWindowStatus {
  if (!window) return 'OPEN';
  const ages = window.status === 'NOT_OPEN' || window.status === 'OPEN' || window.status === 'CLOSED';
  if (!ages || window.selectionOpensAt === null) return window.status;
  const phase = selectionPhase(window, now);
  return phase === 'OPEN' ? 'OPEN' : phase === 'CLOSED' ? 'CLOSED' : 'NOT_OPEN';
}
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  return now;
}
const ELIGIBILITY_MARKS: Record<OfferingEligibility['status'], string> = { ELIGIBLE: '✓', CHECK: '!', NOT_ELIGIBLE: '✕' };
const NOT_ELIGIBLE_SAVE_MESSAGE = 'Remove subjects you are not eligible for before saving.';
export function EligibilityStatus({ eligibility }: { eligibility: OfferingEligibility | undefined }) {
  if (!eligibility) return null;
  return <div className={`offerings-eligibility offerings-eligibility-${eligibility.status.toLowerCase().replace('_', '-')}`}>
    <span className="offerings-eligibility-label"><span aria-hidden="true">{ELIGIBILITY_MARKS[eligibility.status]}</span> {OFFERING_ELIGIBILITY_LABELS[eligibility.status]}</span>
    {eligibility.reasons.length > 0 && <ul>{eligibility.reasons.map(reason => <li key={reason.kind + reason.message}>{reason.message}</li>)}</ul>}
  </div>;
}
// Eligibility never triggers a refresh: only these codes drop the cached snapshot.
const REFRESH_CODES = ['PICKS_CLOSED', 'PICKS_NOT_OPEN', 'OFFERING_NOT_APPROVED', 'SEMESTER_NOT_TARGET'];

/** Student picks for the next semester. FOUNDATION mounts at /student/offerings with P004 AuthGate. */
export function OfferingsPage({ client, demonstration = false }: { client: OfferingsClient; demonstration?: boolean }) {
  const [data, setData] = useState<OfferingPageData | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [hasSavedList, setHasSavedList] = useState(false);
  const [modeState, setMode] = useState<'select' | 'review' | 'saved'>('select');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saveError, setSaveError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [limitMessage, setLimitMessage] = useState('');
  const [clashNotice, setClashNotice] = useState<string | null>(null);
  const now = useNow();
  const reloadedOpening = useRef<string | null>(null);
  const { toasts, notify, dismissToast, onToastAnimationEnd } = useToastNotifications();
  const heading = useRef<HTMLHeadingElement>(null);
  const errorPanel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true); setLoadError(null); setSaveError(''); setClashNotice(null);
    client.load(undefined, controller.signal).then(result => {
      if (!active) return;
      setData(result);
      const persistedIds = result.selection?.curriculumSubjectIds ?? [];
      setDraft(persistedIds);
      setHasSavedList(persistedIds.length > 0);
      const persistedClashes = clashingGroups(
        result.subjects
          .filter(item => persistedIds.includes(item.curriculumSubjectId))
          .map(item => ({ group: subjectGroupOf(item) })),
      );
      setMode(persistedIds.length > 0 && persistedClashes.size === 0 ? 'saved' : 'select');
      setConfirmed(false); setLoading(false);
    }, error => {
      if (active) { setLoadError(error); setLoading(false); }
    });
    return () => { active = false; controller.abort(); };
  }, [client, attempt]);

  const status = liveStatus(data?.window, now);
  const closed = status === 'CLOSED';
  const mode = closed ? 'saved' : modeState;
  const limits = data?.limits;
  const saved = data?.selection?.curriculumSubjectIds ?? [];
  const displayedIds = mode === 'saved' ? saved : draft;
  const dirty = !closed && !sameSet(draft, saved);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    const release = registerUnsavedChanges(() => dirty);
    window.addEventListener('beforeunload', warn);
    return () => { release(); window.removeEventListener('beforeunload', warn); };
  }, [dirty]);
  const previousMode = useRef<typeof mode | null>(null);
  useEffect(() => {
    // Initial loads and advice actions keep their own focus.
    if (previousMode.current && previousMode.current !== mode && !document.activeElement?.closest('.offerings-advice')) {
      heading.current?.focus();
    }
    previousMode.current = loading ? null : mode;
  }, [mode, loading]);
  // The opening time passed while a NOT_OPEN snapshot was cached: fetch the approved subjects once.
  useEffect(() => {
    const opensAt = data?.window?.selectionOpensAt ?? null;
    if (data?.window?.status === 'NOT_OPEN' && status === 'OPEN' && opensAt && reloadedOpening.current !== opensAt) {
      reloadedOpening.current = opensAt; client.refresh?.(); setAttempt(value => value + 1);
    }
  }, [client, data, status]);
  useEffect(() => { if (saveError || loadError) errorPanel.current?.focus(); }, [saveError, loadError]);

  const subjectsById = new Map<string, StudentGroupPickSubject>(
    (data?.subjects ?? []).map(item => [item.curriculumSubjectId, { creditHours: item.creditHours, effectiveGroup: subjectGroupOf(item) }]),
  );

  function updateDraft(nextDraft: string[]) {
    setLimitMessage('');
    setDraft(nextDraft);
    setSaveError('');
    setConfirmed(false);
    const remainingClashes = clashingGroups(nextDraft.map(id => ({ group: subjectsById.get(id)?.effectiveGroup ?? 'NONE' })));
    if (clashNotice && remainingClashes.size === 0) setClashNotice(null);
  }
  function cancel() {
    setDraft([...saved]);
    const savedClashes = clashingGroups(saved.map(id => ({ group: subjectsById.get(id)?.effectiveGroup ?? 'NONE' })));
    setMode(hasSavedList && savedClashes.size === 0 ? 'saved' : 'select');
    setConfirmed(false); setSaveError(''); setLimitMessage(''); setClashNotice(null);
  }
  function chooseSubject(id: string) {
    const outcome = applyStudentGroupPick({ draftIds: draft, targetId: id, action: 'pick', subjectsById, limits });
    if (!outcome.ok) { setLimitMessage(outcome.error); return; }
    updateDraft(outcome.nextDraft);
  }
  function clearGroup(groupNo: number) {
    updateDraft(draft.filter(id => subjectsById.get(id)?.effectiveGroup !== groupNo));
  }
  function keepSubject(id: string) {
    const outcome = applyStudentGroupPick({ draftIds: draft, targetId: id, action: 'keep', subjectsById, limits });
    if (!outcome.ok) { setLimitMessage(outcome.error); return; }
    updateDraft(outcome.nextDraft);
  }
  function removeSubject(id: string) {
    updateDraft(draft.filter(value => value !== id));
  }
  /** AI advice "Use these picks" (S4-P004-002, S4-P004-017): replace the draft and return to choosing; never saves. */
  function selectAdvised(ids: string[]) {
    setDraft(ids); setMode('select'); setConfirmed(false); setLimitMessage(''); setSaveError(''); setClashNotice(null);
  }
  async function save() {
    if (!confirmed || saving) return;
    setSaving(true); setSaveError('');
    try {
      const selection = await client.save({ semesterId: data?.currentSemesterId ?? '', curriculumSubjectIds: draft });
      setData(previous => previous ? { ...previous, selection } : previous);
      setDraft(selection.curriculumSubjectIds); setHasSavedList(true); setMode('saved'); setConfirmed(false); setClashNotice(null);
      notify('Your picks were saved.', 'success');
    } catch (error) {
      if (error instanceof OfferingApiError && (error.code === 'PICK_GROUP_CLASH' || error.code === 'OFFERING_NO_GROUP')) {
        // Coordinator moved or unset a subject while this tab was open: reload offerings while keeping the student's draft.
        const previousSubjects = new Map((data?.subjects ?? []).map(item => [item.curriculumSubjectId, item]));
        const currentDraft = [...draft];
        client.refresh?.();
        try {
          const fresh = await client.load();
          const freshMap = new Map(fresh.subjects.map(item => [item.curriculumSubjectId, item]));
          const savedSet = new Set(fresh.selection?.curriculumSubjectIds ?? []);
          const moved: string[] = [];
          const unset: string[] = [];
          const nextDraft: string[] = [];
          for (const subjectId of currentDraft) {
            const nextSubject = freshMap.get(subjectId);
            if (!nextSubject) continue;
            const prevSubject = previousSubjects.get(subjectId);
            const prevGroup = prevSubject ? subjectGroupOf(prevSubject) : undefined;
            const nextGroup = subjectGroupOf(nextSubject);
            if (prevGroup !== undefined && prevGroup !== nextGroup) {
              if (nextGroup === null) unset.push(nextSubject.code);
              else moved.push(`${nextSubject.code} moved to ${offeringGroupLabel(nextGroup, 'student')}`);
            }
            if (nextGroup === null && !savedSet.has(subjectId)) continue;
            nextDraft.push(subjectId);
          }
          const nextClashes = clashingGroups(nextDraft.map(subjectId => {
            const item = freshMap.get(subjectId);
            return { group: item ? subjectGroupOf(item) : 'NONE' };
          }));
          const parts: string[] = [];
          if (moved.length > 0) parts.push(`${moved.join(', ')}.`);
          if (unset.length > 0) parts.push(`${unset.join(', ')} no longer ${unset.length === 1 ? 'has' : 'have'} a group.`);
          if (nextClashes.size > 0) parts.push('Keep one subject per group before reviewing.');
          const notice = parts.join(' ') || error.message;
          setData(fresh);
          setDraft(nextDraft);
          setHasSavedList((fresh.selection?.curriculumSubjectIds.length ?? 0) > 0);
          setMode('select');
          setConfirmed(false);
          setLimitMessage('');
          setSaveError('');
          setClashNotice(notice);
          notify(notice, 'warning');
        } catch {
          setAttempt(value => value + 1);
          notify(error.message, 'danger');
        }
      } else if (error instanceof OfferingApiError && REFRESH_CODES.includes(error.code)) {
        // The server answer wins: drop the cached snapshot and show what is offered now.
        client.refresh?.(); setAttempt(value => value + 1); notify(error.message, 'danger');
      } else { setSaveError(errorMessage(error)); notify('Save was not confirmed. Your draft is still available.', 'danger'); }
    }
    finally { setSaving(false); }
  }

  const catalogue = data?.prerequisiteCatalogue ?? data?.subjects ?? [];
  const semester = data?.semesters.find(item => item.semesterId === data?.currentSemesterId);
  const categorySummary = data && semester ? summarizeOfferingCategories(data.subjects, data.academicHistory, semester.semesterNo) : null;
  const eligibility = new Map<string, OfferingEligibility>();
  if (data) {
    const history = data.academicHistory ?? { status: 'unavailable' as const };
    for (const subject of data.subjects) {
      eligibility.set(subject.curriculumSubjectId, evaluateOfferingEligibility({ subject, catalogue, history, pickedCurriculumSubjectIds: displayedIds }));
    }
  }
  const hasIneligiblePick = displayedIds.some(id => eligibility.get(id)?.status === 'NOT_ELIGIBLE');
  const selected = data?.subjects.filter(subject => displayedIds.includes(subject.curriculumSubjectId)) ?? [];
  const totalCredits = selected.reduce((total, subject) => total + subject.creditHours, 0);
  const clashingGroupNos = clashingGroups(selected.map(subject => ({ group: subjectGroupOf(subject) })));
  const hasClash = clashingGroupNos.size > 0;
  // A saved clash opens directly in conflict resolution, with no Saved screen to return to.
  const cancelButton = hasSavedList && (dirty || !hasClash) && (
    <button className="offerings-cancel" type="button" disabled={saving} onClick={cancel}>Cancel</button>
  );
  const highestNumberedGroup = (data?.subjects ?? []).reduce((max, subject) => (
    typeof subject.group === 'number' && subject.group > max ? subject.group : max
  ), 0);
  const groupCount = highestNumberedGroup > 0 || (limits?.maxSubjects ?? 0) > 0
    ? Math.max(limits?.maxSubjects ?? 0, highestNumberedGroup)
    : 0;
  const numberedGroups = Array.from({ length: groupCount }, (_, index) => index + 1);
  const clashGroupsText = [...clashingGroupNos].sort((a, b) => a - b).map(n => `Group ${n}`).join(', ');
  const activeClashBanner = clashNotice ?? (hasClash ? `Two or more of your picks are in ${clashGroupsText}. Keep one subject per group before reviewing.` : null);
  const blocked = loadError instanceof OfferingApiError && [401, 403].includes(loadError.status);
  const selectionWindow = data?.window;
  const stateCard: { title: string; text: string; profileLink?: boolean } | null =
    status === 'NO_NEXT_SEMESTER' ? { title: 'No next semester', text: 'No next semester yet.' } :
    status === 'NO_LEARNING_CENTRE' ? { title: 'Choose your learning centre', text: 'Choose it in your profile.', profileLink: true } :
    status === 'NOT_SCHEDULED' ? { title: 'Offerings are not open', text: 'Not open yet.' } :
    status === 'NOT_OPEN' ? { title: 'Offerings are not open', text: selectionWindow?.selectionOpensAt ? `Opens ${formatWhen(selectionWindow.selectionOpensAt)}.` : 'Not open yet.' } : null;
  const closesLabel = selectionWindow?.selectionClosesAt ? formatWhen(selectionWindow.selectionClosesAt) : null;
  const searched = (data?.subjects ?? []).filter(subject => `${subject.code} ${subject.name}`.toLowerCase().includes(query.trim().toLowerCase()));
  const displayEligible = searched.filter(subject => shownInOfferingSemester(subject, semester?.semesterNo ?? 1));
  const remaining = sortOfferingSubjectsByCategory(displayEligible.filter(subject => {
    const state = offeringHistoryState(subject, data?.academicHistory);
    return state !== 'taken' && state !== 'exempted';
  }));
  const hiddenSelected = selected.filter(subject => !remaining.some(visibleSubject => visibleSubject.curriculumSubjectId === subject.curriculumSubjectId));

  const searchHidden = hiddenSelected.filter(subject => !searched.includes(subject)).length;
  const hiddenReason = searchHidden === hiddenSelected.length ? 'search'
    : searchHidden ? 'search or display rules' : 'semester or history rules';
  const hiddenNotice = hiddenSelected.length > 0 && <div className="offerings-hidden-selection" role="status">
    {hiddenSelected.length} {hiddenSelected.length === 1 ? 'pick' : 'picks'} hidden by {hiddenReason}. {hiddenSelected.length === 1 ? 'It still counts.' : 'They still count.'}
  </div>;

  return <div className="offerings" aria-busy={loading || saving}>
    <h1 className="offerings-page-title">Semester offerings</h1>
    <ToastStack toasts={toasts} onDismiss={dismissToast} onExitAnimationEnd={onToastAnimationEnd} />

    {loading && <div className="offerings-card offerings-loading" role="status">Loading…</div>}
    {!loading && loadError !== null && <div className="offerings-card offerings-error" role="alert" ref={errorPanel} tabIndex={-1}>
      <h2>{blocked ? 'Account access required' : 'Offerings are unavailable'}</h2><p>{errorMessage(loadError)}</p>
      {loadError instanceof OfferingApiError && loadError.status === 401 && <a href="/sign-in">Sign in</a>}
      {loadError instanceof OfferingApiError && loadError.code === 'PROFILE_SETUP_REQUIRED' && <a href="/student/setup">Complete academic profile</a>}
      <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button>
    </div>}
    {!loading && !loadError && data && (data.withdrawnSubjects?.length ?? 0) > 0 && <div className="offerings-withdrawn" role="status">
      <strong>Withdrawn by coordinator</strong>
      <ul>{data.withdrawnSubjects!.map(item => <li key={item.subjectId}>{item.code}</li>)}</ul>
    </div>}
    {!loading && !loadError && data && stateCard && <section className="offerings-card offerings-state" aria-label={stateCard.title}>
      <h2>{stateCard.title}</h2><p>{stateCard.text}</p>
      {stateCard.profileLink && <a href="/student/profile">Open profile</a>}
    </section>}
    {!loading && !loadError && data && !stateCard && <>
      {!semester ? <section className="offerings-card"><h2>No semesters configured</h2><p>Semester setup is needed first.</p></section> : <>
        {!closed && <ol className="offerings-steps" aria-label="Save offerings steps">
          {['Select subjects', 'Review & confirm', 'Saved'].map((label, index) => {
            const current = mode === 'select' ? 0 : mode === 'review' ? 1 : 2;
            return <li key={label} aria-current={current === index ? 'step' : undefined} className={current >= index ? 'is-active' : ''}>
              <span aria-hidden="true">{current > index ? '✓' : index + 1}</span>{label}</li>;
          })}
        </ol>}

        {status === 'OPEN' && client.advise && <OfferingsAdvicePanel client={{ advise: client.advise.bind(client) }} draft={draft} unsaved={dirty} onSelect={selectAdvised} />}
        <div className={mode === 'select' ? 'offerings-grid' : 'offerings-combined'}>
          <section className="offerings-card offerings-catalogue" aria-labelledby="offerings-stage">
            <header className="offerings-stage-head">
              <div>
                <h2 id="offerings-stage" ref={heading} tabIndex={-1}>{mode === 'select' ? 'Available subjects' : mode === 'review' ? 'Review your selections' : 'Selected subjects'}</h2>
                {mode !== 'select' && <p>Semester {semester.semesterNo} · {semester.academicYear}</p>}
              </div>
              {mode === 'select' && SUBJECT_REQUESTS_STUDENT_VISIBLE &&
                <a className="offerings-request" href="/student/subject-requests">Request a subject</a>}
              {mode === 'saved' && !closed && <>
                <span className="offerings-save-state" role="status">✓ Saved</span>
                {demonstration && <span>Demo · this browser only</span>}
              </>}
              {mode !== 'select' && <SelectionTotals count={selected.length} credits={totalCredits} limits={limits} />}
              <div className="offerings-section-heading">
                <div className="offerings-category-summary" aria-label="Recorded subjects by category">
                  <p className="offerings-eyebrow">Recorded subjects</p>
                  <div className="offerings-category-summary-groups">
                    {categorySummary?.groups.map(group => <span className={`offerings-category-count offerings-category-${group.group.toLowerCase()}`} key={group.group}>
                      <strong>{group.label}</strong>
                      <span>{group.recognizedCount === null ? 'History unavailable' : `${group.recognizedCount} / ${group.subjectCount}${group.unresolvedCount ? ` · ${group.unresolvedCount} unclear` : ''}`}</span>
                    </span>)}
                    {!categorySummary?.groups.length && <span className="offerings-category-summary-empty">No configured categories for this semester.</span>}
                  </div>
                  {categorySummary && categorySummary.unclassifiedCount > 0 && <small className="offerings-category-summary-note">{categorySummary.unclassifiedCount} subject(s) have no recognized category label.</small>}
                  {categorySummary && categorySummary.groups.some(group => group.unresolvedCount > 0) && <small className="offerings-category-summary-note">Some history is ambiguous and is not included in the recorded counts.</small>}
                </div>
              </div>
              {!closed && closesLabel && <p className="offerings-deadline-hint">Closes {closesLabel}</p>}
              {mode === 'saved' && !closed && <button type="button" className="offerings-edit" onClick={() => setMode('select')}>Edit offerings</button>}
            </header>
            {closed && <div className="offerings-success" role="status"><strong>Selection closed on {closesLabel ?? 'the closing time'}. Your picks are read-only.</strong></div>}
            {closed && hasClash && <p className="offerings-clash-banner" role="alert">Timetable clash in {clashGroupsText}. Contact your coordinator.</p>}
            {mode === 'select' ? <>
              <div className="offerings-filters">
                <div className="offerings-search"><TableToolbar label="Subject search"><SearchField label="Find a subject" value={query} onChange={setQuery} placeholder="Search by subject code or name"/></TableToolbar>
                  {query && <div className="offerings-search-count"><span>{remaining.length} {remaining.length === 1 ? 'subject' : 'subjects'}</span><button type="button" onClick={() => setQuery('')}>Clear search</button></div>}</div>
              </div>
              {activeClashBanner && <div className="offerings-clash-banner" role="alert">
                <strong>{hasClash ? 'Timetable clash' : 'Offerings updated'}</strong>
                <p>{activeClashBanner}</p>
              </div>}
              {limitMessage && <p className="offerings-limit-message" role="alert">{limitMessage}</p>}

              {data.academicHistory?.status !== 'available' && <p className="offerings-data-note" role="status">
                Academic history unavailable. Completed and exempted subjects may appear. <a href="/student/records">Add or reload records to check eligibility.</a>
              </p>}
              {hasIneligiblePick && <p className="offerings-limit-message" role="alert">{NOT_ELIGIBLE_SAVE_MESSAGE}</p>}
              {!data.subjects.length && <div className="offerings-empty"><h3>No subjects offered yet.</h3></div>}
              {data.subjects.length > 0 && !remaining.length && <div className="offerings-empty"><h3>No matches</h3></div>}
              {data.subjects.length > 0 && remaining.length > 0 && <>
                {groupCount > 0 && <p id="offerings-group-rule" className="offerings-group-helper">Choose up to one per group.</p>}
                <div className="offerings-groups">
                  {numberedGroups.map(groupNo => {
                    const groupSubjects = remaining.filter(subject => subjectGroupOf(subject) === groupNo);
                    const pickedInGroup = selected.filter(subject => subjectGroupOf(subject) === groupNo);
                    const isGroupClashing = pickedInGroup.length >= 2;
                    if (query.trim() && groupSubjects.length === 0) return null;
                    return <fieldset aria-describedby="offerings-group-rule" key={groupNo} data-offering-group={groupNo} className={'offerings-group' + (isGroupClashing ? ' is-clash' : '')}>
                      <legend className="offerings-group-legend">
                        <span className="offerings-group-title">
                          <strong>Group {groupNo}</strong>
                          {isGroupClashing
                            ? <span className="offerings-group-clash-note">These now clash. Keep one.</span>
                            : <span className="offerings-group-hint">{pickedInGroup.length ? '✓ Selected' : '0 selected'}</span>}
                        </span>
                        {pickedInGroup.length === 1 && !saving && <button type="button" className="offerings-clear-button" aria-label={`Clear Group ${groupNo}`} onClick={() => clearGroup(groupNo)}>Clear</button>}
                      </legend>
                      {groupSubjects.length === 0 ? <p className="offerings-group-empty">No subjects in this group.</p> : <div className="offerings-group-rows">
                        {groupSubjects.map(subject => {
                          const checked = draft.includes(subject.curriculumSubjectId);
                          const state = offeringHistoryState(subject, data.academicHistory);
                          const subjectEligibility = eligibility.get(subject.curriculumSubjectId);
                          const blockedPick = subjectEligibility?.status === 'NOT_ELIGIBLE' && !checked;
                          const inputId = `offering-subject-${subject.curriculumSubjectId}`;
                          return <div key={subject.curriculumSubjectId} data-subject={subject.code} className={'offerings-subject-row' + (checked ? ' is-selected' : '') + (isGroupClashing && checked ? ' is-clash' : '') + (state === 'ambiguous' ? ' is-ambiguous' : '')}>
                            {!isGroupClashing && <div className="offerings-subject-input">
                              <input id={inputId} type="radio" name={`offerings-group-${groupNo}`} checked={checked} disabled={saving || blockedPick} onChange={() => chooseSubject(subject.curriculumSubjectId)} aria-label={`${subject.code} ${subject.name}`} />
                            </div>}
                            <div className="offerings-subject-copy">
                              <label htmlFor={!isGroupClashing ? inputId : undefined} className="offerings-subject-title">
                                <strong>{subject.name}</strong>
                                <span className="offerings-subject-code">{subject.code}</span>
                              </label>
                              <div className="offerings-subject-badges">
                                <span className={`offerings-category-pill offerings-category-pill-${offeringCategoryGroup(subject).toLowerCase()}`}>{offeringCategoryPillLabel(subject)}</span>
                                {!subject.subjectCategory?.trim() && <small className="offerings-subject-note">Not recorded</small>}
                                <span className="offerings-subject-credits">{subject.creditHours} {subject.creditHours === 1 ? 'credit' : 'credits'}</span>
                                {state === 'ambiguous' && <small className="offerings-subject-note is-warning">History ambiguous</small>}
                              </div>
                              <EligibilityStatus eligibility={subjectEligibility} />
                              <PrerequisiteDisplay subject={subject} catalogue={catalogue} />
                            </div>
                            {isGroupClashing && checked && <div className="offerings-subject-action">
                              <button type="button" className="offerings-keep-button" disabled={saving} aria-label={`Keep ${subject.code} in Group ${groupNo}`} onClick={() => keepSubject(subject.curriculumSubjectId)}>Keep this one</button>
                            </div>}
                          </div>;
                        })}
                      </div>}
                    </fieldset>;
                  })}
                  {(() => {
                    const noClassSubjects = remaining.filter(subject => subjectGroupOf(subject) === 'NONE');
                    if (noClassSubjects.length === 0) return null;
                    return <fieldset data-offering-group="NONE" className="offerings-group offerings-group-noclass">
                      <legend className="offerings-group-legend">
                        <span className="offerings-group-title">
                          <strong>No class</strong>
                          <span className="offerings-group-hint">{selected.filter(item => subjectGroupOf(item) === 'NONE').length} selected</span>
                          {groupCount > 0 && <span className="offerings-group-hint">No timetable clash. Limits still apply.</span>}
                        </span>
                      </legend>
                      <div className="offerings-group-rows">
                        {noClassSubjects.map(subject => {
                          const checked = draft.includes(subject.curriculumSubjectId);
                          const state = offeringHistoryState(subject, data.academicHistory);
                          const subjectEligibility = eligibility.get(subject.curriculumSubjectId);
                          const blockedPick = subjectEligibility?.status === 'NOT_ELIGIBLE' && !checked;
                          const inputId = `offering-subject-${subject.curriculumSubjectId}`;
                          return <div key={subject.curriculumSubjectId} data-subject={subject.code} className={'offerings-subject-row' + (checked ? ' is-selected' : '') + (state === 'ambiguous' ? ' is-ambiguous' : '')}>
                            <div className="offerings-subject-input">
                              <input id={inputId} type="checkbox" checked={checked} disabled={saving || blockedPick} onChange={() => chooseSubject(subject.curriculumSubjectId)} aria-label={`${subject.code} ${subject.name}`} />
                            </div>
                            <div className="offerings-subject-copy">
                              <label htmlFor={inputId} className="offerings-subject-title">
                                <strong>{subject.name}</strong>
                                <span className="offerings-subject-code">{subject.code}</span>
                              </label>
                              <div className="offerings-subject-badges">
                                <span className={`offerings-category-pill offerings-category-pill-${offeringCategoryGroup(subject).toLowerCase()}`}>{offeringCategoryPillLabel(subject)}</span>
                                {!subject.subjectCategory?.trim() && <small className="offerings-subject-note">Not recorded</small>}
                                <span className="offerings-subject-credits">{subject.creditHours} {subject.creditHours === 1 ? 'credit' : 'credits'}</span>
                                {state === 'ambiguous' && <small className="offerings-subject-note is-warning">History ambiguous</small>}
                              </div>
                              <EligibilityStatus eligibility={subjectEligibility} />
                              <PrerequisiteDisplay subject={subject} catalogue={catalogue} />
                            </div>
                          </div>;
                        })}
                      </div>
                    </fieldset>;
                  })()}
                  {(() => {
                    const notSetSubjects = remaining.filter(subject => subjectGroupOf(subject) === null);
                    if (notSetSubjects.length === 0) return null;
                    return <section data-offering-group="NOT_SET" className="offerings-group offerings-group-notset" aria-label="Subjects without a group">
                      <div className="offerings-group-legend">
                        <span className="offerings-group-title">
                          <strong>Not ready yet</strong>
                        </span>
                      </div>
                      <div className="offerings-group-rows">
                        {notSetSubjects.map(subject => {
                          const checked = draft.includes(subject.curriculumSubjectId);
                          const state = offeringHistoryState(subject, data.academicHistory);
                          const subjectEligibility = eligibility.get(subject.curriculumSubjectId);
                          return <div key={subject.curriculumSubjectId} data-subject={subject.code} className={'offerings-subject-row is-not-set' + (checked ? ' is-selected' : '') + (state === 'ambiguous' ? ' is-ambiguous' : '')}>
                            <div className="offerings-subject-copy">
                              <div className="offerings-subject-title">
                                <strong>{subject.name}</strong>
                                <span className="offerings-subject-code">{subject.code}</span>
                              </div>
                              <div className="offerings-subject-badges">
                                <span className={`offerings-category-pill offerings-category-pill-${offeringCategoryGroup(subject).toLowerCase()}`}>{offeringCategoryPillLabel(subject)}</span>
                                {!subject.subjectCategory?.trim() && <small className="offerings-subject-note">Not recorded</small>}
                                <span className="offerings-subject-credits">{subject.creditHours} {subject.creditHours === 1 ? 'credit' : 'credits'}</span>
                                {state === 'ambiguous' && <small className="offerings-subject-note is-warning">History ambiguous</small>}
                              </div>
                              <EligibilityStatus eligibility={subjectEligibility} />
                              <PrerequisiteDisplay subject={subject} catalogue={catalogue} />
                            </div>
                            <div className="offerings-subject-action">
                              {checked
                                ? <div className="offerings-not-set-picked">
                                  <span className="offerings-not-ready">Picked earlier · Not ready for new picks</span>
                                  <button type="button" className="offerings-clear-button" disabled={saving} aria-label={`Remove ${subject.code}`} onClick={() => removeSubject(subject.curriculumSubjectId)}>Remove</button>
                                </div>
                                : <span className="offerings-not-ready">Not ready yet.</span>}
                            </div>
                          </div>;
                        })}
                      </div>
                    </section>;
                  })()}
                </div>
              </>}
            </> : <>
              {mode === 'review' && hiddenNotice}
              {selected.length > 0 && <div className="offerings-columns" aria-hidden="true"><span>Subject</span><span>Group</span><span>Credits</span><span>Status</span></div>}
              <ul className="offerings-review-list">{selected.map(subject => {
                const history = historyLabel(subject, data);
                return <li key={subject.curriculumSubjectId} data-offering-group={subject.group ?? 'NOT_SET'}>
                  <div className="offerings-course">
                    <span>{subject.name}</span>
                    <div className="offerings-course-meta">
                      <strong>{subject.code}</strong> · {offeringCategoryLabel(subject)} · {history === 'Taken'
                        ? <span className="offerings-taken">Already taken</span> : history}
                    </div>
                    <PrerequisiteDisplay subject={subject} catalogue={catalogue} />
                  </div>
                  <span className="offerings-slot">{subject.group !== undefined && offeringGroupLabel(subject.group, 'student')}</span>
                  <span className="offerings-hours">{subject.creditHours}<span> {subject.creditHours === 1 ? 'credit' : 'credits'}</span></span>
                  <EligibilityStatus eligibility={eligibility.get(subject.curriculumSubjectId)} />
                </li>;
              })}</ul>
              {!selected.length && <p className="offerings-empty">{closed ? 'No picks were saved for this semester' : 'No picks yet.'}</p>}
              {mode === 'review' && hasIneligiblePick && <p className="offerings-limit-message" role="alert">{NOT_ELIGIBLE_SAVE_MESSAGE}</p>}
              {mode === 'review' && hasClash && <p className="offerings-limit-message" role="alert">Keep one subject per group before reviewing.</p>}
              {mode === 'review' && <label className="offerings-confirm"><input type="checkbox" checked={confirmed} disabled={saving}
                onChange={event => setConfirmed(event.target.checked)} />
                <span>I confirm my picks for Semester {semester.semesterNo}, {semester.academicYear}.<br />Saving does not register you for classes.</span></label>}
              {saveError && !closed && <div role="alert" tabIndex={-1} ref={errorPanel} className="offerings-error"><strong>Save was not confirmed</strong><p>{saveError}</p>
                <p>Your draft is still here. Retry, or return to edit it.</p></div>}
              {mode === 'review' ? <footer className="offerings-review-actions">
                <button type="button" disabled={saving} onClick={() => { setMode('select'); setConfirmed(false); }}>Back to selection</button>
                {cancelButton}
                <button className="offerings-primary" type="button" disabled={!confirmed || saving || hasIneligiblePick || hasClash} onClick={() => { void save(); }}>{saving ? 'Saving…' : saveError ? 'Retry save' : 'Confirm and save'}</button>
              </footer> : <p className="offerings-reminder">Saving does not register you for classes.</p>}
            </>}
          </section>
          {mode === 'select' && <aside className="offerings-summary" aria-label="My selections">
            <section className="offerings-card">
              <div className="offerings-summary-top">
                <h2>My selections</h2>
                <p>Semester {semester.semesterNo} · {semester.academicYear}</p>
                {dirty && <span className="offerings-unsaved">Unsaved changes</span>}
                <SelectionTotals count={selected.length} credits={totalCredits} limits={limits} />
              </div>
              {hiddenNotice}
              {!selected.length ? <div className="offerings-empty"><strong>No picks yet</strong></div> :
                <ul className="offerings-selected-list">{selected.map(subject => {
                  const clash = typeof subject.group === 'number' && clashingGroupNos.has(subject.group);
                  return <li key={subject.curriculumSubjectId} data-offering-group={subject.group ?? 'NOT_SET'} className={clash ? 'is-clash' : undefined}>
                    <div><strong>{subject.code}</strong>
                      <div>{clash && 'Clash · '}{subject.group !== undefined && <><span className="offerings-slot">{offeringGroupLabel(subject.group, 'student')}</span> · </>}{subject.creditHours} {subject.creditHours === 1 ? 'credit' : 'credits'}</div>
                    </div>
                    <button type="button" aria-label={'Remove ' + subject.code} onClick={() => removeSubject(subject.curriculumSubjectId)}>×</button>
                  </li>;
                })}</ul>}
              <div className="offerings-summary-actions">
                {hasClash && <p className="offerings-clash-hint" role="status">Keep one subject per group before reviewing.</p>}
                <button className="offerings-primary" type="button" disabled={hasClash || (!data.subjects.length && !saved.length)}
                  onClick={() => { setMode('review'); setConfirmed(false); }}>Review offerings <span aria-hidden="true">→</span></button>
                {cancelButton}
                {draft.length > 0 && <button className="offerings-text-button" type="button" disabled={saving} onClick={() => { updateDraft([]); }}>Clear selection</button>}
              </div>
            </section>
          </aside>}
        </div>
        {!closed && mode === 'select' && (data.subjects.length > 0 || hasSavedList) && <div className="offerings-mobile-bar" role="region" aria-label="Selection summary">
          <div className="offerings-mobile-bar-meta">
            {hasClash
              ? <strong className="offerings-mobile-bar-clash">Resolve clash</strong>
              : <strong>{selected.length}{limits ? ` / ${limits.maxSubjects}` : ''} {selected.length === 1 ? 'subject' : 'subjects'} · {totalCredits} {totalCredits === 1 ? 'credit' : 'credits'}</strong>}
          </div>
          {cancelButton}
          <button
            className="offerings-primary offerings-mobile-bar-review"
            type="button"
            disabled={hasClash || (!data.subjects.length && !saved.length)}
            onClick={() => { setMode('review'); setConfirmed(false); }}
          >Review</button>
        </div>}
      </>}
    </>}
  </div>;
}
