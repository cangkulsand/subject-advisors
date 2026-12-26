import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ReadOnlyDialog } from './coordinator-ui';
import { AppLink } from '../../app/navigation';
import { RuleResults, type AdviceActions } from './RuleResults';
import { AdviceLoading } from '../../components/offerings/AdviceLoading';
import { settings, type RuleAdvice } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { CoordinatorClient } from './client';

const Svg = ({ children, size = 18 }: { children: ReactNode; size?: number }) =>
  <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
/** Raised hand: "advise me" (hotfix 2026-12-05; replaces the AI sparkle). */
const HandIcon = ({ size = 18 }: { size?: number }) => <svg data-icon="hand" aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0v5"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>;
const SpinIcon = ({ size = 16 }: { size?: number }) => <Svg size={size}><path d="M21 12a9 9 0 1 1-6.2-8.56"/></Svg>;
const ChevronIcon = () => <Svg><path d="m6 9 6 6 6-6"/></Svg>;
function AdviceRules({ onClose }: { onClose: () => void }) {
  return <ReadOnlyDialog title="How the advice works" onClose={onClose}>
    <div className="coordinator-advice-rules">
      <p>Advice estimates demand for this programme and learning centre. Only you can approve an offering and choose its timetable group.</p>
      <ol>
        <li><strong>Offer</strong><p>Eligible demand meets the minimum, or at least one eligible student needs a subject without a scheduled class.</p></li>
        <li><strong>Offer as exception</strong><p>Priority goes to students within {settings.nearGraduationSemesters} semesters of graduation. Core prerequisites and short-only subjects can also qualify.</p></li>
        <li><strong>Needs a check</strong><p>Review missing class rules or uncertain records that could change the decision.</p></li>
        <li><strong>Do not offer</strong><p>The subject is excluded, unavailable this semester or has too little demand.</p></li>
      </ol>
      <p>Choose Why? for a subject’s calculations and warnings. Class sizes are estimates. They do not assign groups.</p>
      <AppLink href="/coordinator/advice-rules">All rules</AppLink>
    </div>
  </ReadOnlyDialog>;
}

/** Open or collapsed, remembered in this browser (a convenience only; storage may be unavailable). */
const OPEN_KEY = 'sa.coordinator.adviceOpen';
function storedOpen(): boolean { try { return window.localStorage.getItem(OPEN_KEY) !== 'false'; } catch { return true; } }
function storeOpen(open: boolean) { try { window.localStorage.setItem(OPEN_KEY, String(open)); } catch { /* not stored */ } }


export function AdvicePanel({ client, scope, ...actions }: AdviceActions & { client: CoordinatorClient; scope: ForecastScope }) {
  const [advice, setAdvice] = useState<RuleAdvice | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null);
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
    // Let the robot move on fast responses. The request runs during the animation.
    const started = performance.now();
    try {
      const data = await client.getOfferingAdvice(scope, current.signal);
      const remaining = 1500 - (performance.now() - started);
      if (!current.signal.aborted && remaining > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        await new Promise<void>(resolve => {
          const timer = window.setTimeout(resolve, remaining);
          current.signal.addEventListener('abort', () => { window.clearTimeout(timer); resolve(); }, { once: true });
        });
      }
      if (!current.signal.aborted) setAdvice(data);
    }
    catch (reason) { if (!current.signal.aborted) setError(reason instanceof Error ? reason.message : 'Advice could not be loaded. Try again.'); }
    finally { if (controller.current === current) { controller.current = null; setLoading(false); } }
  };
  return <section className="admin-card coordinator-advice" aria-labelledby="coordinator-advice-heading">
    <div className="coordinator-advice-head" aria-busy={loading}>
      <div className="coordinator-advice-title">
        <h2 id="coordinator-advice-heading"><span className="coordinator-advice-mark"><HandIcon/></span>System advice</h2>
        <button type="button" className="coordinator-advice-info" aria-label="How the advice works" title="How the advice works"
          aria-haspopup="dialog" onClick={() => setShowRules(true)}>
          <Svg><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.01"/></Svg>
        </button>
      </div>
      <AppLink className="ra-rules-link" href="/coordinator/advice-rules">Rules</AppLink>
      <button type="button" className="admin-button coordinator-advice-run" disabled={loading} onClick={() => void run()}>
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
    {advice && <div className="coordinator-advice-result">
      <RuleResults key={advice.calculatedAt} data={advice} {...actions} editable={actions.editable && !loading && !error}/>
      <p className="coordinator-advice-credit">Powered by Sharhan’s rule engine</p>
    </div>}
    </div></div>
  </section>;
}
