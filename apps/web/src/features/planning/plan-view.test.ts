import { describe, expect, it } from 'vitest';
import type { GraduationPlan, PlanningInput } from '../../../../../packages/shared/src/planning/contracts';
import type { PlanAssessment } from '../../../../../packages/shared/src/planning/assessment';
import { planBaseline, planScenario } from '../../../../../packages/shared/src/planning/engine';
import { bumpLoad, changeableSubjects, describeChange, differenceText, planAnnotations, planHeadline, planLoadsKey, planRows, readStoredLoads, replacementOptions, restoreChanges, shortSemester, subjectNote, timelineOf, withLoads } from './plan-view';

const input: PlanningInput = {
  programmeName: 'SE', curriculumVersion: '2024', totalCredits: 9, earnedCredits: 0, passed: [], approvedFirst: null,
  start: { academicYear: '2026/2027', semesterNo: 1 }, limits: [],
  subjects: [
    { curriculumSubjectId: 1, subjectCode: 'SECJ1013', subjectName: 'PT1', creditHours: 3, category: 'Core', compulsory: true, semesterTypes: ['NORMAL'], prerequisites: [] },
    { curriculumSubjectId: 2, subjectCode: 'SECE1013', subjectName: 'E1', creditHours: 3, category: 'Elective E1', compulsory: false, semesterTypes: ['NORMAL'], prerequisites: [] },
    { curriculumSubjectId: 3, subjectCode: 'SECE2013', subjectName: 'E2', creditHours: 3, category: 'Elective E1', compulsory: false, semesterTypes: ['NORMAL'], prerequisites: [] },
  ],
  requirements: [{ requirementType: 'Core', requiredSubjects: 1, requiredCredits: null }, { requirementType: 'Elective E1', requiredSubjects: 1, requiredCredits: null }],
};

describe('plan view helpers', () => {
  const plan = planBaseline(input);
  it('lists changeable subjects and replacement options from the same group', () => {
    expect(changeableSubjects(plan).map(s => s.subjectCode)).toEqual(['SECE1013', 'SECJ1013']);
    const elective = changeableSubjects(plan)[0]!;
    expect(replacementOptions(input, plan, elective).map(s => s.subjectCode)).toEqual(['SECE2013']);
    expect(replacementOptions(input, plan, changeableSubjects(plan)[1]!)).toEqual([]);
  });
  it('words notes, differences and changes', () => {
    expect(subjectNote(changeableSubjects(plan)[0]!)).toBe('Elective · 1 of 2');
    expect(subjectNote(changeableSubjects(plan)[1]!)).toBeNull();
    const failed = planScenario(input, [{ kind: 'FAIL', curriculumSubjectId: 1 }]).semesters[0]!.subjects.find(s => s.failedAttempt)!;
    expect(subjectNote(failed)).toBe('Failed · retake');
    expect([differenceText(0), differenceText(2), differenceText(-1), differenceText(null)]).toEqual(['Same as initial plan', '2 semesters later', '1 semester earlier', 'Cannot compare: one of the plans cannot be completed']);
    expect(describeChange({ kind: 'REPLACE', curriculumSubjectId: 2, replacementId: 3 }, input)).toBe('Replace E1 with E2');
    expect(describeChange({ kind: 'WITHDRAW', curriculumSubjectId: 1 }, input)).toBe('Withdraw from PT1');
    expect(describeChange({ kind: 'POSTPONE', curriculumSubjectId: 1 }, input)).toBe('Postpone PT1 one semester'); // names, not codes (S3-P004-047)
  });
});

describe('semester subject limits', () => {
  const calendar: PlanningInput = {
    ...input,
    start: { academicYear: '2026/2027', semesterNo: 1 },
    limits: [
      { semesterId: 1, academicYear: '2026/2027', semesterNo: 1, maxSubjects: 3, maxCredits: 10 },
      { semesterId: 2, academicYear: '2026/2027', semesterNo: 2, maxSubjects: 3, maxCredits: 10 },
      { semesterId: 3, academicYear: '2026/2027', semesterNo: 3, maxSubjects: 3, maxCredits: 6 },
    ],
  };
  it('returns the same input without loads and caps only configured listed semesters', () => {
    expect(withLoads(calendar, {})).toBe(calendar);
    const adjusted = withLoads(calendar, { '2026/2027-1': 1, '2026/2027-2': 9, '2026/2027-3': 0, '2099/2100-1': 0 });
    expect(adjusted).not.toBe(calendar);
    expect(adjusted.limits.map(limit => limit.maxSubjects)).toEqual([1, 3, 0]);
    expect(calendar.limits.map(limit => limit.maxSubjects)).toEqual([3, 3, 3]);
  });
  it('bumps a limited semester and removes the limit when it reaches the configured maximum', () => {
    expect(bumpLoad(calendar, { '2026/2027-1': 0 }, '2026/2027-1')).toEqual({ '2026/2027-1': 1 });
    expect(bumpLoad(calendar, { '2026/2027-1': 2 }, '2026/2027-1')).toEqual({});
    const loads = { '2026/2027-1': 1 };
    expect(bumpLoad(calendar, loads, '2026/2027-2')).toBe(loads);
  });
  it('pushes subjects later when the first semester is lightened or skipped', () => {
    const limited = planScenario(withLoads(calendar, { '2026/2027-1': 1 }), []);
    expect(limited.semesters[0]!.subjects).toHaveLength(1);
    expect(limited.semesters[1]!.subjects).toHaveLength(1);
    expect(limited.completion?.index).toBe(2);
    const skipped = planScenario(withLoads(calendar, { '2026/2027-1': 0 }), []);
    expect(skipped.semesters[0]!.subjects).toHaveLength(0);
    expect(skipped.semesters[1]!.subjects).toHaveLength(2);
    expect(skipped.completion?.index).toBe(2);
  });
});

describe('pathway plan annotations (S4-P003-002)', () => {
  const calendar: PlanningInput = {
    ...input,
    limits: [
      { semesterId: 1, academicYear: '2026/2027', semesterNo: 1, maxSubjects: 3, maxCredits: 10 },
      { semesterId: 2, academicYear: '2026/2027', semesterNo: 2, maxSubjects: 3, maxCredits: 10 },
      { semesterId: 3, academicYear: '2026/2027', semesterNo: 3, maxSubjects: 3, maxCredits: 6 },
    ],
    baselineVersion: 'test-version',
  };
  it('marks nothing changed without a scenario and carries the semester index', () => {
    const baseline = planBaseline(calendar);
    const notes = planAnnotations(baseline, null);
    expect(Object.values(notes).every(note => note.changed === false)).toBe(true);
    expect(notes['1']).toEqual({ semester: '2026/2027 – Semester 1', semesterIndex: 1, baselineSemester: '2026/2027 – Semester 1', changed: false });
    expect(planRows(baseline)).toEqual([{ index: 1, label: '2026/2027 – Semester 1' }]);
  });
  it('flags a moved subject with its baseline semester and new index', () => {
    const baseline = planBaseline(calendar);
    const scenario = planScenario(calendar, [{ kind: 'PLACE', curriculumSubjectId: 1, semester: { academicYear: '2026/2027', semesterNo: 2 } }]);
    const note = planAnnotations(baseline, scenario)['1']!;
    expect(note.changed).toBe(true);
    expect(note.semester).toBe('2026/2027 – Semester 2');
    expect(note.semesterIndex).toBe(2);
    expect(note.baselineSemester).toBe('2026/2027 – Semester 1');
  });
  it('maps a failed subject to its retake semester, not the failed attempt', () => {
    const baseline = planBaseline(calendar);
    const scenario = planScenario(calendar, [{ kind: 'FAIL', curriculumSubjectId: 1 }]);
    const retake = scenario.semesters.flatMap(semester => semester.subjects.map(subject => ({ subject, semester }))).find(entry => entry.subject.curriculumSubjectId === 1 && !entry.subject.failedAttempt)!;
    const note = planAnnotations(baseline, scenario)['1']!;
    expect(note.semester).toBe(retake.semester.label);
    expect(note.semesterIndex).toBe(retake.semester.index);
  });
  it('marks a replaced-away subject as not in this plan', () => {
    const baseline = planBaseline(calendar);
    const scenario = planScenario(calendar, [{ kind: 'REPLACE', curriculumSubjectId: 2, replacementId: 3 }]);
    const notes = planAnnotations(baseline, scenario);
    expect(notes['2']).toEqual({ semester: 'Not in this plan', baselineSemester: '2026/2027 – Semester 1', changed: true });
    expect(notes['3']!.semesterIndex).toBeDefined();
  });
  it('reads only valid stored semester limits', () => {
    const storage = { getItem: () => JSON.stringify({ '2026/2027-1': 1, '2026/2027-2': 3, '2026/2027-3': -1, '2099/2100-1': 0 }) };
    (globalThis as { window?: unknown }).window = { localStorage: storage };
    try {
      expect(readStoredLoads(calendar)).toEqual({ '2026/2027-1': 1 });
      expect(readStoredLoads({ ...calendar, baselineVersion: undefined })).toEqual({});
    } finally { delete (globalThis as { window?: unknown }).window; }
    expect(planLoadsKey('v1')).toBe('subject-advisors:planning-loads:v1');
  });
});

describe('plan overview helpers (S4-P003-001)', () => {
  const complete = { complete: true, requirements: [], warnings: [] } satisfies PlanAssessment;
  const incomplete = { ...complete, complete: false };
  const planned: GraduationPlan = {
    status: 'PLANNED', remainingSubjects: 3, remainingCredits: 9,
    semesters: [
      { academicYear: '2026/2027', semesterNo: 1, index: 1, semesterType: 'NORMAL', label: '2026/2027 – Semester 1', maxSubjects: 3, maxCredits: 10, subjects: [], credits: 0 },
      { academicYear: '2026/2027', semesterNo: 2, index: 2, semesterType: 'NORMAL', label: '2026/2027 – Semester 2', maxSubjects: 3, maxCredits: 10, subjects: [], credits: 3 },
      { academicYear: '2026/2027', semesterNo: 3, index: 3, semesterType: 'SHORT', label: '2026/2027 – Semester 3 (Short Semester)', maxSubjects: 3, maxCredits: 6, subjects: [], credits: 2 },
      { academicYear: '2027/2028', semesterNo: 1, index: 4, semesterType: 'NORMAL', label: '2027/2028 – Semester 1', maxSubjects: 3, maxCredits: 10, subjects: [], credits: 0 },
    ],
    completion: { academicYear: '2026/2027', semesterNo: 3, index: 3, label: '2026/2027 – Semester 3 (Short Semester)' },
    earliest: null, bottlenecks: [], unplanned: [], assumptions: [],
  };
  it('words all headline branches, including singular and plural unplanned subjects', () => {
    expect(planHeadline({ ...planned, status: 'DONE' }, incomplete)).toEqual({ finish: 'Nothing left to plan', detail: 'All your remaining subjects are recorded.', tone: 'done' });
    expect(planHeadline({ ...planned, status: 'INCOMPLETE', completion: null, unplanned: [{ curriculumSubjectId: 1, subjectCode: 'A', subjectName: 'A', reason: 'x' }] }, complete))
      .toEqual({ finish: "Can't finish yet", detail: "1 subject can't be placed. See the list below.", tone: 'warn' });
    expect(planHeadline({ ...planned, status: 'INCOMPLETE', completion: null, unplanned: [{ curriculumSubjectId: 1, subjectCode: 'A', subjectName: 'A', reason: 'x' }, { curriculumSubjectId: 2, subjectCode: 'B', subjectName: 'B', reason: 'x' }] }, complete).detail)
      .toBe("2 subjects can't be placed. See the list below.");
    expect(planHeadline(planned, incomplete)).toEqual({ finish: "Can't confirm yet", detail: "Your subjects fit by 2026/2027 – Semester 3 (Short Semester), but some graduation requirements can't be checked yet.", tone: 'warn' });
    expect(planHeadline(planned, complete)).toEqual({ finish: '2026/2027 – Semester 3 (Short Semester)', detail: '3 semesters from now · 3 subjects, 9 credits left', tone: 'ok' });
  });
  it('shortens normal and short semester labels', () => {
    expect([1, 2, 3].map(semesterNo => shortSemester({ academicYear: '2026/2027', semesterNo }))).toEqual(['26/27 · S1', '26/27 · S2', '26/27 · Short']);
  });
  it('cuts the timeline at completion and flags the finish semester', () => {
    const timeline = timelineOf(planned);
    expect(timeline.map(item => [item.label, item.finish])).toEqual([['26/27 · S1', false], ['26/27 · S2', false], ['26/27 · Short', true]]);
  });
  it('keeps every semester when completion is null', () => {
    expect(timelineOf({ ...planned, status: 'INCOMPLETE', completion: null }).map(item => item.key)).toEqual(['2026/2027-1', '2026/2027-2', '2026/2027-3', '2027/2028-1']);
  });
});

describe('saved what-if (S3-P004-010)', () => {
  const calendar: PlanningInput = { ...input, limits: [{ semesterId: 7, academicYear: '2026/2027', semesterNo: 2, maxSubjects: 3, maxCredits: 10 }] };
  it('describes a move and a moved retake', () => {
    expect(describeChange({ kind: 'PLACE', curriculumSubjectId: 1, semester: { academicYear: '2026/2027', semesterNo: 2 } }, calendar)).toBe('PT1 → 2026/2027 – Semester 2');
    expect(describeChange({ kind: 'FAIL', curriculumSubjectId: 1, semester: { academicYear: '2026/2027', semesterNo: 2 } }, calendar)).toBe('Fail PT1, retaken in 2026/2027 – Semester 2');
  });
  it('notes a subject the student placed', () => {
    const plan = planScenario(calendar, [{ kind: 'PLACE', curriculumSubjectId: 1, semester: { academicYear: '2026/2027', semesterNo: 2 } }]);
    const placed = plan.semesters.flatMap(s => s.subjects).find(s => s.subjectCode === 'SECJ1013')!;
    expect(subjectNote(placed)).toBe('Moved');
  });
  it('restores saved changes and drops the ones that no longer apply', () => {
    expect(restoreChanges(calendar, null)).toEqual({ changes: [], dropped: 0 });
    expect(restoreChanges(calendar, { savedAt: 'x', changes: [{ kind: 'POSTPONE', curriculumSubjectId: 999 }, { kind: 'PLACE', curriculumSubjectId: 1, semesterId: 7 }] }))
      .toEqual({ changes: [{ kind: 'PLACE', curriculumSubjectId: 1, semester: { academicYear: '2026/2027', semesterNo: 2 } }], dropped: 1 });
  });
});
