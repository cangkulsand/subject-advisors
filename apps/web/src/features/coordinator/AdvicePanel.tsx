import { useEffect, useRef, useState } from 'react';
import type { AdviceGroup, AdviceSubject, OfferingAdvice } from '../../../../../packages/shared/src/forecasting/advice';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { CoordinatorClient } from './client';

const HEADINGS: Record<AdviceGroup, string> = {
  NEAR_GRADUATION: 'Run for near-graduation students', FILLS_CLASS: 'Run: fills a class', COULD_WAIT: 'Could wait',
};
const GROUPS: AdviceGroup[] = ['NEAR_GRADUATION', 'FILLS_CLASS', 'COULD_WAIT'];

function numbersLine(s: AdviceSubject): string {
  const classes = s.classes === null ? '' : ` · ${s.classes} ${s.classes === 1 ? 'class' : 'classes'} (${s.fillPercent}%)`;
  if (s.group === 'NEAR_GRADUATION') return `${s.nearGraduation} near graduation · ${s.eligible} eligible${classes}`;
  if (s.group === 'FILLS_CLASS') return `${s.eligible} eligible${classes}`;
  return `${s.eligible} eligible` + (s.shortBy !== null && s.minimum !== null ? ` · ${s.shortBy} short of the minimum of ${s.minimum}` : '');
}
const AiLabel = () => <span className="coordinator-advice-ai" title="Written by AI">AI</span>;

/**
 * Coordinator AI advice (S4-P004-001). The groups and numbers come from the rules on the server; the AI only words them.
 * Advice only: nothing here changes a decision. One request at a time; a scope change discards the answer.
 */
export function AdvicePanel({ client, scope, editable, onPick }: { client: CoordinatorClient; scope: ForecastScope; editable: boolean; onPick: (subjectCode: string) => void }) {
  const [advice, setAdvice] = useState<OfferingAdvice | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const key = `${scope.programmeId}:${scope.learningCentreId}:${scope.targetSemesterId}`;
  useEffect(() => {
    setAdvice(null); setError(null); setLoading(false);
    return () => { controller.current?.abort(); controller.current = null; };
  }, [key]);
  const run = async () => {
    if (controller.current) return;
    const current = new AbortController(); controller.current = current;
    setLoading(true); setError(null);
    try { const data = await client.getOfferingAdvice(scope, current.signal); if (!current.signal.aborted) setAdvice(data); }
    catch (reason) { if (!current.signal.aborted) setError(reason instanceof Error ? reason.message : 'Advice could not be loaded. Please retry.'); }
    finally { if (controller.current === current) { controller.current = null; setLoading(false); } }
  };
  const aiOk = advice?.ai.status === 'OK';
  const unavailable = advice && advice.ai.status === 'UNAVAILABLE' && advice.ai.reason !== 'NO_STUDENTS';
  return <section className="admin-card coordinator-advice" aria-labelledby="coordinator-advice-heading" role="region" aria-label="AI advice">
    <div className="admin-card-title"><div><h2 id="coordinator-advice-heading">AI advice</h2>
      <p className="admin-muted">AI advice only. You still decide each subject below.</p></div>
      <button type="button" className="admin-button" disabled={loading || !editable} onClick={() => void run()}>{loading ? 'Getting advice…' : 'Get AI advice'}</button></div>
    {!editable && <p className="admin-muted">Decisions are locked</p>}
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    {advice && <>
      {unavailable && <p className="coordinator-warning" role="status">AI advice is unavailable right now; this is the rules-based advice.</p>}
      <p className="coordinator-advice-summary">{aiOk && <AiLabel/>}<span>{advice.summary}</span></p>
      {GROUPS.filter(group => advice.ranking.counts[group] > 0).map(group => <div key={group} className="coordinator-advice-group">
        <h3>{HEADINGS[group]} ({advice.ranking.counts[group]})</h3>
        <ul>{advice.ranking.subjects.filter(s => s.group === group).map(s => {
          const note = advice.notes[s.subjectCode];
          return <li key={s.subjectCode}>
            <button type="button" className="coordinator-advice-subject" onClick={() => onPick(s.subjectCode)}>
              <span className="coordinator-advice-code">{s.subjectCode}</span> <span className="coordinator-advice-name">{s.subjectName}</span></button>
            <p className="coordinator-advice-numbers">{numbersLine(s)}</p>
            {note && <p className="coordinator-advice-note">{note.ai && <AiLabel/>}<span>{note.text}</span></p>}
          </li>;
        })}</ul>
      </div>)}
    </>}
  </section>;
}
