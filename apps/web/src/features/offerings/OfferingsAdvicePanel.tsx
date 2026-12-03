import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OfferingsClient } from '../../../../../packages/shared/src/offerings/offerings';
import type { OfferingsAdvice } from '../../../../../packages/shared/src/recommendations/offerings-advice';
import { OfferingApiError } from './client';

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) =>
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
const SparkIcon = ({ size = 18 }: { size?: number }) => <Svg size={size}><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m6.5 6.5 2 2M15.5 15.5l2 2M17.5 6.5l-2 2M8.5 15.5l-2 2"/></Svg>;
const ChevronIcon = () => <Svg><path d="m6 9 6 6 6-6"/></Svg>;
const CheckIcon = () => <Svg size={14}><path d="m5 12 4.5 4.5L19 7"/></Svg>;
/** A small sparkle that marks AI-written text; screen readers hear "AI". */
const AiLabel = () => <span className="offerings-advice-ai" title="Written by AI"><SparkIcon size={14}/><span className="offerings-advice-sr">AI</span></span>;

/** Open or collapsed, remembered in this browser (a convenience only; storage may be unavailable). */
const OPEN_KEY = 'sa.student.offeringsAdviceOpen';
function storedOpen(): boolean { try { return window.localStorage.getItem(OPEN_KEY) !== 'false'; } catch { return true; } }
function storeOpen(open: boolean) { try { window.localStorage.setItem(OPEN_KEY, String(open)); } catch { /* not stored */ } }

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
function laterText(difference: number | null): string {
  if (difference === null) return 'Finish not known';
  return difference === 0 ? 'Same finish' : `${plural(difference, 'semester')} later`;
}

/**
 * Student AI advice on Semester offerings (S4-P004-002). The engine on the server picks the subjects; the AI only explains
 * them. Select these only fills the pick list: the student still reviews and saves. One request at a time.
 */
export function OfferingsAdvicePanel({ client, draft, onSelect }: { client: Required<Pick<OfferingsClient, 'advise'>>; draft: readonly string[]; onSelect: (curriculumSubjectIds: string[]) => void }) {
  const [advice, setAdvice] = useState<OfferingsAdvice | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(false);
  const [open, setOpenState] = useState(storedOpen);
  const controller = useRef<AbortController | null>(null);
  const setOpen = (next: boolean) => { setOpenState(next); storeOpen(next); };
  useEffect(() => () => { controller.current?.abort(); controller.current = null; }, []);
  const run = async () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setLoading(true); setError(null); setSelected(false); setOpen(true);
    try { const data = await client.advise(current.signal); if (!current.signal.aborted) setAdvice(data); }
    catch (reason) { if (!current.signal.aborted) setError(reason instanceof OfferingApiError ? reason.message : 'AI advice could not be loaded. Please retry.'); }
    finally { if (controller.current === current) { controller.current = null; setLoading(false); } }
  };
  const best = advice?.status === 'READY' ? advice.best : null;
  const bestIds = best?.subjects.map(s => String(s.curriculumSubjectId)) ?? [];
  const matches = bestIds.length === draft.length && bestIds.every(id => draft.includes(id));
  const unavailable = advice?.ai.status === 'UNAVAILABLE' && advice.ai.reason !== 'NOT_NEEDED';
  return <section className="offerings-card offerings-advice" aria-labelledby="offerings-advice-heading" aria-busy={loading}>
    <div className="offerings-advice-head">
      <h2 id="offerings-advice-heading"><span className="offerings-advice-mark"><SparkIcon/></span>AI advice</h2>
      <span className="offerings-advice-controls">
      <button type="button" className="offerings-primary offerings-advice-run" disabled={loading} onClick={() => void run()}>
        <span className={loading ? 'offerings-advice-spin' : undefined}><SparkIcon size={16}/></span>{loading ? 'Getting advice…' : 'Get AI advice'}</button>
      <button type="button" className="offerings-advice-toggle" aria-expanded={open} aria-controls="offerings-advice-body"
        aria-label={open ? 'Hide AI advice' : 'Show AI advice'} title={open ? 'Hide AI advice' : 'Show AI advice'} onClick={() => setOpen(!open)}><ChevronIcon/></button>
      </span>
    </div>
    <div id="offerings-advice-body" className="offerings-advice-body" data-open={open} inert={!open}><div className="offerings-advice-inner">
      {!advice && !loading && !error && <p className="offerings-advice-intro">See the fastest way to graduate with this semester's subjects.</p>}
      {error && <p className="offerings-limit-message" role="alert">{error}</p>}
      {loading && !advice && <div className="offerings-advice-skeleton" aria-hidden="true"><span/><span/></div>}
      {advice && <div className="offerings-advice-result" role="status">
        {unavailable && <p className="offerings-advice-warning">AI isn&apos;t available right now, so this is the standard advice.</p>}
        <div className="offerings-advice-hero">
          {best && <p className="offerings-advice-eyebrow">Best for next semester</p>}
          <p className="offerings-advice-summary">{advice.summaryAi && <AiLabel/>}<span>{advice.summary}</span></p>
          {best && <>
            <ul className="offerings-advice-chips" aria-label="Suggested load">
              <li>{plural(best.subjects.length, 'subject')}</li><li>{best.credits} credits</li>
              {best.completion && <li>Finish {best.completion.label}</li>}
            </ul>
            <div className="offerings-advice-actions">
              <button type="button" className="offerings-primary offerings-advice-select" onClick={() => { onSelect(bestIds); setSelected(true); }}>Select these</button>
              <span className={'offerings-advice-match' + (matches ? ' is-match' : '')}>{matches && <CheckIcon/>}{matches ? 'Matches your picks' : 'Differs from your picks'}</span>
            </div>
            {selected && <p className="offerings-advice-unsaved">Not saved yet. Review and save.</p>}
          </>}
        </div>
        {best && <>
          <ul className="offerings-advice-subjects" aria-label="Suggested subjects">{best.subjects.map(s => {
            const note = advice.notes[s.subjectCode];
            return <li key={s.subjectCode}>
              <div className="offerings-advice-subject"><span className="offerings-advice-code">{s.subjectCode}</span><strong>{s.subjectName}</strong><span className="offerings-advice-credits">{plural(s.creditHours, 'credit')}</span></div>
              {note && <p className="offerings-advice-note">{note.ai && <AiLabel/>}<span>{note.text}</span></p>}
            </li>;
          })}</ul>
          {advice.warnings.length > 0 && <ul className="offerings-advice-warnings">{advice.warnings.map(w =>
            <li key={w.subjectCode}><strong>Don&apos;t postpone {w.subjectCode}</strong><span>{w.message}</span></li>)}</ul>}
          {advice.alternatives.length > 0 && <div className="offerings-advice-alternatives"><h3>Other options</h3>
            <ul>{advice.alternatives.map(option => <li className="offerings-advice-option" key={option.subjects.map(s => s.subjectCode).join('+')}>
              <span className="offerings-advice-codes">{option.subjects.map(s => <span key={s.subjectCode} className="offerings-advice-code">{s.subjectCode}</span>)}</span>
              <span className="offerings-advice-later">{plural(option.credits, 'credit')} · {laterText(option.differenceFromBest)}</span></li>)}</ul></div>}
        </>}
        {advice.alsoPossible.length > 0 && <div className="offerings-advice-also"><h3>Check with your coordinator</h3>
          <ul>{advice.alsoPossible.map(s => <li key={s.curriculumSubjectId}><span className="offerings-advice-code">{s.subjectCode}</span>{s.subjectName}</li>)}</ul></div>}
      </div>}
    </div></div>
  </section>;
}
