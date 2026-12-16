import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GraduationPlan, PlanningInput } from '../../../../../packages/shared/src/planning/contracts';
import { assessPlan } from '../../../../../packages/shared/src/planning/assessment';
import { comparePlans } from '../../../../../packages/shared/src/planning/engine';
import { WarningIcon } from './icons';
import { differenceText, planHeadline, timelineOf } from './plan-view';

const FlagIcon = () => <svg className="planning-icon" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M5 22V3M5 4h11l-2 4 2 4H5"/></svg>;

function TimelineRow({ label, plan, count, simulation = false }: { label: string; plan: GraduationPlan; count: number; simulation?: boolean }) {
  const timeline = timelineOf(plan);
  const style = { '--planning-timeline-count': count } as CSSProperties;
  return <div className={'planning-timeline-row' + (simulation ? ' planning-timeline-row--simulation' : '')}>
    <strong>{label}</strong>
    <ol aria-label={label + ' timeline'} style={style}>{timeline.map((semester, index) => <li key={semester.key} className={(semester.short ? ' is-short' : '') + (semester.finish ? ' is-finish' : '')}
      title={semester.fullLabel} aria-label={`${semester.fullLabel}, ${semester.subjects === 0 ? 'Free' : `${semester.subjects} subject${semester.subjects === 1 ? '' : 's'}`}${semester.finish ? ', Finish' : ''}${index === 0 ? ', next semester' : ''}`}>
      {index === 0 && <span className="planning-next-marker" aria-hidden="true">Next</span>}
      <span className="planning-timeline-label">{semester.label}</span>
      <span>{semester.subjects === 0 ? 'Free' : `${semester.subjects} subject${semester.subjects === 1 ? '' : 's'}`}</span>
      {semester.finish && <span className="planning-finish"><FlagIcon />Finish</span>}
    </li>)}</ol>
  </div>;
}

export function PlanOverview({ input, scenarioInput, baseline, scenario, outdated }: { input: PlanningInput; scenarioInput: PlanningInput; baseline: GraduationPlan; scenario: GraduationPlan | null; outdated: boolean }) {
  const timelineRef = useRef<HTMLDivElement>(null);
  const [timelineOverflow, setTimelineOverflow] = useState(false);
  const before = assessPlan(input, baseline);
  const after = scenario ? assessPlan(scenarioInput, scenario) : null;
  const shown = scenario ?? baseline;
  const headline = planHeadline(shown, after ?? before);
  const comparison = scenario ? comparePlans(baseline, scenario) : null;
  const reliable = before.complete && after?.complete === true;
  const difference = reliable ? comparison?.semesterDifference ?? null : null;
  const baselineTimeline = timelineOf(baseline);
  const scenarioTimeline = scenario && !outdated ? timelineOf(scenario) : [];
  const timelineCount = Math.max(baselineTimeline.length, scenarioTimeline.length, 1);
  const earned = input.earnedCredits;
  const remaining = shown.remainingCredits;
  const percentage = input.totalCredits === null || input.totalCredits <= 0 ? 0 : Math.min(100, Math.max(0, earned / input.totalCredits * 100));
  const chipClass = !reliable || difference === 0 ? 'planning-difference--neutral' : difference !== null && difference > 0 ? 'planning-difference--later' : 'planning-difference--earlier';
  useEffect(() => {
    const region = timelineRef.current;
    if (!region) return;
    const measure = () => setTimelineOverflow(region.scrollWidth > region.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    return () => observer.disconnect();
  }, [timelineCount, scenario, outdated]);
  return <section className={`planning-card planning-overview planning-overview--${headline.tone}`} aria-labelledby="planning-overview-heading">
    <div className="planning-overview-headline">
      <p className="planning-overview-kicker">{scenario ? 'With your changes, you could finish in' : 'You could finish in'}</p>
      <h2 id="planning-overview-heading">{headline.tone === 'warn' && <WarningIcon />}{headline.finish}</h2>
      <p>{headline.detail}</p>
      {scenario && <span className={`planning-difference ${chipClass}`}>{reliable ? differenceText(comparison!.semesterDifference) : "Can't compare yet"}</span>}
    </div>
    <div className="planning-credit-meter">
      {input.totalCredits !== null && <div className="planning-credit-track" role="img" aria-label={`${earned} of ${input.totalCredits} credits earned`}><span style={{ width: `${percentage}%` }}/></div>}
      <p>{input.totalCredits !== null ? `${earned} / ${input.totalCredits} credits earned` : `${earned} credits earned`} · {remaining} credits in this plan</p>
    </div>
    {baseline.status !== 'DONE' && <div className="planning-timeline">
      <h3>Timeline</h3>
      <div ref={timelineRef} className="planning-timeline-scroll" role="region" tabIndex={0} aria-label="Timeline">
        <TimelineRow label="Initial plan" plan={baseline} count={timelineCount}/>
        {scenario && !outdated && <TimelineRow label="With your changes" plan={scenario} count={timelineCount} simulation/>}
      </div>
      {timelineOverflow && <p className="planning-scroll-hint">Scroll to see the finish →</p>}
    </div>}
  </section>;
}
