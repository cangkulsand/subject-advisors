import { useEffect, useRef, useState } from 'react';
import { displayId, primaryRules, ruleGuide, warningIds } from '../../../../../packages/shared/src/forecasting/rule-advice/presentation';
import { catalogue, settings } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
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

function WarningList({ selected }: { selected?: string }) {
  return <ul>{warningIds.map(id => <li id={'primary-' + id} key={id} aria-current={id === selected || undefined}>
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

export function AdviceRulesDialog({ initialView = 'rules', highlight, onClose }: {
  initialView?: keyof typeof views; highlight?: string; onClose: () => void;
}) {
  const [view, setView] = useState(initialView);
  const body = useRef<HTMLDivElement>(null);
  const selected = displayId(highlight);
  useEffect(() => {
    if (view !== 'rules' || !selected) return;
    const item = body.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const dialog = item?.closest('dialog');
    if (item && dialog) dialog.scrollTop += item.getBoundingClientRect().top - dialog.getBoundingClientRect().top - dialog.clientHeight / 2;
  }, [view, selected]);
  return <ReadOnlyDialog title="Advice Rules" onClose={onClose}>
    <div className="ra-guide" ref={body}>
      <div role="group" aria-label="Advice reference" className="ra-guide-nav">
        {(Object.keys(views) as (keyof typeof views)[]).map(key =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{views[key]}</button>)}
      </div>
      {view === 'overview' && <Overview/>}
      {view === 'rules' && <>
        <p>{ruleGuide}</p>
        {primaryRules.map(rule => <details className="ra-primary" key={rule.id} open={selected === rule.id}
          aria-current={selected === rule.id || undefined}>
          <summary><b>{rule.id}</b><span>{rule.title}</span></summary>
          <p>{rule.description}</p>
        </details>)}
        <details className="ra-reference ra-warnings" open={selected?.startsWith('W') ?? false}>
          <summary><b>W1–W4</b><span>Warnings</span></summary>
          <WarningList selected={selected}/>
        </details>
      </>}
      {view === 'settings' && <><RuleSettings/><h3>Terms</h3><Terms/></>}
      <p className="ra-guide-credit">Powered by Sharhan’s rule engine</p>
    </div>
  </ReadOnlyDialog>;
}

export function AdviceRulesPage() {
  const selected = displayId(window.location.hash.match(/^#rule-([RW]\d+)$/)?.[1]);
  useEffect(() => {
    if (selected) document.getElementById('primary-' + selected)?.scrollIntoView({ block: 'center' });
  }, [selected]);
  return <>
    <PageHeading title="Advice Rules" text="8 primary rules and 4 warnings for next semester’s offerings."/>
    <section className="admin-card ra-reference">
      <h2>Primary rules</h2>
      <p>{ruleGuide}</p>
      <ul>{primaryRules.map(rule => <li key={rule.id} id={'primary-' + rule.id} aria-current={selected === rule.id || undefined}>
        <b>{rule.id}</b><span><strong>{rule.title}</strong>{rule.description}</span>
      </li>)}</ul>
    </section>
    <section className="admin-card ra-reference">
      <h2>Warnings <small>These do not change the recommendation.</small></h2>
      <WarningList selected={selected}/>
    </section>
    <section className="admin-card ra-reference"><h2>Settings</h2>
      <RuleSettings/>
    </section>
    <section className="admin-card ra-reference">
      <h2>Terms</h2>
      <Terms/>
    </section>
  </>;
}
