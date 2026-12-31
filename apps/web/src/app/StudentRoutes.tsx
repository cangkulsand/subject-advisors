import { useMemo } from 'react';
import { useAuth } from '@clerk/react';
import { AuthGate } from '../features/auth';
import { installedPages } from '../../../../.generated-integration/web';
import type { InstalledStudentPages } from './feature-contracts';
import { StudentShell } from './StudentShell';
import { PathwayPage } from '../features/pathway';
import { ProgressPage } from '../features/p001-sprint2/ProgressPage';
import { CalculatorsPage } from '../features/calculators/CalculatorsPage';
import { GraduationPage } from '../features/graduation/GraduationPage';
import { createGraduationClient } from '../features/graduation/client';
import { PlanningPage } from '../features/planning/PlanningPage';
import { createPlanningClient } from '../features/planning/client';
import { SubjectRequestsPage } from '../features/subject-requests/SubjectRequestsPage';
import { createSubjectRequestsClient } from '../features/subject-requests/client';
import { RecommendationsPage } from '../features/recommendations/RecommendationsPage';
import { createSprint2Client } from '../features/p001-sprint2/client';
import { createAcademicClient } from '../features/profile/client';
import { useAccountApiBase } from '../features/auth/account-context';
export type StudentArea = 'setup' | 'profile' | 'records' | 'offerings' | 'requests' | 'pathway' | 'progress' | 'graduation' | 'plan' | 'recommendations' | 'calculators';
export function StudentAreaContent({ area, pages = installedPages }: { area: StudentArea; pages?: InstalledStudentPages }) {
  const { getToken, userId, sessionId } = useAuth();
  const apiBase = useAccountApiBase();
  const progressApi = useMemo(() => createSprint2Client(getToken, apiBase), [getToken, apiBase]);
  const graduationApi = useMemo(() => createGraduationClient(getToken, apiBase), [getToken, apiBase]);
  const planningApi = useMemo(() => createPlanningClient(getToken, apiBase), [getToken, apiBase]);
  const academicApi = useMemo(() => createAcademicClient(getToken, apiBase), [getToken, apiBase]);
  const requestsApi = useMemo(() => createSubjectRequestsClient(getToken, apiBase), [getToken, apiBase]);
  const Page = area === 'setup' || area === 'profile' ? pages.Profile : area === 'records' ? pages.Records : area === 'offerings' ? pages.Offerings : area === 'progress' || area === 'calculators' || area === 'graduation' || area === 'plan' || area === 'recommendations' || area === 'requests' ? null : PathwayPage;
  const title = area === 'setup' ? 'Academic profile setup' : area === 'profile' ? 'Academic profile' : area === 'records' ? 'Subject records' : area === 'offerings' ? 'Semester offerings' : area === 'requests' ? 'Subject requests' : area === 'progress' ? 'Academic progress' : area === 'calculators' ? 'Student calculators' : area === 'graduation' ? 'Graduation check' : area === 'plan' ? 'Study Plan' : area === 'recommendations' ? 'Subject recommendations' : 'Academic pathway';
  return <StudentShell area={area} title={title} key={[userId, sessionId].join('|')}>
    {area === 'calculators' ? <CalculatorsPage api={academicApi} /> : area === 'progress' ? <ProgressPage key={area} api={progressApi} offerings={academicApi} /> : area === 'graduation' ? <GraduationPage key={area} api={graduationApi} /> : area === 'plan' ? <PlanningPage key={area} api={planningApi} /> : area === 'recommendations' ? <RecommendationsPage key={area} api={planningApi} /> : area === 'requests' ? <SubjectRequestsPage key={area} client={requestsApi} /> : Page ? <Page key={area} getToken={getToken} setup={area === 'setup'} /> : <section className="student-shell-unavailable" role="status">
      <h1>{title}</h1><p>This page is not available yet. Please try again when the service is enabled.</p>
      <p>Your account and saved academic information remain unchanged.</p>
    </section>}
  </StudentShell>;
}
export function StudentRoutes({ area }: { area: StudentArea }) {
  return <AuthGate roles={['STUDENT']} requireProfile={area === 'records' || area === 'offerings' || area === 'requests' || area === 'pathway' || area === 'progress' || area === 'calculators' || area === 'graduation' || area === 'plan' || area === 'recommendations'}><StudentAreaContent area={area} /></AuthGate>;
}
