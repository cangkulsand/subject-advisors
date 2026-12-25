import { AppLink } from '../../app/navigation';
import type { ForecastContext, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { summarizeOfferingGroups } from '../../../../../packages/shared/src/offerings/groups';
import type { CoordinatorClient } from './client';
import { Panel, scopeHref, useRead } from './coordinator-ui';
import { buildRows, StateBar } from './ForecastsPage';

/** One assigned programme and centre: its selection state and decision counts, with a link to decide (S4-P004-011). */
function ScopeCard({ client, context, scope }: { client: CoordinatorClient; context: ForecastContext; scope: ForecastScope }) {
  const key = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId].join('|');
  const forecast = useRead(signal => client.getLiveForecast(scope, signal), 'overview-live|' + key);
  const decisions = useRead(signal => client.getDecisions(scope, signal), 'overview-decisions|' + key);
  const programme = context.programmes.find(item => item.programmeId === scope.programmeId);
  const centre = context.learningCentres.find(item => item.learningCentreId === scope.learningCentreId);
  const name = `${programme?.programmeCode ?? 'Programme'} · ${centre?.centreCode ?? 'Centre'}`;
  // The server forecasts its own next semester; when that is not the context's semester, the counts would mix two semesters (review).
  const shifted = forecast.data !== undefined && forecast.data !== null && forecast.data.targetSemesterId !== scope.targetSemesterId;
  const maxSubjects = decisions.data?.semester.maxSubjects ?? 3;
  const rows = forecast.data && decisions.data && !shifted ? buildRows(forecast.data, decisions.data.decisions, [], maxSubjects) : null;
  const notSetCount = rows && decisions.data && decisions.data.phase !== 'CLOSED'
    ? summarizeOfferingGroups(rows.map(row => ({ status: row.status, group: row.effectiveGroup, subjectCategory: row.subjectCategory })), maxSubjects).notSetCount
    : 0;
  return <li className="admin-card coordinator-scope-card">
    <div className="coordinator-scope-card-head"><div><h2>{name}</h2><p className="admin-muted">{programme?.programmeName}{centre ? ` · ${centre.centreName}` : ''}</p></div>
      {/* Decide while decisions can change; View once they are locked (S4-P004-012). */}
      <AppLink className={'admin-button coordinator-decide' + (decisions.data?.editable === false ? ' is-view' : '')} href={scopeHref('/coordinator/forecasts', scope)} aria-label={`${decisions.data?.editable === false ? 'View' : 'Decide'} ${name}`}>{decisions.data?.editable === false ? 'View' : 'Decide'}</AppLink></div>
    <Panel error={forecast.error ?? decisions.error} retry={() => { if (forecast.error) forecast.retry(); if (decisions.error) decisions.retry(); }} label="status">
      {shifted ? <p className="admin-notice" role="status">The semester changed. Open Decide to see it.</p>
        : rows && decisions.data ? <>
          <StateBar set={decisions.data} rows={rows}/>
          {notSetCount > 0 && <p className="coordinator-warning coordinator-overview-warning" role="status">
            {notSetCount === 1 ? "1 subject needs a group. Students can't pick it yet." : `${notSetCount} subjects need a group. Students can't pick them yet.`}
          </p>}
        </> : <p className="admin-loading" role="status">Loading…</p>}
    </Panel>
  </li>;
}

/** Overview (S4-P004-011): one live status card per assigned programme and learning centre, instead of links that repeat the menu. */
export function CoordinatorOverview({ client }: { client: CoordinatorClient }) {
  const context = useRead(signal => client.context(undefined, signal), 'context');
  const data = context.data, pairs = data?.assignedScopes ?? [];
  return <>
    <header className="admin-page-heading"><div><h1>Overview</h1></div></header>
    <Panel error={context.error} retry={context.retry} label="overview">{data && (pairs.length === 0
      ? <section className="admin-card"><p className="admin-notice" role="status">You are not assigned to any programme and learning centre yet. Ask a system administrator to assign you in Coordinators.</p></section>
      : data.targetSemesterId == null
        ? <section className="admin-card"><p className="admin-notice" role="status">No current semester is set. Ask a system administrator to set it in Semesters.</p></section>
        : <ul className="coordinator-scope-cards" aria-label="Your programmes">{pairs.map(pair => {
          const scope = { programmeId: pair.programmeId, learningCentreId: pair.learningCentreId, targetSemesterId: data.targetSemesterId! };
          return <ScopeCard key={pair.programmeId + '-' + pair.learningCentreId} client={client} context={data} scope={scope}/>;
        })}</ul>)}
    </Panel>
  </>;
}
