import { useEffect } from 'react';
import { catalogue, settings, stages, stageIds } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { PageHeading } from './coordinator-ui';
import './rule-advice.css';

export function AdviceRulesPage() {
  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView({ block: 'center' });
  }, []);
  return <>
    <PageHeading title="Advice Rules" text="How the system recommends subjects for next semester."/>
    <section className="admin-card ra-reference"><h2>Settings</h2>
      <dl className="ra-facts">
        <div><dt>Near graduation</dt><dd>{settings.nearGraduationSemesters} semesters</dd></div>
        <div><dt>Minimum for other exceptions</dt><dd>{settings.exceptionPercent}% of minimum</dd></div>
        <div><dt>Later subjects unlocked</dt><dd>{settings.unlockMinimum} or more</dd></div>
        <div><dt>Uncertain demand warning</dt><dd>{settings.uncertainWarningPercent}% or more</dd></div>
      </dl>
    </section>
    {stageIds.map((ids,i) => <section key={i} className="admin-card ra-reference">
      <h2>{stages[i]} <small>{i < 2 ? 'First match decides' : i === 4 ? 'Warnings only' : 'Always evaluated'}</small></h2>
      <ul>{ids.map(id => <li id={'rule-' + id} key={id}><b>{id}</b><span>{catalogue[id]}</span></li>)}</ul>
    </section>)}
    <section className="admin-card ra-reference">
      <h2>Terms</h2>
      <p>Eligible students still need the subject and meet its prerequisites. Uncertain students have unresolved records. Neither count represents registrations.</p>
      <p>Near graduation means remaining credits fit within {settings.nearGraduationSemesters} semesters at the target credit limit. A core subject counts as compulsory. Only direct required prerequisites count towards subjects unlocked.</p>
      <p>Class size rules use the subject and centre first, then the centre, then the global rule for that class type. Break-even estimates cost coverage. Class sizes are estimates, separate from timetable groups.</p>
    </section>
  </>;
}
