import type { GraduationPlan, PlannedSubject, PlanningInput, ScenarioChange, ScenarioChangeKind, SemesterRef } from '../../../../../packages/shared/src/planning/contracts';
import type { PlanAssessment } from '../../../../../packages/shared/src/planning/assessment';
import { normaliseRequirementType as normalise } from '../../../../../packages/shared/src/planning/engine';
import { cleanChanges } from '../../../../../packages/shared/src/planning/placement';
import { fromSaved, type SavedScenario } from '../../../../../packages/shared/src/planning/saved';
import { semesterIndex, semesterLabel, semesterTypeOf } from '../../../../../packages/shared/src/planning/semesters';

export const CHANGE_LABEL: Record<ScenarioChangeKind, string> = {
  POSTPONE: 'Postpone or withdraw', FAIL: 'Fail', WITHDRAW: 'Withdraw', REPLACE: 'Replace with another elective', PLACE: 'Move to another semester',
};

export function withLoads(input: PlanningInput, loads: Record<string, number>): PlanningInput {
  if (Object.keys(loads).length === 0) return input;
  return {
    ...input,
    limits: input.limits.map(limit => {
      const key = `${limit.academicYear}-${limit.semesterNo}`;
      return key in loads ? { ...limit, maxSubjects: Math.min(limit.maxSubjects, loads[key]!) } : limit;
    }),
  };
}

export function planLoadsKey(baselineVersion: string): string {
  return `subject-advisors:planning-loads:${baselineVersion}`;
}

/** Browser-stored "Subjects to take" limits, dropping unknown or out-of-range keys (browser only, never sent to the API). */
export function readStoredLoads(input: PlanningInput): Record<string, number> {
  const validLoads: Record<string, number> = {};
  if (input.baselineVersion === undefined) return validLoads;
  try {
    const stored = JSON.parse(window.localStorage.getItem(planLoadsKey(input.baselineVersion)) ?? '{}') as Record<string, unknown>;
    for (const limit of input.limits) {
      const key = `${limit.academicYear}-${limit.semesterNo}`, item = stored[key];
      if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < limit.maxSubjects) validLoads[key] = item;
    }
  } catch { /* Invalid or unavailable browser storage leaves the default plan unchanged. */ }
  return validLoads;
}

/** Where each subject sits in the shown plan (scenario when given, else baseline), for Pathway annotations. */
export function planAnnotations(baseline: GraduationPlan, scenario: GraduationPlan | null): Record<string, { semester: string; semesterIndex?: number; baselineSemester?: string; changed: boolean }> {
  const placement = (plan: GraduationPlan) => {
    const map = new Map<number, { semester: string; semesterIndex: number }>();
    for (const semester of plan.semesters)
      for (const subject of semester.subjects) if (!subject.failedAttempt) map.set(subject.curriculumSubjectId, { semester: semester.label, semesterIndex: semester.index });
    return map;
  };
  const baselineMap = placement(baseline);
  const shown = scenario ?? baseline;
  const shownMap = placement(shown);
  const annotations: Record<string, { semester: string; semesterIndex?: number; baselineSemester?: string; changed: boolean }> = {};
  for (const [id, place] of shownMap) {
    const base = baselineMap.get(id);
    annotations[String(id)] = { semester: place.semester, semesterIndex: place.semesterIndex, ...(base ? { baselineSemester: base.semester } : {}), changed: scenario !== null && base?.semester !== place.semester };
  }
  if (scenario) {
    const unplanned = new Set(scenario.unplanned.map(subject => subject.curriculumSubjectId));
    for (const [id, base] of baselineMap) {
      if (shownMap.has(id)) continue;
      annotations[String(id)] = { semester: unplanned.has(id) ? "Can't be placed" : 'Not in this plan', baselineSemester: base.semester, changed: true };
    }
  }
  for (const subject of shown.unplanned) {
    const id = subject.curriculumSubjectId;
    if (annotations[String(id)]) continue;
    const base = baselineMap.get(id);
    annotations[String(id)] = { semester: "Can't be placed", ...(base ? { baselineSemester: base.semester } : {}), changed: scenario !== null && baselineMap.has(id) };
  }
  return annotations;
}

/** The shown plan's semester rows in order, for the Pathway "My plan" layout. */
export function planRows(plan: GraduationPlan): { index: number; label: string }[] {
  return plan.semesters.map(semester => ({ index: semester.index, label: semester.label }));
}

export function bumpLoad(input: PlanningInput, loads: Record<string, number>, key: string): Record<string, number> {
  const current = loads[key];
  const limit = input.limits.find(item => `${item.academicYear}-${item.semesterNo}` === key);
  if (current === undefined || !limit || current >= limit.maxSubjects) return loads;
  const next = { ...loads };
  if (current + 1 === limit.maxSubjects) delete next[key];
  else next[key] = current + 1;
  return next;
}

export function planHeadline(plan: GraduationPlan, assessment: PlanAssessment): { finish: string; detail: string; tone: 'ok' | 'warn' | 'done' } {
  if (plan.status === 'DONE') return { finish: 'Nothing left to plan', detail: 'All your remaining subjects are recorded.', tone: 'done' };
  if (plan.status === 'INCOMPLETE') {
    const n = plan.unplanned.length;
    return { finish: "Can't finish yet", detail: `${n} subject${n === 1 ? '' : 's'} can't be placed. See the list below.`, tone: 'warn' };
  }
  if (!assessment.complete) return { finish: "Can't confirm yet", detail: `Your subjects fit by ${plan.completion!.label}, but some graduation requirements can't be checked yet.`, tone: 'warn' };
  const k = plan.completion!.index;
  return {
    finish: plan.completion!.label,
    detail: `${k} semester${k === 1 ? '' : 's'} from now · ${plan.remainingSubjects} subject${plan.remainingSubjects === 1 ? '' : 's'}, ${plan.remainingCredits} credits left`,
    tone: 'ok',
  };
}

export function shortSemester(ref: SemesterRef): string {
  const year = ref.academicYear.replace(/^\d{2}(\d{2})\/\d{2}(\d{2})$/, '$1/$2');
  return `${year} · ${semesterTypeOf(ref.semesterNo) === 'SHORT' ? 'Short' : `S${ref.semesterNo}`}`;
}

export function timelineOf(plan: GraduationPlan): { key: string; label: string; fullLabel: string; subjects: number; credits: number; short: boolean; finish: boolean }[] {
  const semesters = plan.completion ? plan.semesters.slice(0, plan.completion.index) : plan.semesters;
  return semesters.map(semester => ({
    key: `${semester.academicYear}-${semester.semesterNo}`,
    label: shortSemester(semester),
    fullLabel: semester.label,
    subjects: semester.subjects.length,
    credits: semester.credits,
    short: semesterTypeOf(semester.semesterNo) === 'SHORT',
    finish: semester.index === plan.completion?.index,
  }));
}

/** The note shown next to a subject in the plan. */
export function subjectNote(subject: PlannedSubject): string | null {
  if (subject.failedAttempt) return 'Failed · retake';
  if (subject.pinned && (subject.change === 'PLACE' || subject.change === 'REPLACE' || subject.change === null)) return 'Moved';
  if (subject.change === 'FAIL') return 'Retake';
  if (subject.change === 'POSTPONE') return 'Postponed';
  if (subject.change === 'WITHDRAW') return 'Retake';
  if (subject.change === 'REPLACE') return 'Replacement elective';
  if (subject.electiveChoice) return `Elective · ${subject.electiveChoice.needed} of ${subject.electiveChoice.options}`;
  return null;
}

/** "2 semesters later", "1 semester earlier", "Same as initial plan". */
export function differenceText(difference: number | null): string {
  if (difference === null) return 'Cannot compare: one of the plans cannot be completed';
  if (difference === 0) return 'Same as initial plan';
  const n = Math.abs(difference);
  return `${n} semester${n === 1 ? '' : 's'} ${difference > 0 ? 'later' : 'earlier'}`;
}

/** Subjects the student can apply a change to: those the baseline plans (not failed attempts), by code. */
export function changeableSubjects(plan: GraduationPlan): PlannedSubject[] {
  const seen = new Map<number, PlannedSubject>();
  for (const semester of plan.semesters) for (const s of semester.subjects) if (!s.failedAttempt) seen.set(s.curriculumSubjectId, s);
  return [...seen.values()].sort((left, right) => left.subjectCode.localeCompare(right.subjectCode));
}

/** Other options of the same elective group that are not passed and not already in the plan. */
export function replacementOptions(input: PlanningInput, plan: GraduationPlan, subject: PlannedSubject) {
  if (!subject.electiveChoice) return [];
  const planned = new Set(changeableSubjects(plan).map(s => s.curriculumSubjectId));
  const passed = new Set(input.passed);
  return input.subjects
    .filter(s => !s.compulsory && normalise(s.category) === subject.electiveChoice!.requirementType && !passed.has(s.curriculumSubjectId) && !planned.has(s.curriculumSubjectId))
    .sort((left, right) => left.subjectCode.localeCompare(right.subjectCode));
}

/** Plain description of one change, for the list of changes. */
export function describeChange(change: ScenarioChange, input: PlanningInput): string {
  // Subject names, not codes (S3-P004-047).
  const code = (id: number | undefined) => input.subjects.find(s => s.curriculumSubjectId === id)?.subjectName ?? 'subject';
  const where = change.semester ? semesterLabel(change.semester, (semesterIndex(input.start, change.semester) ?? 0) + 1, input.start !== null) : null;
  if (change.kind === 'PLACE') return `${code(change.curriculumSubjectId)} → ${where ?? 'another semester'}`;
  if (change.kind === 'FAIL' && where) return `Fail ${code(change.curriculumSubjectId)}, retaken in ${where}`;
  if (change.kind === 'WITHDRAW' && where) return `Withdraw from ${code(change.curriculumSubjectId)}, taken again in ${where}`;
  if (change.kind === 'REPLACE') return `Replace ${code(change.curriculumSubjectId)} with ${code(change.replacementId)}`;
  if (change.kind === 'POSTPONE') return `Postpone ${code(change.curriculumSubjectId)} one semester`;
  if (change.kind === 'FAIL') return `Fail ${code(change.curriculumSubjectId)}`;
  return `Withdraw from ${code(change.curriculumSubjectId)}`;
}

/** The saved what-if as engine changes, without the ones that no longer apply (S3-P004-010). */
export function restoreChanges(input: PlanningInput, saved: SavedScenario | null): { changes: ScenarioChange[]; dropped: number } {
  if (!saved) return { changes: [], dropped: 0 };
  return cleanChanges(input, fromSaved(input, saved.changes));
}
