import { useState } from 'react';
import { IconButton } from '../../components/icon-button/IconButton';
import type { LiveForecast } from '../../../../../packages/shared/src/forecasting/live';
import type { OfferingDecisionSet } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import type { CoordinatorClient } from './client';
import { CellLabel, chooseScope, PageHeading, Panel, readScope, ScopeFields, useRead, type ChosenScope } from './coordinator-ui';
import { Help } from './coordinator-help';
import { phaseText } from './ForecastsPage';
import { SubjectPickersDialog } from './SubjectPickersDialog';

export const projectsPath = '/coordinator/projects-training';

// Live forecasts only include curricula with students. Keep approved projects visible at an empty centre.
function projectRows(forecast: LiveForecast, set: OfferingDecisionSet) {
  const live = new Map(forecast.subjects.map(s => [s.subjectId, s]));
  const decisions = new Map(set.decisions.map(d => [d.subjectId, d]));
  const counts = new Map(set.pickCounts.map(p => [p.subjectId, p.pickCount]));
  const subjects = new Map([...set.decisions, ...forecast.subjects].map(s => [s.subjectId, s]));
  return [...subjects.values()].flatMap(subject => {
    const { subjectId, subjectCode, subjectName } = subject;
    const evidence = live.get(subjectId);
    const decision = decisions.get(subjectId);
    if ((evidence?.hasScheduledClass ?? decision?.hasScheduledClass) !== false
      || decision?.outsideNormalScope || evidence?.excluded || evidence?.semesterTypeExcluded) return [];
    const offered = decision?.status === 'APPROVED' && decision.group === 'NONE';
    return [{ subjectId, subjectCode, subjectName, offered, registered: counts.get(subjectId) ?? 0,
      eligible: evidence?.supportedEligibleCount ?? (forecast.studentsInScope === 0 ? 0 : null),
      status: offered ? 'Offered' : decision?.status === 'REMOVED' ? 'Not offered' : 'Needs review' }];
  }).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
}

function Projects({ client, scope }: { client: CoordinatorClient; scope: ChosenScope }) {
  const [generation, refresh] = useState(0);
  const [selected, setSelected] = useState<number>();
  const [counts, setCounts] = useState<Record<number, number>>({});
  const read = useRead(async signal => {
    const [forecast, set] = await Promise.all([client.getLiveForecast(scope, signal), client.getDecisions(scope, signal)]);
    if (forecast.targetSemesterId !== scope.targetSemesterId || set.scope.targetSemesterId !== scope.targetSemesterId) {
      throw new Error('The target semester changed. Reload the page.');
    }
    return { rows: projectRows(forecast, set), phase: set.phase, window: phaseText(set) };
  }, 'projects|' + generation);
  const data = read.data;
  const current = data?.rows.find(r => r.subjectId === selected);
  return <Panel error={read.error} retry={read.retry} label="projects and industrial training">
    {data && <>
      <div className="admin-card-title">
        <div><h2>Automatic offerings</h2><span className="admin-muted">{data.window}</span></div>
        <div><IconButton icon="refresh" label="Refresh" onClick={() => { setCounts({}); refresh(v => v + 1); }}/></div>
      </div>
      {!data.rows.length ? <p className="admin-empty" role="status">No projects or industrial training subjects for this semester.</p>
        : <div className="admin-table-scroll coordinator-table coordinator-cards project-offerings">
          <table aria-label="Automatic offerings">
            <thead><tr><th scope="col">Subject</th>
              <th scope="col"><Help label="Eligible" text="Students whose records confirm eligibility."/></th>
              <th scope="col"><Help label="Registered" text="Students who saved this subject in the portal. Official enrolment takes place in SMP."/></th>
              <th scope="col">Status</th></tr></thead>
            <tbody>{data.rows.map(row => {
              const count = counts[row.subjectId] ?? row.registered;
              return <tr key={row.subjectId}>
                <th scope="row"><strong>{row.subjectName}</strong><span className="coordinator-subject-code">{row.subjectCode}</span></th>
                <td><CellLabel>Eligible</CellLabel><strong className="coordinator-number">{row.eligible ?? '–'}</strong></td>
                <td><CellLabel>Registered</CellLabel>{data.phase !== 'PLANNING' && (row.offered || count > 0)
                  ? <button type="button" className="project-roster" aria-haspopup="dialog"
                    aria-label={count + (count === 1 ? ' registered student for ' : ' registered students for ') + row.subjectCode} onClick={() => setSelected(row.subjectId)}>
                    {count}<svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16"><path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.6" fill="none"/></svg>
                  </button> : count}</td>
                <td><CellLabel>Status</CellLabel><span className={row.offered ? 'admin-pill project-offered' : 'admin-pill'}>{row.status}</span></td>
              </tr>;
            })}</tbody>
          </table>
        </div>}
      {current && <SubjectPickersDialog client={client} scope={scope} subjectId={current.subjectId} subjectCode={current.subjectCode}
        onCount={count => setCounts(prev => ({ ...prev, [current.subjectId]: count }))} onClose={() => setSelected(undefined)}/>}
    </>}
  </Panel>;
}

export function ProjectsPage({ client, search }: { client: CoordinatorClient; search: string }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const { programmeId, learningCentreId } = readScope(search);
  const scope = context.data ? chooseScope(context.data, programmeId, learningCentreId) : null;
  return <>
    <PageHeading title="Projects & Industrial Training"/>
    <Panel error={context.error} retry={context.retry} label="programme and learning centre">
      {context.data && <section className="admin-card coordinator-forecast-card">
        <div className="coordinator-offered-header"><div className="coordinator-forecast-scope">
          <ScopeFields context={context.data} path={projectsPath} programmeId={programmeId} learningCentreId={learningCentreId}/>
        </div></div>
        {scope && <Projects key={[scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|')} client={client} scope={scope}/>}
      </section>}
    </Panel>
  </>;
}
