/** Fictional AI advice answers for the offerings tests (S4-P004-002). Subject ids match tools/offerings/demo/fixtures. */
import type { OfferingsAdvice } from '../../../../../../packages/shared/src/recommendations/offerings-advice';

const subject = (id: number, code: string, name: string, reasons: string[], group?: number | 'NONE') =>
  ({ curriculumSubjectId: id, subjectCode: code, subjectName: name, creditHours: 3, compulsory: true, reasons, ...(group === undefined ? {} : { group }) });
const completion = (label: string, index: number) => ({ academicYear: '2027/2028', semesterNo: 2, index, label });

export const readyAdvice: OfferingsAdvice = {
  targetSemesterId: '201', calculatedAt: '2026-12-01T00:00:00.000Z', status: 'READY',
  semester: { label: '2026/2027 – Semester 1', semesterType: 'NORMAL', maxSubjects: 3, maxCredits: 9 },
  best: {
    subjects: [
      subject(101, 'DEMO101', 'Programming foundations', ['Unlocks 2 later subjects', 'Compulsory'], 1),
      subject(102, 'DEMO102', 'Discrete structures', ['Compulsory'], 2),
      subject(104, 'DEMO202', 'Database fundamentals', ['Compulsory'], 3),
    ],
    credits: 9, completion: completion('2027/2028 – Semester 2', 4), differenceFromBest: 0,
  },
  alternatives: [
    { subjects: [subject(101, 'DEMO101', 'Programming foundations', ['Compulsory'], 1), subject(102, 'DEMO102', 'Discrete structures', ['Compulsory'], 2)],
      credits: 6, completion: completion('2028/2029 – Semester 1', 5), differenceFromBest: 1 },
  ],
  warnings: [{ curriculumSubjectId: 101, subjectCode: 'DEMO101', subjectName: 'Programming foundations',
    message: 'If you do not take DEMO101 in 2026/2027 – Semester 1, your earliest completion moves from 2027/2028 – Semester 2 to 2028/2029 – Semester 1. This assumes later semesters offer every subject.', semestersLater: 2, laterFinish: '2028/2029 – Semester 1' }],
  alsoPossible: [{ curriculumSubjectId: '105', subjectCode: 'DEMO203', subjectName: 'Computer networks' }],
  summary: 'Take Programming foundations, Discrete structures and Database fundamentals to finish soonest.', summaryAi: true,
  notes: {
    DEMO101: { text: 'It opens the way to later programming subjects.', ai: true },
    DEMO102: { text: 'Compulsory.', ai: false },
    DEMO202: { text: 'A compulsory core subject you can take now.', ai: true },
  },
  ai: { status: 'OK', model: 'anthropic/claude-haiku-5.5' },
};

export const unavailableAdvice: OfferingsAdvice = {
  ...readyAdvice, summary: 'Take these 3 subjects (9 credits) to finish by 2027/2028 – Semester 2.', summaryAi: false,
  notes: { DEMO101: { text: 'Unlocks 2 later subjects.', ai: false }, DEMO102: { text: 'Compulsory.', ai: false }, DEMO202: { text: 'Compulsory.', ai: false } },
  ai: { status: 'UNAVAILABLE', reason: 'NO_CREDIT' },
};

export const noneAdvice: OfferingsAdvice = {
  ...readyAdvice, status: 'NO_ELIGIBLE', best: null, alternatives: [], warnings: [], alsoPossible: [],
  summary: 'No approved subjects to advise on yet.', summaryAi: false, notes: {}, ai: { status: 'UNAVAILABLE', reason: 'NOT_NEEDED' },
};
