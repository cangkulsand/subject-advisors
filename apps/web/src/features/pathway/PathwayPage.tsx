import { useEffect, useMemo, useState, type ComponentType } from 'react';
import type { StudentPageProps } from '../../app/feature-contracts';
import { AppLink } from '../../app/navigation';
import type { PathwayGraph, PathwaySubjectNode } from './contracts';
import { PathwayApiError, loadPathwayGraph } from './client';
import { DEMO_PATHWAY_GRAPH } from './demo';
import { Legend, TalentTree } from './TalentTree';
import { useAccountApiBase } from '../auth/account-context';
import { createPlanningClient } from '../planning/client';
import { planBaseline, planScenario } from '../../../../../packages/shared/src/planning/engine';
import { planAnnotations, planRows, readStoredLoads, restoreChanges, withLoads } from '../planning/plan-view';
import '../../app/typography.css';
import './pathway.css';

type ViewMode = 'graph' | 'list';
type GraphLayout = 'map' | 'plan';
type PlanAnnotation = { semester: string; semesterIndex?: number; baselineSemester?: string; changed: boolean };

const SATISFIED = new Set(['COMPLETED', 'EXEMPTED']);

export const PathwayPage: ComponentType<StudentPageProps> = ({ getToken }) => {
  const [graph, setGraph] = useState<PathwayGraph | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<ViewMode>('graph');
  const [layout, setLayout] = useState<GraphLayout>('map');
  const [showDemo, setShowDemo] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [planSync, setPlanSync] = useState<{ annotations: Record<string, PlanAnnotation>; semesters: { index: number; label: string }[] } | null>(null);
  const apiBase = useAccountApiBase();
  const planningApi = useMemo(() => createPlanningClient(getToken, apiBase), [getToken, apiBase]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError(null);
    loadPathwayGraph(getToken, '', controller.signal).then(
      value => { if (active) { setGraph(value); setLoading(false); } },
      reason => { if (active) { setError(reason instanceof Error ? reason : new Error('Academic pathway is unavailable.')); setLoading(false); } },
    );
    return () => { active = false; controller.abort(); };
  }, [getToken, attempt]);

  // The Study Plan only annotates; the graph renders without it when the plan cannot be read (S4-P003-002).
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setPlanSync(null);
    Promise.all([planningApi.load(controller.signal), planningApi.loadScenario(controller.signal)]).then(([value, saved]) => {
      if (!active) return;
      try {
        const { changes } = restoreChanges(value, saved);
        const loads = readStoredLoads(value);
        const baseline = planBaseline(value);
        const planned = withLoads(value, loads);
        const scenario = changes.length > 0 || Object.keys(loads).length > 0 ? planScenario(planned, changes) : null;
        if (active) setPlanSync({ annotations: planAnnotations(baseline, scenario), semesters: planRows(scenario ?? baseline) });
      } catch { /* Advisory only: an engine or version failure still leaves the plain graph. */ }
    }).catch(() => { /* Advisory only. */ });
    return () => { active = false; controller.abort(); };
  }, [planningApi, attempt]);

  const displayed = showDemo ? DEMO_PATHWAY_GRAPH : graph;
  // Subjects already completed or exempted don't belong to a future plan, so a stale or disagreeing plan never annotates them.
  const annotations = useMemo(() => {
    if (showDemo || !planSync || !displayed) return undefined;
    const filtered: Record<string, PlanAnnotation> = {};
    for (const node of displayed.nodes) {
      const note = planSync.annotations[node.id];
      if (note && !SATISFIED.has(node.status)) filtered[node.id] = note;
    }
    return filtered;
  }, [showDemo, planSync, displayed]);
  const planChanged = Object.values(annotations ?? {}).some(note => note.changed);

  // "My plan" semester rows: a Done row for completed prerequisites, one row per used plan
  // semester (empty ones in between stay visible), then a Can't-be-placed row.
  const planLayout = useMemo(() => {
    if (!annotations || !displayed || !planSync) return null;
    const placedRows = new Map<string, number>();
    const cantPlace = new Set<string>();
    for (const node of displayed.nodes) {
      const note = annotations[node.id];
      if (!note) continue;
      if (note.semesterIndex !== undefined) placedRows.set(node.id, note.semesterIndex);
      else if (note.semester === "Can't be placed") cantPlace.add(node.id);
    }
    const done = displayed.nodes.filter(node => SATISFIED.has(node.status)
      && displayed.edges.some(edge => edge.source === node.id && placedRows.has(edge.target)));
    const offset = done.length > 0 ? 1 : 0;
    const rows: { label: string; empty: boolean }[] = [];
    const rowOf = new Map<string, number>();
    if (done.length > 0) {
      rows.push({ label: 'Done', empty: false });
      for (const node of done) rowOf.set(node.id, 0);
    }
    if (placedRows.size > 0) {
      const used = [...placedRows.values()];
      const first = Math.min(...used), last = Math.max(...used);
      const byIndex = new Map(planSync.semesters.map(row => [row.index, row.label]));
      for (let index = first; index <= last; index++) rows.push({ label: byIndex.get(index) ?? `Semester ${index}`, empty: true });
      for (const [id, index] of placedRows) {
        const row = offset + index - first;
        rowOf.set(id, row);
        rows[row]!.empty = false;
      }
    }
    if (cantPlace.size > 0) {
      for (const id of cantPlace) rowOf.set(id, rows.length);
      rows.push({ label: "Can't be placed yet", empty: false });
    }
    if (rowOf.size === 0) return null;
    const notShown = {
      done: displayed.nodes.filter(node => SATISFIED.has(node.status) && !rowOf.has(node.id)).length,
      unplanned: displayed.nodes.filter(node => !SATISFIED.has(node.status) && !rowOf.has(node.id)).length,
    };
    return { rowOf, rows, notShown };
  }, [annotations, displayed, planSync]);

  if (loading && !showDemo) return <section className="pathway-page" role="status"><h1>Academic pathway</h1><p>Loading your curriculum map…</p></section>;

  if (error && !showDemo) {
    return (
      <section className="pathway-page">
        <h1>Academic pathway</h1>
        <p role="alert">{error instanceof PathwayApiError ? error.message : 'Unable to load your academic pathway. Please retry.'}</p>
        <div className="pathway-actions">
          <button type="button" onClick={() => setAttempt(n => n + 1)}>Retry</button>
          <button type="button" onClick={() => setShowDemo(true)}>Preview demo</button>
        </div>
        <p className="pathway-note">Advisory roadmap — future offerings and graduation dates are not guaranteed.</p>
      </section>
    );
  }

  if (!displayed) {
    return (
      <section className="pathway-page">
        <h1>Academic pathway</h1>
        <p role="status">Your curriculum map is not available yet.</p>
        <p className="pathway-note">Advisory roadmap — future offerings and graduation dates are not guaranteed.</p>
      </section>
    );
  }

  const notShownParts = [
    planLayout && planLayout.notShown.done > 0 ? `${planLayout.notShown.done} other completed subject${planLayout.notShown.done === 1 ? '' : 's'}` : null,
    planLayout && planLayout.notShown.unplanned > 0 ? `${planLayout.notShown.unplanned} subject${planLayout.notShown.unplanned === 1 ? '' : 's'} not in your plan (for example electives you haven't chosen)` : null,
  ].filter(Boolean).join(', ');

  return (
    <section className="pathway-page">
      <header className="pathway-header">
        <div>
          <h1>Academic pathway</h1>
          <p className="pathway-subtitle">{displayed.programmeName}</p>
        </div>
        <div className="pathway-actions">
          {view === 'graph' && !showDemo && annotations !== undefined && (
            <div className="pathway-layout" role="group" aria-label="Graph layout">
              <button type="button" aria-pressed={layout === 'map'} onClick={() => setLayout('map')}>Curriculum map</button>
              <button type="button" aria-pressed={layout === 'plan'} onClick={() => setLayout('plan')} disabled={!planLayout}>My plan</button>
            </div>
          )}
          <button type="button" onClick={() => setView(view === 'graph' ? 'list' : 'graph')}>
            {view === 'graph' ? 'Switch to list view' : 'Switch to graph view'}
          </button>
          <button type="button" aria-pressed={showDemo} onClick={() => setShowDemo(value => !value)}>
            {showDemo ? 'Show my real pathway' : 'Preview demo'}
          </button>
        </div>
      </header>

      {displayed.demo && (
        <p className="pathway-demo-banner" role="note">
          Demo data
        </p>
      )}

      {planChanged ? (
        <p className="pathway-plan-note" role="note">
          Showing your Study Plan changes. <AppLink href="/student/plan">Open Study Plan</AppLink>
        </p>
      ) : layout === 'plan' && view === 'graph' && !showDemo && (
        <p className="pathway-plan-note" role="note">Your suggested Study Plan, by semester.</p>
      )}

      {displayed.nodes.length === 0 ? (
        <section className="pathway-empty">
          <h2>No subjects yet</h2>
          <p><AppLink href="/student/records">Add records</AppLink></p>
        </section>
      ) : view === 'graph' ? (
        <>
          <TalentTree
            key={`${displayed.demo}-${displayed.curriculumId}-${displayed.curriculumVersion}-${layout}`}
            graph={displayed}
            annotations={annotations}
            plan={layout === 'plan' && planLayout ? { rowOf: planLayout.rowOf, rows: planLayout.rows } : undefined}
          />
          {layout === 'plan' && planLayout && notShownParts && (
            <p className="pathway-note">Not shown: {notShownParts}. Switch to Curriculum map to see everything.</p>
          )}
        </>
      ) : (
        <PathwayList graph={displayed} annotations={annotations} />
      )}

      <p className="student-footnote">From your saved records{annotations && Object.keys(annotations).length > 0 ? ' and Study Plan' : ''}. Not official.</p>
    </section>
  );
};

function PathwayList({ graph, annotations }: { graph: PathwayGraph; annotations?: Record<string, PlanAnnotation> }) {
  const byId = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph.nodes]);
  return (
    <div className="pathway-list">
      <Legend />
      <ol aria-label="Curriculum subjects">
        {graph.nodes.map(node => {
          const note = annotations?.[node.id];
          return (
          <li key={node.id} className={`pathway-list-item pathway-status-${node.status.toLowerCase()}`}>
            <div className="pathway-list-item-head">
              <strong>{node.subjectCode}</strong>
              <span>{node.creditHours} credits{node.isCompulsory ? ' · compulsory' : ''}</span>
            </div>
            <div>{node.subjectName}</div>
            <div className="pathway-list-item-status">{statusLabel(node)}</div>
            {note && <p className="pathway-list-plan">In this plan: {note.semester}
              {note.changed && note.baselineSemester !== undefined && ` (was ${note.baselineSemester})`}
              {note.changed && <span className="pathway-changed-badge">Changed in your plan</span>}</p>}
            {node.prerequisiteSummary && <p><strong>Note:</strong> {node.prerequisiteSummary}</p>}
            <PrerequisiteSummary node={node} graph={graph} byId={byId} />
          </li>
        );})}
      </ol>
    </div>
  );
}

function PrerequisiteSummary({ node, graph, byId }: { node: PathwaySubjectNode; graph: PathwayGraph; byId: Map<string, PathwaySubjectNode> }) {
  const incoming = graph.edges.filter(edge => edge.target === node.id);
  if (!incoming.length) return null;
  return (
    <ul className="pathway-list-prereqs" aria-label="Prerequisites">
      {incoming.map(edge => {
        const source = byId.get(edge.source);
        return (
          <li key={edge.id}>
            {edge.requirementType === 'COREQUISITE' ? 'Corequisite' : edge.requirementType === 'RECOMMENDED' ? 'Recommended prior knowledge' : 'Mandatory prerequisite'}: {source ? `${source.subjectCode} ${source.subjectName}` : edge.source}
          </li>
        );
      })}
    </ul>
  );
}

function statusLabel(node: PathwaySubjectNode): string {
  const labels: Record<string, string> = {
    COMPLETED: 'Completed', EXEMPTED: 'Exempted', IN_PROGRESS: 'In progress', ELIGIBLE: 'Eligible',
    LOCKED: 'Locked', RECOMMENDED: 'Recommended', REMAINING: 'Remaining', UNKNOWN: 'Not calculated',
  };
  return labels[node.status] ?? node.status;
}
