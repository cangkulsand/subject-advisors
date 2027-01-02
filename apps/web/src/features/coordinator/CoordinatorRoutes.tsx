import { useAuth } from '@clerk/react';
import { AuthGate } from '../auth';
import { useAccountApiBase } from '../auth/account-context';
import { navigateApp, useAppLocation } from '../../app/navigation';
import { StaffNavigationShell, type StaffNavigationGroup } from '../admin/staff-navigation';
import { createCoordinatorClient } from './client';
import { AdviceRulesDialog } from './AdviceRulesPage';
import { SubjectRequestsPage, requestsPath } from './SubjectRequestsPage';
import { ProjectsPage, projectsPath } from './ProjectsPage';
import { readScope, scopeHref } from './coordinator-ui';
import { ForecastsPage } from './ForecastsPage';
import { ImportsPage } from './ImportsPage';
import { OfferingHistoryPage } from './OfferingHistoryPage';
import { CurriculumPage } from '../p001-sprint2/CurriculumPage';
import { CoordinatorOverview } from './CoordinatorOverview';
import { StudentPicksPage } from './StudentPicksPage';
import { createSprint2Client, type Sprint2Client } from '../p001-sprint2/client';
import type { Catalogue } from '../../../../api/src/modules/p001-sprint2/contracts';
import { useEffect, useMemo, useState } from 'react';

const groups: StaffNavigationGroup[] = [
  { label: 'Workspace', links: [{ href: '/coordinator', label: 'Overview', icon: 'overview' }] },
  // Data Imports left the menu (S3-P004-032): the forecast reads live student data. The page stays reachable by its URL for the hidden CSV import.
  // One link per group: single-link groups render as plain menu links with no group heading.
  { label: 'Subjects Offered', links: [{ href: '/coordinator/forecasts', label: 'Subjects Offered', icon: 'forecast' }] },
  { label: 'Projects & Industrial Training', links: [{ href: projectsPath, label: 'Projects & Industrial Training', icon: 'programme' }] },
  { label: 'Subject Requests', links: [{ href: requestsPath, label: 'Subject Requests', icon: 'rules' }] },
  // S4-P004-015: who picked what for the target semester.
  { label: 'Student Registrations', links: [{ href: '/coordinator/student-picks', label: 'Student Registrations', icon: 'picks' }] },
  { label: 'Offering History', links: [{ href: '/coordinator/history', label: 'Offering History', icon: 'history' }] },
  // S3-P004-041: subjects of the curricula in the coordinator's scope.
  { label: 'Curriculum & Subjects', links: [{ href: '/coordinator/curriculum', label: 'Curriculum & Subjects', icon: 'curriculum' }] },
];
// Page titles for the main landmark label; each page renders its own heading and description.
const pages: Record<string, { title: string }> = {
  '/coordinator/imports': { title: 'Data Imports' },
  '/coordinator/forecasts': { title: 'Subjects Offered' },
  [projectsPath]: { title: 'Projects & Industrial Training' },
  [requestsPath]: { title: 'Subject Requests' },
  '/coordinator/student-picks': { title: 'Student Registrations' },
  '/coordinator/history': { title: 'Offering History' },
  '/coordinator/curriculum': { title: 'Curriculum & Subjects' },
};

/** The curriculum editor limited to the coordinator's scope; with nothing in scope it says how to get an assignment. */
function CoordinatorCurriculum({ api }: { api: Sprint2Client }) {
  const [empty, setEmpty] = useState<boolean | null>(null);
  useEffect(() => { const c = new AbortController(); api<Catalogue>('/curricula', { signal: c.signal }).then(v => { if (!c.signal.aborted) setEmpty(!v.curricula.length); }, () => { if (!c.signal.aborted) setEmpty(false); }); return () => c.abort(); }, [api]);
  if (empty === null) return <p role="status" className="admin-loading">Loading curricula…</p>;
  if (empty) return <section className="admin-card"><p className="admin-notice" role="status">You are not assigned to any programme yet. Ask a system administrator to assign you in Coordinators.</p></section>;
  return <CurriculumPage api={api} role="coordinator"/>;
}

function Workspace() {
  const { getToken, userId, sessionId } = useAuth();
  const apiBase = useAccountApiBase();
  const client = useMemo(() => createCoordinatorClient(getToken, apiBase), [getToken, apiBase]);
  const curriculum = useMemo(() => createSprint2Client(getToken, apiBase), [getToken, apiBase]);
  const location = new URL(useAppLocation(), window.location.origin);
  const requested = location.pathname.replace(/\/$/, '') || '/coordinator';
  // Old bookmarks open the same dialog over Subjects Offered.
  const rulesBookmark = requested === '/coordinator/advice-rules';
  const path = rulesBookmark ? '/coordinator/forecasts' : requested;
  const page = pages[path];
  const { programmeId, learningCentreId } = readScope(location.search);
  const navigation = programmeId && learningCentreId ? groups.map(group => ({
    ...group, links: group.links.map(link => [projectsPath, requestsPath, '/coordinator/forecasts', '/coordinator/student-picks'].includes(link.href)
      ? { ...link, href: scopeHref(link.href, { programmeId, learningCentreId }) } : link),
  })) : groups;
  const title = page?.title ?? (path === '/coordinator' ? 'Overview' : 'Page not found');
  return <StaffNavigationShell path={path} title={title} workspace="Coordinator" accountLabel="Coordinator" home="/coordinator" navLabel="Coordinator navigation" groups={navigation} variant="coordinator">
    <div key={[userId, sessionId, path].join('|')}>{path === '/coordinator' ? <CoordinatorOverview client={client}/> : path === '/coordinator/imports' ? <ImportsPage client={client} search={location.search}/> : path === '/coordinator/forecasts' ? <ForecastsPage client={client} search={location.search}/> : path === projectsPath ? <ProjectsPage client={client} search={location.search}/> : path === requestsPath ? <SubjectRequestsPage client={client} search={location.search}/> : path === '/coordinator/student-picks' ? <StudentPicksPage client={client} search={location.search}/> : path === '/coordinator/history' ? <OfferingHistoryPage client={client}/> : path === '/coordinator/curriculum' ? <CoordinatorCurriculum api={curriculum}/> : <section className="admin-card"><h1>Page not found</h1><p>Choose a page from the coordinator menu.</p></section>}</div>
    {rulesBookmark && <AdviceRulesDialog highlight={location.hash.slice('#rule-'.length)}
      onClose={() => navigateApp(path + location.search, { replace: true })}/>}
  </StaffNavigationShell>;
}

export function CoordinatorRoutes() { return <AuthGate roles={['COORDINATOR']}><Workspace/></AuthGate>; }
