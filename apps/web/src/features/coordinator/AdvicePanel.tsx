import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ReadOnlyDialog } from './coordinator-ui';
import { modelCredit } from '../../components/offerings/advice-model';
import { NEAR_GRADUATION_SEMESTERS } from '../../../../../packages/shared/src/forecasting/engine/policy';
import { AdviceLoading } from '../../components/offerings/AdviceLoading';
import type { AdviceGroup, AdviceSubject, OfferingAdvice } from '../../../../../packages/shared/src/forecasting/advice';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { CoordinatorClient } from './client';

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) =>
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
const CapIcon = () => <Svg><path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 2.7 3 6 3s6-1.5 6-3v-5"/><path d="M22 9v5"/></Svg>;
const ClassIcon = () => <Svg><circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><path d="M16 5.5a3 3 0 0 1 0 5"/><path d="M18 14c2 .6 3 2.3 3 5"/></Svg>;
const WaitIcon = () => <Svg><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></Svg>;
/** Raised hand: "advise me" (hotfix 2026-12-05; replaces the AI sparkle). */
const HandIcon = ({ size = 18 }: { size?: number }) => <svg data-icon="hand" aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>;
const SparkIcon = ({ size = 18 }: { size?: number }) => <Svg size={size}><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m6.5 6.5 2 2M15.5 15.5l2 2M17.5 6.5l-2 2M8.5 15.5l-2 2"/></Svg>;
const SpinIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M21 12a9 9 0 1 1-6.2-8.56"/></Svg>;
const ChevronIcon = () => <Svg><path d="m6 9 6 6 6-6"/></Svg>;
const AlertIcon = () => <Svg size={14}><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/></Svg>;

const GROUPS: Array<{ group: AdviceGroup; title: string; hint: string; icon: ReactNode }> = [
  { group: 'NEAR_GRADUATION', title: 'Run first', hint: 'Students near graduation need these', icon: <CapIcon/> },
  { group: 'FILLS_CLASS', title: 'Fills a class', hint: 'Enough students for a class', icon: <ClassIcon/> },
  { group: 'COULD_WAIT', title: 'Could wait', hint: 'Below minimum or missing a class rule', icon: <WaitIcon/> },
];

function AdviceRules({ onClose }: { onClose: () => void }) {
  return <ReadOnlyDialog title="How the advice works" onClose={onClose}>
    <div className="coordinator-advice-rules">
      <p>The forecast uses eligible students in this programme and learning centre to estimate next semester’s demand. Registrations are counted separately.</p>
      <ol>
        <li><strong>Run first</strong>
          <p>At least one eligible student is near graduation. Their remaining credits fit within {NEAR_GRADUATION_SEMESTERS} semesters at the target credit limit. Subjects below minimum come first, followed by those with more students near graduation. Eligible student count breaks ties.</p></li>
        <li><strong>Fills a class</strong>
          <p>Of the remaining subjects, those that meet the minimum enrolment come next. The highest fill percentage comes first.</p></li>
        <li><strong>Could wait</strong>
          <p>Demand falls below the minimum or there is no usable class size rule. Subjects with more eligible students come first.</p></li>
      </ol>
      <p>Subject code breaks any remaining ties. AI can write the summary and reasons. You decide which subjects to offer and assign their timetable groups.</p>
      <details><summary>Who counts as eligible?</summary>
        <p>Active students must still need the subject and meet its prerequisites. A pass or exemption counts as complete. A failed attempt can count towards demand if there is no pass. Unresolved results and missing evidence stay separate.</p>
        <p>Excluded subjects, subjects outside the semester type and subjects with neither eligible nor uncertain demand are left out. Unknown remaining credits never count towards near graduation.</p>
      </details>
      <details><summary>How are class sizes calculated?</summary>
        <p>For each class type, the system looks for an active rule for the subject and centre, then the centre, then the global default. The first match must be a single valid rule.</p>
        <p>Divide eligible students by the normal class size and round up to at least one class. Fill is eligible demand divided by the total places in those classes, rounded to the nearest percent. The enrolment minimum determines priority. The break-even target does not affect the ranking.</p>
      </details>
    </div>
  </ReadOnlyDialog>;
}

/** Open or collapsed, remembered in this browser (a convenience only; storage may be unavailable). */
const OPEN_KEY = 'sa.coordinator.adviceOpen';
function storedOpen(): boolean { try { return window.localStorage.getItem(OPEN_KEY) !== 'false'; } catch { return true; } }
function storeOpen(open: boolean) { try { window.localStorage.setItem(OPEN_KEY, String(open)); } catch { /* not stored */ } }

const AiLabel = () => <span className="coordinator-advice-ai" title="Written by AI"><SparkIcon size={12}/>AI</span>;

/** Eligible students against the class size, with a tick at the minimum. Grows in when advice arrives. */
function FillBar({ s }: { s: AdviceSubject }) {
  if (s.normalMaximum === null || s.minimum === null) return <p className="coordinator-advice-meta">No class size rule is set</p>;
  const capacity = Math.max(1, s.classes ?? 1) * s.normalMaximum;
  const fill = Math.min(100, (100 * s.eligible) / capacity), tick = Math.min(100, (100 * s.minimum) / capacity);
  return <div className="coordinator-advice-bar">
    <div className={'coordinator-advice-track' + (s.belowMinimum ? ' is-short' : '')} role="img" aria-label={`${s.eligible} eligible; minimum ${s.minimum}; class size ${capacity}`}>
      <span className="coordinator-advice-fill" style={{ width: fill + '%' }}/>
      <span className="coordinator-advice-tick" style={{ left: tick + '%' }}/>
    </div>
    <span className="coordinator-advice-count">{s.belowMinimum ? `${s.eligible}/${s.minimum}` : s.eligible}</span>
  </div>;
}

function meta(s: AdviceSubject): string {
  if (s.group === 'NEAR_GRADUATION') return `${s.nearGraduation} near graduation`;
  if (s.group === 'FILLS_CLASS') return `${s.classes} ${s.classes === 1 ? 'class' : 'classes'}, ${s.fillPercent}% full`;
  return s.shortBy !== null ? `${s.shortBy} short of the minimum` : '';
}
/** The stored decision, shown only where it differs from the advice. */
function differs(s: AdviceSubject): string | null {
  if (s.status === 'REMOVED' && s.group !== 'COULD_WAIT') return 'Not offered';
  if (s.status === 'APPROVED' && s.group === 'COULD_WAIT') return 'Approved';
  return null;
}

/**
 * Coordinator AI advice (S4-P004-001). The groups and numbers come from the rules on the server; the AI only words them.
 * Nothing here changes a decision. One request at a time; a scope change discards the answer.
 */
/** `decide` renders the subject's decision buttons inside each advice item (S4-P004-011); null when it can't be decided here. */
export function AdvicePanel({ client, scope, editable, onPick, decide }: { client: CoordinatorClient; scope: ForecastScope; editable: boolean; onPick: (subjectCode: string) => void; decide?: (subjectId: number) => ReactNode }) {
  const [advice, setAdvice] = useState<OfferingAdvice | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const [open, setOpenState] = useState(storedOpen);
  const [showRules, setShowRules] = useState(false);
  const setOpen = (next: boolean) => { setOpenState(next); storeOpen(next); };
  const key = `${scope.programmeId}:${scope.learningCentreId}:${scope.targetSemesterId}`;
  useEffect(() => {
    setAdvice(null); setError(null); setLoading(false);
    return () => { controller.current?.abort(); controller.current = null; };
  }, [key]);
  const run = async () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setLoading(true); setError(null); setOpen(true);
    try { const data = await client.getOfferingAdvice(scope, current.signal); if (!current.signal.aborted) setAdvice(data); }
    catch (reason) { if (!current.signal.aborted) setError(reason instanceof Error ? reason.message : 'Advice could not be loaded. Try again.'); }
    finally { if (controller.current === current) { controller.current = null; setLoading(false); } }
  };
  const aiUsed = advice && (advice.summaryAi || advice.ranking.subjects.some(s => advice.notes[s.subjectCode]?.ai));
  return <section className="admin-card coordinator-advice" aria-labelledby="coordinator-advice-heading">
    <div className="coordinator-advice-head" aria-busy={loading}>
      <div className="coordinator-advice-title">
        <h2 id="coordinator-advice-heading"><span className="coordinator-advice-mark"><HandIcon/></span>System advice</h2>
        <button type="button" className="coordinator-advice-info" aria-label="How the advice works" title="How the advice works"
          aria-haspopup="dialog" onClick={() => setShowRules(true)}>
          <Svg><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></Svg>
        </button>
      </div>
      <button type="button" className="admin-button coordinator-advice-run" disabled={loading || !editable} onClick={() => void run()}>
        <span className={loading ? 'coordinator-advice-spin' : undefined}>{loading ? <SpinIcon/> : <HandIcon size={16}/>}</span>{loading ? 'Getting advice…' : error ? 'Retry' : 'Advise me'}</button>
      <button type="button" className="coordinator-advice-toggle" aria-expanded={open} aria-controls="coordinator-advice-body"
        aria-label={open ? 'Hide advice' : 'Show advice'} title={open ? 'Hide advice' : 'Show advice'} onClick={() => setOpen(!open)}><ChevronIcon/></button>
    </div>
    {showRules && <AdviceRules onClose={() => setShowRules(false)}/>}
    <div id="coordinator-advice-body" className="coordinator-advice-body" data-open={open} inert={!open}><div className="coordinator-advice-inner">
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    <div role="status" aria-atomic="true">
      {loading && <AdviceLoading message="Checking demand and class sizes…" />}
    </div>
    {advice && (loading || error) && <strong className="coordinator-previous">Previous advice</strong>}
    {advice && <div className="coordinator-advice-result" role="status">
      <p className="coordinator-advice-summary">{advice.summaryAi && <AiLabel/>}<span>{advice.summary}</span></p>
      <div className="coordinator-advice-lanes">{GROUPS.filter(({ group }) => advice.ranking.counts[group] > 0).map(({ group, title, hint, icon }) =>
        <div key={group} className={'coordinator-advice-lane is-' + group.toLowerCase().replace('_', '-')}>
          <div className="coordinator-advice-lane-head"><span className="coordinator-advice-lane-icon">{icon}</span>
            <div><h3>{title}</h3><p>{hint}</p></div><span className="coordinator-advice-lane-count">{advice.ranking.counts[group]}</span></div>
          <ul>{advice.ranking.subjects.filter(s => s.group === group).map((s, index) => {
            const note = advice.notes[s.subjectCode], decided = differs(s), control = decide?.(s.subjectId) ?? null;
            return <li key={s.subjectCode} data-subject={s.subjectCode} style={{ '--advice-delay': `${Math.min(index, 8) * 60}ms` } as CSSProperties}>
              <button type="button" className="coordinator-advice-subject" onClick={() => onPick(s.subjectCode)}>
                <span className="coordinator-advice-code">{s.subjectCode}</span> <span className="coordinator-advice-name">{s.subjectName}</span></button>
              <FillBar s={s}/>
              <p className="coordinator-advice-meta">
                {meta(s) && <span>{meta(s)}</span>}
                {s.group === 'NEAR_GRADUATION' && s.belowMinimum && <span className="coordinator-advice-flag"><AlertIcon/>Below minimum</span>}
                {decided && !control && <span className="admin-pill coordinator-pill-muted">{decided}</span>}
              </p>
              {control && <div className="coordinator-advice-decide">{control}</div>}
              {note && <details className="coordinator-advice-why"><summary>Why</summary><p>{note.ai && <AiLabel/>}<span>{note.text}</span></p></details>}
            </li>;
          })}</ul>
        </div>)}</div>
      {aiUsed && advice.ai.status === 'OK' && <p className="coordinator-advice-credit">{modelCredit(advice.ai.model)}</p>}
    </div>}
    </div></div>
  </section>;
}
