import { useEffect, useRef, useState } from 'react';
import { catalogue, settings, stages, stageIds, type Id } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { PageHeading, ReadOnlyDialog } from './coordinator-ui';
import './rule-advice.css';

function Overview() {
  return (
    <div className="coordinator-advice-rules">
      <p>Advice estimates demand for your programme and learning centre. You decide which subjects to approve and assign to groups.</p>
      <ol>
        <li><strong>Offer</strong><p>Eligible demand meets the minimum, or at least one eligible student needs a subject without a scheduled class.</p></li>
        <li><strong>Offer as exception</strong><p>Priority goes to students within {settings.nearGraduationSemesters} semesters of graduation. Core prerequisites and short-only subjects can also qualify.</p></li>
        <li><strong>Needs a check</strong><p>Review missing class rules or uncertain records that could change the decision.</p></li>
        <li><strong>Do not offer</strong><p>The subject is excluded, unavailable this semester or has too little demand.</p></li>
      </ol>
      <p>Choose Why? to see the calculations and warnings for a subject.</p>
    </div>
  );
}

function RuleSettings() {
  return (
      <dl className="ra-facts">
        <div><dt>Near graduation</dt><dd>{settings.nearGraduationSemesters} semesters</dd></div>
        <div><dt>Minimum for other exceptions</dt><dd>{settings.exceptionPercent}% of minimum</dd></div>
        <div><dt>Later subjects unlocked</dt><dd>{settings.unlockMinimum} or more</dd></div>
        <div><dt>Uncertain demand warning</dt><dd>{settings.uncertainWarningPercent}% or more</dd></div>
      </dl>
  );
}

function Terms() {
  return <>
      <p>Eligible students still need the subject and meet its prerequisites. Uncertain students have unresolved records. Neither count represents registrations.</p>
      <p>Near graduation means remaining credits fit within {settings.nearGraduationSemesters} semesters at the target credit limit. A core subject counts as compulsory. Only direct required prerequisites count towards subjects unlocked.</p>
      <p>Class size rules use the subject and centre first, then the centre, then the global rule for that class type. Break-even estimates cost coverage. Class sizes are estimates, separate from timetable groups.</p>
  </>;
}

function RuleList({ ids, highlight }: { ids: readonly Id[]; highlight?: string }) {
  return <ul>{ids.map(id => <li id={'rule-' + id} key={id} aria-current={id === highlight ? 'true' : undefined}>
    <b>{id}</b><span>{catalogue[id]}</span>
  </li>)}</ul>;
}

/** Keep the reference accessible before a scope is selected or when it has no subjects. */
export function AdviceRulesButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>Advice Rules</button>
    {open && <AdviceRulesDialog onClose={() => setOpen(false)}/>}
  </>;
}

const views = { overview: 'How it works', rules: 'Rules', settings: 'Settings' } as const;
const sections = ['Eligibility checks', 'Offering decisions', 'Class allocation', 'Priority ranking', 'Warnings'];

export function AdviceRulesDialog({ initialView = 'rules', highlight, onClose }: {
  initialView?: keyof typeof views; highlight?: string; onClose: () => void;
}) {
  const [view, setView] = useState(initialView);
  const body = useRef<HTMLDivElement>(null);
  const selected = stageIds.findIndex(ids => ids.some(id => id === highlight));
  useEffect(() => {
    if (view !== 'rules' || selected < 0) return;
    const item = body.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const dialog = item?.closest('dialog');
    if (item && dialog) dialog.scrollTop += item.getBoundingClientRect().top - dialog.getBoundingClientRect().top - dialog.clientHeight / 2;
  }, [view, selected, highlight]);
  return <ReadOnlyDialog title="Advice Rules" onClose={onClose}>
    <div className="ra-guide" ref={body}>
      <div role="group" aria-label="Advice reference" className="ra-guide-nav">
        {(Object.keys(views) as (keyof typeof views)[]).map(key =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{views[key]}</button>)}
      </div>
      {view === 'overview' && <Overview/>}
      {view === 'rules' && <>
        <p>The first match in R1–R11 decides the recommendation. Warnings are advisory.</p>
        {stageIds.map((ids, i) => <details className="ra-reference" key={i} open={i === Math.max(selected, 0)}>
          <summary><span>{sections[i]}</span><b>{ids[0]}{ids.length > 1 && '–' + ids[ids.length - 1]}</b></summary>
          <RuleList ids={ids} highlight={highlight}/>
        </details>)}
      </>}
      {view === 'settings' && <><RuleSettings/><h3>Terms</h3><Terms/></>}
      <p className="ra-guide-credit">Powered by Sharhan’s rule engine</p>
    </div>
  </ReadOnlyDialog>;
}

export function AdviceRulesPage() {
  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView({ block: 'center' });
  }, []);
  return <>
    <PageHeading title="Advice Rules" text="How the system recommends subjects for next semester."/>
    <section className="admin-card ra-reference"><h2>Settings</h2>
      <RuleSettings/>
    </section>
    {stageIds.map((ids,i) => <section key={i} className="admin-card ra-reference">
      <h2>{stages[i]} <small>{i < 2 ? 'First match decides' : i === 4 ? 'Warnings only' : 'Always evaluated'}</small></h2>
      <RuleList ids={ids}/>
    </section>)}
    <section className="admin-card ra-reference">
      <h2>Terms</h2>
      <Terms/>
    </section>
  </>;
}
