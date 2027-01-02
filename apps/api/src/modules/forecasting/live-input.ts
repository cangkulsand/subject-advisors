/**
 * Live forecast input (S3-P004-032): the system-student selection of `buildSystemSnapshot`, turned into engine students in memory.
 * Nothing is stored; the same rules as a system snapshot apply (records count as COMPLETE history, no records = UNKNOWN).
 */
import { buildSystemSnapshot } from './system-snapshot';
import type { ForecastingDependencies } from './contracts';
import type { ForecastScope, SemesterOption } from '../../../../../packages/shared/src/forecasting/contracts';
import type { LiveSubject } from '../../../../../packages/shared/src/forecasting/live';
import { runForecastEngine } from '../../../../../packages/shared/src/forecasting/engine';
import type { EngineRecord, EngineStudent, ForecastEngineInput } from '../../../../../packages/shared/src/forecasting/engine/types';
import type { BuiltSystemSnapshot } from './system-snapshot';

export function engineStudentsOf(built: BuiltSystemSnapshot): EngineStudent[] {
  const recordsByStudent = new Map<string, EngineRecord[]>();
  for (const record of built.records) {
    const list = recordsByStudent.get(record.externalReference) ?? [];
    list.push({ subjectId: record.subjectId, status: record.subjectStatus as EngineRecord['status'], semesterId: record.semesterId, recognizedCredits: record.recognizedCredits });
    recordsByStudent.set(record.externalReference, list);
  }
  return built.students.map((student) => ({
    externalReference: student.externalReference, studentName: student.studentName, curriculumId: student.curriculumId,
    cohortStatus: student.cohortStatus, historyCompleteness: student.historyCompleteness, records: recordsByStudent.get(student.externalReference) ?? [],
  }));
}

export async function loadLiveInput(deps: ForecastingDependencies, scope: ForecastScope, target: SemesterOption, requestedSubjectId?: number) {
  const { programmeId, learningCentreId } = scope;
  const selection = await deps.repository.liveStudents(scope, requestedSubjectId);
  const curriculumIds = [...new Set(selection.students.filter((student) => student.eligible).map((student) => student.curriculumId))].sort((a, b) => a - b);
  if (curriculumIds.length === 0) return { scope, targetType: target.semesterType ?? 'NORMAL', request: null };
  // One catalogue read (review): the engine curricula also give the credit hours the student selection needs.
  const inputs = await deps.runs.catalogueInputs(scope, curriculumIds);
  const built = await buildSystemSnapshot(selection, { programmeId, curricula: inputs.curricula }, learningCentreId, (ids) => deps.scopes.studentLearningCentres(ids), { fingerprint: false });
  if (built.students.length === 0) return { scope, targetType: target.semesterType ?? 'NORMAL', request: null };
  const students = engineStudentsOf(built);
  // Keep only curricula represented after the current centre membership recheck.
  const represented = new Set(students.map(s => s.curriculumId));
  const curricula = inputs.curricula.filter(c => represented.has(c.curriculumId));
  return { scope, targetType: inputs.target.semesterType, request: { scope, target: inputs.target, curricula, capacityRules: inputs.capacityRules, snapshot: { students, rejectedRowsByStudent: {} } } };
}

/** The live forecast subjects for an engine request (shared by the forecast and the advice). */
export function liveSubjectsOf(request: ForecastEngineInput): LiveSubject[] {
  const credits = new Map(request.curricula.flatMap((curriculum) => curriculum.subjects).map((subject) => [subject.subjectId, subject.creditHours]));
  // Prefer the programme's latest active curriculum when resolving a subject's category (S4-P004-027).
  const orderedCurricula = [...request.curricula].sort((left, right) => {
    const leftActive = (left.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE' ? 1 : 0;
    const rightActive = (right.status ?? 'ACTIVE').toUpperCase() === 'ACTIVE' ? 1 : 0;
    if (leftActive !== rightActive) return rightActive - leftActive;
    const leftYear = left.effectiveYear ?? -1;
    const rightYear = right.effectiveYear ?? -1;
    if (leftYear !== rightYear) return rightYear - leftYear;
    return right.curriculumId - left.curriculumId;
  });
  const categories = new Map<number, string | null>();
  const scheduledClass = new Map<number, boolean>();
  for (const curriculum of orderedCurricula) {
    for (const subject of curriculum.subjects) {
      if (subject.subjectCategory !== undefined && !categories.has(subject.subjectId)) {
        categories.set(subject.subjectId, subject.subjectCategory);
      }
      if (subject.hasScheduledClass !== undefined && !scheduledClass.has(subject.subjectId)) {
        scheduledClass.set(subject.subjectId, subject.hasScheduledClass);
      }
    }
  }
  return runForecastEngine(request).demands.map((demand) => ({
    subjectId: demand.subjectId, subjectCode: demand.subjectCode, subjectName: demand.subjectName, creditHours: credits.get(demand.subjectId) ?? 0, classType: demand.classType,
    ...(categories.has(demand.subjectId) ? { subjectCategory: categories.get(demand.subjectId) ?? null } : {}),
    ...(scheduledClass.has(demand.subjectId) ? { hasScheduledClass: scheduledClass.get(demand.subjectId)! } : {}),
    excluded: demand.excluded, semesterTypeExcluded: demand.semesterTypeExcluded, supportedEligibleCount: demand.supportedDemand, uncertainStudentCount: demand.uncertainCount,
    nearGraduationCount: demand.nearGraduationCount, breakdown: demand.breakdown,
  }));
}
