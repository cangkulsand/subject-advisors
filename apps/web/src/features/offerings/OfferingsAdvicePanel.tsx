import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OfferingsClient } from '../../../../../packages/shared/src/offerings/offerings';
import { offeringGroupLabel } from '../../../../../packages/shared/src/offerings/groups';
import type { OfferingsAdvice } from '../../../../../packages/shared/src/recommendations/offerings-advice';
import { OfferingApiError } from './client';

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) =>
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
/** Raised hand: "advise me" (hotfix 2026-12-05; replaces the AI sparkle). */
const HandIcon = ({ size = 18 }: { size?: number }) => <svg data-icon="hand" aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>;
/** Decorative companion. The adjacent live status carries the progress message. */
function AdviceRobot() {
  return <svg className="offerings-robot" viewBox="0 0 88 84" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="advice-shell" x2="0" y2="1">
        <stop stopColor="#fff"/><stop offset=".66" stopColor="#dbeafe"/><stop offset="1" stopColor="#86b7ed"/>
      </linearGradient>
    </defs>
    <ellipse cx="44" cy="78" rx="23" ry="3" fill="#07172f" opacity=".38"/>
    <path d="M29 74Q29 59 44 59T59 74Q44 80 29 74" fill="url(#advice-shell)"/>
    <rect x="38" y="68" width="12" height="4" rx="2" fill="#137a89"/>
    <g className="offerings-robot-head">
      <path d="M44 22V12" stroke="#b6d9ff" strokeWidth="4"/>
      <circle cx="44" cy="10" r="7" fill="#5eead4" opacity=".18"/>
      <circle cx="44" cy="10" r="4" fill="#5eead4"/>
      <rect x="8" y="33" width="72" height="20" rx="8" fill="#71c7ff"/>
      <rect x="14" y="18" width="60" height="46" rx="18" fill="url(#advice-shell)"/>
      <rect x="19" y="25" width="50" height="33" rx="13" fill="#10284c" stroke="#93c5fd" strokeWidth="2"/>
      <g className="offerings-robot-eyes" fill="#68ffe0">
        <rect x="29" y="34" width="7" height="11" rx="3.5"/>
        <rect x="52" y="34" width="7" height="11" rx="3.5"/>
      </g>
      <path d="M39 48Q44 53 49 48" stroke="#a5f3fc" strokeWidth="2.4" strokeLinecap="round" fill="none"/>
      <path d="M26 47h5m26 0h5" stroke="#fda4af" strokeWidth="2.5" strokeLinecap="round"/>
    </g>
  </svg>;
}

const SpinIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M21 12a9 9 0 1 1-6.2-8.56"/></Svg>;
const ChevronIcon = () => <Svg><path d="m6 9 6 6 6-6"/></Svg>;
const RefreshIcon = () => <Svg size={16}><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></Svg>;
const CheckIcon = () => <Svg size={14}><path d="m5 12 4.5 4.5L19 7"/></Svg>;
const AboutIcon = () => <Svg size={18}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></Svg>;

/** How the rules pick the set, in plain words (S4-P004-018); mirrors recommend.ts and offerings-advice.ts. */
const HOW_STEPS = [
  'Only subjects your coordinator approved that you can take now.',
  'Every mix that fits your subject and credit limits is tried.',
  'The mix that lets you graduate soonest wins.',
  'If two mixes tie: subjects that lead to longer chains of later subjects, then compulsory ones, then more credits.',
  'AI only writes the short reasons. It does not choose the subjects.',
];

/** Open or collapsed, remembered in this browser (a convenience only; storage may be unavailable). */
const OPEN_KEY = 'sa.student.offeringsAdviceOpen';
function storedOpen(): boolean { try { return window.localStorage.getItem(OPEN_KEY) !== 'false'; } catch { return true; } }
function storeOpen(open: boolean) { try { window.localStorage.setItem(OPEN_KEY, String(open)); } catch { /* not stored */ } }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const title = (word: string) => word ? word[0]!.toUpperCase() + word.slice(1) : word;
/** "anthropic/claude-haiku-5.5" → "Claude Haiku 5.5"; other models keep their own name. */
export function modelName(model: string): string {
  const [vendor, name = vendor] = model.includes('/') ? model.split('/', 2) as [string, string] : ['', model];
  return vendor === 'anthropic' || name.startsWith('claude-') ? name.split('-').map(title).join(' ') : name;
}
/** "@cf/zai-org/glm-4.7-flash" → "GLM 4.7 Flash": short letter-only parts are acronyms, the rest title case. OpenAI names stay as written (gpt-oss-120b). */
function workersAiName(model: string): string {
  const name = model.split('/').pop() ?? model;
  if (model.startsWith('@cf/openai/')) return name;
  return name.split('-').map(part => /^[a-z]{2,3}$/.test(part) ? part.toUpperCase() : /^[a-z]/.test(part) ? title(part) : part).join(' ');
}
/** Credit line under the advice: Cloudflare Workers AI models start with "@cf/"; the rest come through OpenRouter. */
export function modelCredit(model: string): string {
  return model.startsWith('@cf/') ? `Powered by ${workersAiName(model)} via Cloudflare AI` : `Powered by ${modelName(model)} via OpenRouter`;
}
/** The finish semester itself: a semester count would include Short semesters and overstate a one-year slip (review). */
function delayText(laterFinish: string | null): string {
  return laterFinish ? `Skip it and you finish ${laterFinish}.` : "Skip it and your finish can't be planned yet.";
}
const sameSet = (left: readonly string[], right: readonly string[]) => left.length === right.length && left.every(id => right.includes(id));

/**
 * Student AI advice on Semester offerings (S4-P004-002; redesigned in S4-P004-017 from the fable mock). The engine on the server
 * picks the subjects; the AI only words the reasons. One card: a tile with the set and one button, then one subject list.
 * Use these picks replaces the pick list (Undo puts the previous picks back); the student still reviews and saves. One request at a time.
 */
export function OfferingsAdvicePanel({ client, draft, unsaved, onSelect }: { client: Required<Pick<OfferingsClient, 'advise'>>; draft: readonly string[]; unsaved: boolean; onSelect: (curriculumSubjectIds: string[]) => void }) {
  const [advice, setAdvice] = useState<OfferingsAdvice | null>(null);
  const [loading, setLoading] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), 5000);
    return () => window.clearTimeout(timer);
  }, [loading]);
  const [error, setError] = useState<string | null>(null);
  const [previous, setPrevious] = useState<string[] | null>(null);
  const [open, setOpenState] = useState(storedOpen);
  const [howOpen, setHowOpen] = useState(false);
  const controller = useRef<AbortController | null>(null);
  // The button that replaces the pressed one gets focus, so keyboard users are not sent to the top of the page (review).
  const focusNext = useRef<'undo' | 'use' | 'run' | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null), pickRef = useRef<HTMLButtonElement>(null), runRef = useRef<HTMLButtonElement>(null);
  const setOpen = (next: boolean) => { setOpenState(next); storeOpen(next); };
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  const run = async () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setSlow(false); setLoading(true); setError(null); setOpen(true);
    focusNext.current = document.activeElement === runRef.current ? 'run' : null;
    // A failed Refresh keeps the old advice and its Undo; a new result starts fresh (review).
    try { const data = await client.advise(current.signal); if (!current.signal.aborted) { setAdvice(data); setPrevious(null); } }
    catch (reason) { if (!current.signal.aborted) setError(reason instanceof OfferingApiError ? reason.message : 'Advice could not be loaded. Please retry.'); }
    finally { if (controller.current === current) { controller.current = null; setLoading(false); } }
  };
  const best = advice?.status === 'READY' ? advice.best : null;
  const bestIds = best?.subjects.map(s => String(s.curriculumSubjectId)) ?? [];
  // Only the per-subject reasons are shown, so only they decide whether AI text is on screen (review).
  const aiUsed = advice?.ai.status === 'OK' && Object.values(advice.notes).some(note => note.ai);
  const warnings = new Map((advice?.warnings ?? []).map(warning => [warning.subjectCode, warning]));
  // "Added" holds only while the picks are exactly the advised set and not yet saved: a save, discard or hand edit ends it,
  // so Undo can never throw away saved picks or later edits (review).
  const applied = previous !== null && unsaved && sameSet(draft, bestIds);
  useEffect(() => { if (previous !== null && !applied) setPrevious(null); }, [previous, applied]);
  useEffect(() => {
    const target = focusNext.current === 'undo' ? undoRef.current : focusNext.current === 'use' ? pickRef.current : focusNext.current === 'run' && !loading ? runRef.current : null;
    if (target) {
      if (focusNext.current !== 'run' || document.activeElement === document.body) target.focus();
      focusNext.current = null;
    }
  });
  const apply = () => { focusNext.current = 'undo'; setPrevious([...draft]); onSelect(bestIds); };
  const undo = () => { focusNext.current = 'use'; if (previous) onSelect(previous); setPrevious(null); };
  return <section className="offerings-card offerings-advice" aria-labelledby="offerings-advice-heading">
    <div className="offerings-advice-head" aria-busy={loading}>
      <span className="offerings-advice-mark"><HandIcon/></span>
      <h2 id="offerings-advice-heading">System advice</h2>
      <button type="button" className="offerings-advice-info" aria-label="How the advice works" title="How the advice works" aria-expanded={howOpen}
        aria-controls="offerings-advice-how" onClick={() => setHowOpen(value => !value)}><AboutIcon/></button>
      {advice && !loading && !error
        ? <button ref={runRef} type="button" className="offerings-advice-ghost offerings-advice-run offerings-advice-refresh" aria-label="Refresh advice" onClick={() => void run()}><RefreshIcon/><span>Refresh</span></button>
        : <button ref={runRef} type="button" className="offerings-primary offerings-advice-run" disabled={loading} onClick={() => void run()}>
          <span className={loading ? 'offerings-advice-spin' : undefined}>{loading ? <SpinIcon/> : <HandIcon size={16}/>}</span>{loading ? 'Analyzing…' : error ? 'Retry' : 'Advise me'}</button>}
      <button type="button" className="offerings-advice-ghost offerings-advice-toggle" aria-expanded={open} aria-controls="offerings-advice-body"
        aria-label={open ? 'Hide advice' : 'Show advice'} title={open ? 'Hide advice' : 'Show advice'} onClick={() => setOpen(!open)}><ChevronIcon/></button>
    </div>
    {/* Always in the page so aria-controls names a real element; hidden while closed (review). */}
    <section id="offerings-advice-how" className="offerings-advice-how" aria-label="How the advice works" hidden={!howOpen}>
      <ol>{HOW_STEPS.map(step => <li key={step}>{step}</li>)}</ol>
      <p>Finish dates assume later semesters offer every subject.</p>
    </section>
    <div id="offerings-advice-body" className="offerings-advice-body" data-open={open} inert={!open}><div className="offerings-advice-inner">
      {!advice && !loading && !error && <p className="offerings-advice-intro">See the fastest way to graduate.</p>}
      {error && <p className="offerings-limit-message" role="alert">{error}</p>}
      <div role="status" aria-atomic="true">
        {loading && <div className="offerings-advice-wait">
          <AdviceRobot />
          <strong>{slow ? 'Still working…' : 'Finding your best subject combination…'}</strong>
          <div className="offerings-advice-track" aria-hidden="true" />
        </div>}
      </div>
      {advice && (loading || error) && <strong>Previous advice</strong>}
      {advice && <div className="offerings-advice-result" role="status">
        {!best && <p className="offerings-advice-intro">{advice.summary}</p>}
        {best && <div className="offerings-advice-layout">
          <div className="offerings-advice-plan">
            <div><p className="offerings-advice-eyebrow">Best for next semester</p><p className="offerings-advice-count">{plural(best.subjects.length, 'subject')}</p></div>
            <dl className="offerings-advice-stats"><div><dt>Credits</dt><dd>{best.credits}</dd></div>{best.completion && <div><dt>Finish</dt><dd>{best.completion.label}</dd></div>}</dl>
            {applied
              ? <div className="offerings-advice-applied"><span className="offerings-advice-badge is-ok"><CheckIcon/>Added to draft</span><button ref={undoRef} type="button" className="offerings-advice-ghost offerings-advice-undo" onClick={undo}>Undo</button></div>
              : <button ref={pickRef} type="button" className="offerings-primary offerings-advice-select" onClick={apply}>Use these picks</button>}
          </div>
          <div className="offerings-advice-main">
            <ul className="offerings-advice-list" aria-label="Suggested subjects">{best.subjects.map(s => {
              const note = advice.notes[s.subjectCode], warning = warnings.get(s.subjectCode);
              return <li key={s.subjectCode}>
                <span className="offerings-advice-name">{s.subjectName}{s.group !== undefined && s.group !== null && <span className="offerings-group-pill" data-offering-group={s.group}>{offeringGroupLabel(s.group, 'student')}</span>}{warning && <span className="offerings-advice-badge is-warn">Don&apos;t postpone</span>}</span>
                <span className="offerings-advice-credits">{plural(s.creditHours, 'credit')}</span>
                <p className="offerings-advice-why"><span className="offerings-advice-code">{s.subjectCode}</span>{note && <> · {note.text}</>}</p>
                {warning && <p className="offerings-advice-delay">{delayText(warning.laterFinish)}</p>}
              </li>;
            })}</ul>
            {advice.alsoPossible.length > 0 && <div className="offerings-advice-also"><h3>Check with your coordinator</h3>
              <ul>{advice.alsoPossible.map(s => <li key={s.curriculumSubjectId} className="offerings-advice-chip">{s.subjectName} <small>{s.subjectCode}</small></li>)}</ul></div>}
          </div>
        </div>}
        {!best && advice.alsoPossible.length > 0 && <div className="offerings-advice-also"><h3>Check with your coordinator</h3>
          <ul>{advice.alsoPossible.map(s => <li key={s.curriculumSubjectId} className="offerings-advice-chip">{s.subjectName} <small>{s.subjectCode}</small></li>)}</ul></div>}
        {aiUsed && advice.ai.status === 'OK' && <p className="offerings-advice-credit">{modelCredit(advice.ai.model)}</p>}
      </div>}
    </div></div>
  </section>;
}
