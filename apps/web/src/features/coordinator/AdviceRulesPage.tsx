import { useEffect, useRef, useState } from 'react';
import { displayId, primaryRules, ruleGuide, warningIds } from '../../../../../packages/shared/src/forecasting/rule-advice/presentation';
import { catalogue, settings, unverifiedDefinition } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { PageHeading, ReadOnlyDialog } from './coordinator-ui';
import './rule-advice.css';

function Overview({ showGroups }: { showGroups: () => void }) {
  return (
    <div className="coordinator-advice-rules">
      <p>Advice covers pending subjects and approvals that still need a group. It skips subjects excluded by an administrator or unavailable this semester.</p>
      <ol>
        <li><strong>Offer</strong><p>Eligible demand meets the minimum, or at least one eligible student needs a subject without a scheduled class.</p></li>
        <li><strong>Offer as exception</strong><p>Priority goes to students within {settings.nearGraduationSemesters} semesters of graduation. Core prerequisites and short-only subjects can also qualify.</p></li>
        <li><strong>Needs a check</strong><p>Review missing class rules or verify records for students marked Unverified.</p></li>
        <li><strong>Do not offer</strong><p>Demand is too low and no exception applies.</p></li>
      </ol>
      <h3>Smart groups</h3>
      <p>Students can take only one subject per timetable group. We try to separate subjects recommended together, giving priority to students near graduation. You can review and adjust suggestions before saving.</p>
      <button type="button" className="ra-why" onClick={showGroups}>View grouping rules</button>
      <p>Select the info icon beside a subject to see its reasons and warnings.</p>
    </div>
  );
}

function RuleSettings() {
  return (
      <dl className="ra-facts">
        <div><dt>Near graduation</dt><dd>{settings.nearGraduationSemesters} semesters</dd></div>
        <div><dt>Minimum for other exceptions</dt><dd>{settings.exceptionPercent}% of minimum</dd></div>
        <div><dt>Later subjects unlocked</dt><dd>{settings.unlockMinimum} or more</dd></div>
        <div><dt>Unverified threshold (W2)</dt><dd>{settings.uncertainWarningPercent}% or more</dd></div>
      </dl>
  );
}

function Terms() {
  return <>
      <p>Eligible students still need the subject and meet its prerequisites. {unverifiedDefinition} Neither count represents registrations.</p>
      <p>Near graduation means remaining credits fit within {settings.nearGraduationSemesters} semesters at the target credit limit. A core subject counts as compulsory. Only direct required prerequisites count towards subjects unlocked.</p>
      <p>Class size rules use the subject and centre first, then the centre, then the global rule for that class type. Break-even estimates cost coverage. Class sizes are estimates, separate from timetable groups.</p>
  </>;
}

function WarningList({ selected }: { selected?: string }) {
  return <ul>{warningIds.map(id => <li id={'primary-' + id} key={id} aria-current={id === selected || undefined}>
    <b>{id}</b><span>{catalogue[id]}</span>
  </li>)}</ul>;
}

const views = { overview: 'How it works', rules: 'Rules', settings: 'Settings' } as const;

export function AdviceRulesDialog({ initialView = 'rules', highlight, onClose }: {
  initialView?: keyof typeof views; highlight?: string; onClose: () => void;
}) {
  const [view, setView] = useState(initialView);
  const jump = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const selected = displayId(highlight);
  useEffect(() => {
    if (view !== 'rules') return;
    if (jump.current) {
      jump.current = false;
      const groups = body.current?.querySelector<HTMLDetailsElement>('.ra-group-rules');
      if (groups) {
        groups.open = true;
        groups.querySelector('summary')?.focus({ preventScroll: true });
        groups.scrollIntoView({ block: 'nearest' });
      }
      return;
    }
    if (!selected) return;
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
      {view === 'overview' && <Overview showGroups={() => { jump.current = true; setView('rules'); }}/>}
      {view === 'rules' && <>
        <p>{ruleGuide}</p>
        {primaryRules.map(rule => <details className="ra-primary" key={rule.id} open={selected === rule.id}
          aria-current={selected === rule.id || undefined}>
          <summary><b>{rule.id}</b><span>{rule.title}</span></summary>
          <p>{rule.description}</p>
        </details>)}
        <details className="ra-reference ra-group-rules">
          <summary><b>G1–G4</b><span>Smart groups</span></summary>
          <ul>
            <li><b>G1</b><span><strong>Keep existing groups.</strong>Valid groups and subjects with registrations stay locked. Subjects without a scheduled class need no group. Pins stay fixed when you recalculate.</span></li>
            <li><b>G2</b><span><strong>Protect graduation plans.</strong>First separate subjects recommended together for students near graduation. Then consider other recommended pairs.</span></li>
            <li><b>G3</b><span><strong>Reduce likely clashes.</strong>Separate subjects many students could take together within semester limits. If combinations are unavailable, use eligibility. Actual registrations may differ.</span></li>
            <li><b>G4</b><span><strong>Balance the groups.</strong>When overlap is equal, prefer a mix of Core and Elective subjects, then similar subject counts. No overlap evidence means “Balanced by subject mix only”.</span></li>
          </ul>
        </details>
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
