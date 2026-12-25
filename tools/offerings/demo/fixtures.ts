import type { OfferingContext } from '../../../packages/shared/src/offerings/offerings';

/** Fictional review data only. Not a university catalogue or a real student profile. */
export const demoContext: OfferingContext = {
  curriculum: {
    curriculumId: '401',
    name: 'Fictional Computing · Prototype curriculum',
    programmeName: 'Demonstration programme',
  },
  currentSemesterId: '201',
  // The demo is always inside an open selection window with no limits.
  window: { status: 'OPEN', targetSemesterId: '201', selectionOpensAt: null, selectionClosesAt: null, learningCentreName: 'Demonstration centre' },
  subjects: ([
    ['DEMO101', 'Programming foundations', 3, 1],
    ['DEMO102', 'Discrete structures', 3, 2],
    ['DEMO201', 'Data structures & algorithms', 3, 2],
    ['DEMO202', 'Database fundamentals', 3, 3],
    ['DEMO203', 'Computer networks', 3, 1],
    ['DEMO204', 'Human–computer interaction', 3, 3],
    ['DEMO301', 'Software design studio', 4, 'NONE'],
    ['DEMO302', 'Operating systems', 3, 1],
    ['DEMO303', 'Professional communication', 2, 'NONE'],
    ['DEMO304', 'Applied statistics', 3, 'NONE'],
  ] as const).map(([code, name, creditHours, group], index) => ({
    curriculumSubjectId: String(101 + index),
    code, name, creditHours, group,
  })),
  semesters: ['2026/2027', '2027/2028'].flatMap((academicYear, yearIndex) =>
    ([1, 2, 3] as const).map(semesterNo => ({
      semesterId: String(200 + yearIndex * 3 + semesterNo),
      academicYear, semesterNo,
    }))),
};
