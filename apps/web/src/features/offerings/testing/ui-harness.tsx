/** Browser-test entry point only; never exported by the feature or demo. */
import { createRoot } from 'react-dom/client';
import '../../../app/student-shell.css';
import { OfferingsPage } from '../OfferingsPage';
import { OfferingApiError } from '../client';
import { demoContext } from '../../../../../../tools/offerings/demo/fixtures';
import type { OfferingPageData, OfferingWindow, OfferingsClient } from '../../../../../../packages/shared/src/offerings/offerings';
import { richOfferingFixture } from './rich-fixtures';
import { eligibilityFixture } from './eligibility-fixtures';
import { noneAdvice, readyAdvice, unavailableAdvice } from './advice-fixtures';

const scenario = new URLSearchParams(location.search).get('scenario');
let failSave = scenario === 'rich-save-fail';
let rejectSave = scenario === 'reject-save';
let staleGroupClash = scenario === 'stale-group-clash';
let staleGroupMoved = false;
const saveCalls: Array<{ semesterId: string; curriculumSubjectIds: string[] }> = [];
const adviceCalls: number[] = [];
Object.assign(window, { __offeringSaveCalls: saveCalls, __offeringAdviceCalls: adviceCalls });
/** AI advice (S4-P004-002): only these scenarios offer it; the answer arrives after a short delay. */
const adviceScenario = scenario?.startsWith('advice') || scenario === 'closed';
async function advise() {
  adviceCalls.push(Date.now());
  await new Promise(resolve => setTimeout(resolve, scenario === 'advice-slow' ? 6500 : 400));
  if (scenario === 'advice-retry' && adviceCalls.length === 2) throw new Error('Refresh failed');
  return scenario === 'advice-unavailable' ? unavailableAdvice : scenario === 'advice-none' ? noneAdvice : readyAdvice;
}
const farFuture = '2099-01-01T00:00:00.000Z';
const longAgo = '2020-01-01T00:00:00.000Z';
const openWindow: OfferingWindow = { status: 'OPEN', targetSemesterId: '201', selectionOpensAt: longAgo, selectionClosesAt: '2099-02-01T00:00:00.000Z', learningCentreName: 'Kuala Lumpur' };
/** Selection window and offering-group scenarios (S2-P004-022, S4-P004-027). Anything else is an open window with no dates. */
function windowScenario(page: OfferingPageData): OfferingPageData | null {
  switch (scenario) {
    case 'closing-edit': return {
      ...page, window: { ...openWindow, selectionClosesAt: new Date(Date.now() + 60_000).toISOString() },
      selection: { semesterId: '201', curriculumSubjectIds: ['101'] },
    };
    case 'saved-example': {
      const subjects = [
        ['SECI2143', 'Probability and Statistical Data Analysis', 'Core', 2],
        ['SECJ3032', 'Software Engineering Project I', 'Core', 'NONE'],
        ['SECJ3323', 'Software Design and Architecture', 'Elective E1', 3],
        ['SECJ3104', 'Application Development', 'Core', 1],
        ['SECJ2203', 'Software Engineering', 'Core', 3],
        ['CORE101', 'Fundamentals', 'Core', 1],
        ['CORE102', 'Programming', 'Core', 2],
        ['CORE103', 'Algorithms', 'Core', 3],
        ['CORE104', 'Networks', 'Core', 1],
        ['ELEC101', 'Data science', 'Elective E1', 1],
        ['ELEC201', 'Digital media', 'Elective E2', 2],
        ['ELEC202', 'Robotics', 'Elective E2', 3],
      ] as const;
      const rows = subjects.map(([code, name, subjectCategory, group], index) => ({
        curriculumSubjectId: String(101 + index), subjectId: String(101 + index), code, name,
        creditHours: index === 1 ? 2 : 3, subjectCategory, group,
        prerequisites: { status: 'available' as const, items: index === 1 || index === 2
          ? [{ requiredCurriculumSubjectId: String(103 + index), requirementType: 'MANDATORY' as const }] : [] },
      }));
      return {
        ...page, currentSemesterId: '202', window: { ...openWindow, targetSemesterId: '202' }, limits: { maxSubjects: 3, maxCredits: 12 },
        selection: { semesterId: '202', curriculumSubjectIds: ['101', '102', '103'] },
        subjects: rows, prerequisiteCatalogue: rows,
        academicHistory: { status: 'available', records: rows.filter((_, index) => (index >= 2 && index <= 7) || index === 9)
          .map(({ subjectId, code, name, creditHours }) => ({ subjectId, code, name, creditHours, recognizedCredits: creditHours, status: 'COMPLETED' as const })) },
      };
    }
    case 'open-dates': return { ...page, window: openWindow };
    case 'limits': return { ...page, window: openWindow, limits: { maxSubjects: 2, maxCredits: 6 } };
    case 'groups': return {
      ...page,
      window: openWindow,
      limits: { maxSubjects: 3, maxCredits: 10 },
      subjects: [
        { curriculumSubjectId: '101', code: 'DEMO101', name: 'Programming foundations', creditHours: 3, subjectCategory: 'Core', group: 1 },
        { curriculumSubjectId: '105', code: 'DEMO203', name: 'Computer networks', creditHours: 3, subjectCategory: 'Elective E1', group: 1 },
        { curriculumSubjectId: '102', code: 'DEMO102', name: 'Discrete structures', creditHours: 3, subjectCategory: 'Core', group: 2 },
        { curriculumSubjectId: '103', code: 'DEMO201', name: 'Data structures & algorithms', creditHours: 3, subjectCategory: 'Elective E1', group: 2 },
        { curriculumSubjectId: '104', code: 'DEMO202', name: 'Database fundamentals', creditHours: 3, subjectCategory: 'Core', group: 3 },
        { curriculumSubjectId: '111', code: 'SECJ3032', name: 'Project I', creditHours: 3, subjectCategory: 'Core', group: 'NONE' },
        { curriculumSubjectId: '110', code: 'DEMO304', name: 'Applied statistics', creditHours: 3, subjectCategory: 'Elective E2', group: null },
      ],
      selection: { semesterId: '201', curriculumSubjectIds: [] },
    };
    case 'group-clash': return {
      ...page,
      window: openWindow,
      limits: { maxSubjects: 3, maxCredits: 10 },
      subjects: [
        { curriculumSubjectId: '101', code: 'DEMO101', name: 'Programming foundations', creditHours: 3, subjectCategory: 'Core', group: 1 },
        { curriculumSubjectId: '102', code: 'DEMO102', name: 'Discrete structures', creditHours: 3, subjectCategory: 'Elective E1', group: 1 },
        { curriculumSubjectId: '103', code: 'DEMO201', name: 'Data structures & algorithms', creditHours: 3, subjectCategory: 'Core', group: 2 },
        { curriculumSubjectId: '104', code: 'DEMO202', name: 'Database fundamentals', creditHours: 3, subjectCategory: 'Core', group: 3 },
      ],
      selection: { semesterId: '201', curriculumSubjectIds: ['101', '102'] },
    };
    case 'group-not-set-saved': return {
      ...page,
      window: openWindow,
      limits: { maxSubjects: 3, maxCredits: 10 },
      subjects: [
        { curriculumSubjectId: '101', code: 'DEMO101', name: 'Programming foundations', creditHours: 3, subjectCategory: 'Core', group: 1 },
        { curriculumSubjectId: '110', code: 'DEMO304', name: 'Applied statistics', creditHours: 3, subjectCategory: 'Elective E2', group: null },
      ],
      selection: { semesterId: '201', curriculumSubjectIds: ['110'] },
    };
    case 'stale-group-clash': return {
      ...page,
      window: openWindow,
      limits: { maxSubjects: 3, maxCredits: 10 },
      subjects: [
        { curriculumSubjectId: '101', code: 'DEMO101', name: 'Programming foundations', creditHours: 3, subjectCategory: 'Core', group: 1 },
        { curriculumSubjectId: '103', code: 'DEMO201', name: 'Data structures & algorithms', creditHours: 3, subjectCategory: 'Elective E1', group: staleGroupMoved ? 1 : 2 },
        { curriculumSubjectId: '104', code: 'DEMO202', name: 'Database fundamentals', creditHours: 3, subjectCategory: 'Core', group: 3 },
      ],
      selection: { semesterId: '201', curriculumSubjectIds: [] },
    };
    case 'not-open': return { ...page, subjects: [], selection: { semesterId: '201', curriculumSubjectIds: [] }, window: { ...openWindow, status: 'NOT_OPEN', selectionOpensAt: farFuture, selectionClosesAt: null } };
    case 'not-scheduled': return { ...page, subjects: [], selection: { semesterId: '201', curriculumSubjectIds: [] }, window: { ...openWindow, status: 'NOT_SCHEDULED', selectionOpensAt: null, selectionClosesAt: null } };
    case 'no-centre': return { ...page, subjects: [], selection: null, window: { ...openWindow, status: 'NO_LEARNING_CENTRE', learningCentreName: null } };
    case 'no-next': return { ...page, subjects: [], selection: null, window: { status: 'NO_NEXT_SEMESTER', targetSemesterId: null, selectionOpensAt: null, selectionClosesAt: null, learningCentreName: 'Kuala Lumpur' } };
    case 'closed': return { ...page, window: { ...openWindow, status: 'CLOSED', selectionOpensAt: longAgo, selectionClosesAt: '2020-02-01T00:00:00.000Z' }, selection: { semesterId: '201', curriculumSubjectIds: ['101', '102'] } };
    case 'withdrawn': return { ...page, window: openWindow, withdrawnSubjects: [{ subjectId: '9', code: 'DEMO999', name: 'Withdrawn elective', withdrawnAt: '2026-11-09T10:00:00.000Z' }] };
    default: return null;
  }
}
const client: OfferingsClient = {
  async load(semesterId) {
    if (scenario === 'forbidden') throw new OfferingApiError(403, 'ROLE_DENIED', 'Your account does not have access to offerings.');
    if (scenario === 'profile') throw new OfferingApiError(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile first.');
    if (scenario === 'session') throw new OfferingApiError(401, 'SESSION_REQUIRED', 'Your session has ended.');
    if (scenario === 'loading') await new Promise<void>(() => undefined);
    if (scenario?.startsWith('eligibility')) return eligibilityFixture(scenario);
    if (['rich', 'rich-short', 'rich-save-fail', 'history-unavailable', 'progress', 'zero-progress', 'zero-total', 'over-total', 'missing-total'].includes(scenario ?? '')) {
      let fixture = scenario === 'history-unavailable'
        ? { ...richOfferingFixture, academicHistory: { status: 'unavailable' as const } }
        : richOfferingFixture;
      if (['progress', 'zero-progress', 'zero-total', 'over-total', 'missing-total'].includes(scenario ?? '') && fixture.academicHistory?.status === 'available') {
        const records = (scenario === 'zero-progress' ? [] : fixture.academicHistory.records.filter(record => record.subjectId !== '79')).map(record =>
          record.subjectId === '71' ? { ...record, recognizedCredits: 85 } :
            record.subjectId === '72' ? { ...record, recognizedCredits: 11 } : record);
        const totalCreditRequired = scenario === 'zero-total' ? 0 : scenario === 'over-total' ? 90 : 131;
        fixture = { ...fixture, curriculum: { ...fixture.curriculum, totalCreditRequired }, academicHistory: { status: 'available', records } };
        if (scenario === 'missing-total') {
          const curriculum = { ...fixture.curriculum }; delete curriculum.totalCreditRequired;
          fixture = { ...fixture, curriculum };
        }
      }
      const currentSemesterId = scenario === 'rich-short' ? '203' : '201';
      return { ...fixture, currentSemesterId, selection: fixture.selection?.semesterId === currentSemesterId ? fixture.selection : { semesterId: currentSemesterId, curriculumSubjectIds: [] } };
    }
    const page: OfferingPageData = { ...demoContext, subjects: scenario === 'empty-catalogue' ? [] : demoContext.subjects,
      semesters: scenario === 'empty-semesters' ? [] : demoContext.semesters,
      selection: semesterId ? { semesterId, curriculumSubjectIds: [] } : null };
    return windowScenario(page) ?? page;
  },
  async save(input) {
    if (staleGroupClash) {
      staleGroupClash = false;
      staleGroupMoved = true;
      throw new OfferingApiError(409, 'PICK_GROUP_CLASH', 'Two of your picks are now in the same group.');
    }
    if (rejectSave) { rejectSave = false; throw new OfferingApiError(409, 'OFFERING_NOT_APPROVED', 'A subject you picked is no longer offered. Reload offerings.'); }
    if (scenario === 'eligibility-409') throw new OfferingApiError(409, 'OFFERING_NOT_ELIGIBLE', 'ELIG301 cannot be picked: Needs ELIG100 Foundation requirement.');
    if (failSave) { failSave = false; throw new Error('Simulated save failure.'); }
    saveCalls.push(input);
    return input;
  },
  ...(adviceScenario ? { advise } : {}),
};
createRoot(document.getElementById('root')!).render(<OfferingsPage client={client} demonstration />);
