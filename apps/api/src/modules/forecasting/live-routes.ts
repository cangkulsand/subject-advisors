/**
 * Live coordinator forecast (S3-P004-032). Calculated from the students in the system on every read and never stored:
 * the system-snapshot selection (`buildSystemSnapshot`) and the UC20 engine, without a snapshot or a forecast run.
 */
import { authJson } from '../auth';
import type { ForecastScope, SemesterOption } from '../../../../../packages/shared/src/forecasting/contracts';
import { rank } from '../../../../../packages/shared/src/forecasting/rule-advice/engine';
import type { RuleAdvice } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { runForecastEngine, subjectStudentOutcomes } from '../../../../../packages/shared/src/forecasting/engine';
import type { ForecastEngineInput } from '../../../../../packages/shared/src/forecasting/engine/types';
import type { LiveForecast, LiveSubject, LiveSubjectStudents } from '../../../../../packages/shared/src/forecasting/live';
import type { ForecastingDependencies } from './contracts';
import { offeringAdvice, type AdviceSubject, type OfferingAdvice } from '../../../../../packages/shared/src/forecasting/advice';
import { mergeAdvice, type AdviceAiInput, type AdviceWriterResult } from './ai-advice';
import { ForecastingError } from './errors';
import { methodNotAllowed, onlyParameters, positive } from './http';
import { engineStudentsOf } from './live-input';
import { withContacts } from './runs-routes';
import { buildSystemSnapshot } from './system-snapshot';

export const LIVE_ROUTE = /^forecast-live(?:\/subjects\/([1-9]\d*)\/students|\/(advice))?$/;
type ResolveTarget = (deps: ForecastingDependencies) => Promise<{ target: SemesterOption | null }>;

/** The engine input for the scope's students right now. `null` when the scope has no students (nothing to calculate). */
async function liveEngineRequest(deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget): Promise<{ scope: ForecastScope; targetType: RuleAdvice['targetType']; request: ForecastEngineInput | null }> {
  const programmeId = positive(url.searchParams.get('programmeId'), 'programmeId');
  const learningCentreId = positive(url.searchParams.get('learningCentreId'), 'learningCentreId');
  if (!(await deps.scopes.isScopeAssigned(actor, programmeId, learningCentreId))) throw new ForecastingError('SCOPE_NOT_ASSIGNED');
  const { target } = await resolveTarget(deps);
  if (!target) throw new ForecastingError('TARGET_SEMESTER_UNAVAILABLE');
  const scope: ForecastScope = { programmeId, learningCentreId, targetSemesterId: target.semesterId };
  return loadLiveInput(deps, scope, target);
}

export async function loadLiveInput(deps: ForecastingDependencies, scope: ForecastScope, target: SemesterOption) {
  const { programmeId, learningCentreId } = scope;
  const selection = await deps.repository.systemStudents(programmeId);
  const curriculumIds = [...new Set(selection.students.filter((student) => student.eligible).map((student) => student.curriculumId))].sort((a, b) => a - b);
  if (curriculumIds.length === 0) return { scope, targetType: target.semesterType ?? 'NORMAL', request: null };
  // One catalogue read (review): the engine curricula also give the credit hours the student selection needs.
  const inputs = await deps.runs.catalogueInputs(scope, curriculumIds);
  const built = await buildSystemSnapshot(selection, { programmeId, curricula: inputs.curricula }, learningCentreId, (ids) => deps.scopes.studentLearningCentres(ids), { fingerprint: false });
  if (built.students.length === 0) return { scope, targetType: target.semesterType ?? 'NORMAL', request: null };
  const students = engineStudentsOf(built);
  // The catalogue read is programme-wide. Keep the live table and advice on the same centre's curricula.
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

async function forecast(deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget): Promise<Response> {
  const { scope, request } = await liveEngineRequest(deps, actor, url, resolveTarget);
  const calculatedAt = (deps.now ?? (() => new Date()))().toISOString();
  const subjects: LiveSubject[] = request ? liveSubjectsOf(request) : [];
  const data: LiveForecast = { ...scope, calculatedAt, studentsInScope: request?.snapshot.students.length ?? 0, subjects };
  return authJson({ data });
}

async function subjectStudents(subjectId: number, deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget): Promise<Response> {
  const { request } = await liveEngineRequest(deps, actor, url, resolveTarget);
  const meta = request?.curricula.flatMap((curriculum) => curriculum.subjects).find((subject) => subject.subjectId === subjectId);
  if (!request || !meta) throw new ForecastingError('RUN_SUBJECT_NOT_FOUND');
  const view = subjectStudentOutcomes(request, subjectId);
  const b = view.breakdown;
  const data: LiveSubjectStudents = {
    subjectId, subjectCode: meta.subjectCode, subjectName: meta.subjectName,
    summary: {
      inCurriculum: b.inCurriculum, counted: b.supported, uncertain: b.uncertain, nearGraduation: view.nearGraduationCount,
      notCounted: b.alreadyPassed + b.prerequisiteNotMet + b.notOfferedInSemesterType, breakdown: b, uncertaintyReasonCounts: view.uncertaintyReasonCounts,
    },
    ...await withContacts(view.students, deps),
  };
  return authJson({ data });
}

/**
 * Coordinator AI advice (S4-P004-001): the rules rank the live forecast; the AI writer only words it. Nothing is stored and
 * no student identity leaves the system. Any writer failure still answers 200 with the rules-written notes.
 */
async function advice(deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget): Promise<Response> {
  const { scope, request } = await liveEngineRequest(deps, actor, url, resolveTarget);
  const calculatedAt = (deps.now ?? (() => new Date()))().toISOString();
  if (!request) {
    const data: OfferingAdvice = { ...scope, calculatedAt, ranking: { subjects: [], counts: { NEAR_GRADUATION: 0, FILLS_CLASS: 0, COULD_WAIT: 0 } },
      summary: 'No students in this scope yet.', summaryAi: false, notes: {}, ai: { status: 'UNAVAILABLE', reason: 'NO_STUDENTS' } };
    return authJson({ data });
  }
  const statuses = new Map((await deps.decisions.get(scope)).map((row) => [row.subjectId, row.status]));
  const ranking = offeringAdvice(liveSubjectsOf(request), request.capacityRules, scope.learningCentreId, statuses);
  const { target } = await resolveTarget(deps);
  const programme = (await deps.scopes.listScopes(actor)).find((option) => option.programme.programmeId === scope.programmeId)?.programme;
  const input: AdviceAiInput = {
    programmeCode: programme?.programmeCode ?? String(scope.programmeId),
    semesterLabel: target ? `${target.academicYear} – Semester ${target.semesterNumber}` : '',
    subjects: ranking.subjects.map((subject) => { const rest: Partial<AdviceSubject> = { ...subject }; delete rest.subjectId; return rest as Omit<AdviceSubject, 'subjectId'>; }),
  };
  const result: AdviceWriterResult = deps.adviceWriter ? await deps.adviceWriter(input) : { ok: false, reason: 'NO_KEY' };
  const merged = mergeAdvice(ranking, result, { semesterLabel: input.semesterLabel });
  const ai: OfferingAdvice['ai'] = result.ok ? { status: 'OK', model: result.model } : { status: 'UNAVAILABLE', reason: result.reason };
  console.info(JSON.stringify({ event: 'offering_advice', actor, programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, ...ai }));
  const data: OfferingAdvice = { ...scope, calculatedAt, ranking, summary: merged.summary, summaryAi: merged.summaryAi, notes: merged.notes, ai };
  return authJson({ data });
}

/** On-demand numbered advice. No decision writes or external provider. */
async function ruleAdvice(deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget) {
  const { scope, targetType, request } = await liveEngineRequest(deps, actor, url, resolveTarget);
  const result = rank(request ? liveSubjectsOf(request) : [], request?.capacityRules ?? [], scope.learningCentreId, targetType, request?.curricula);
  const data: RuleAdvice = { ...scope, targetType, calculatedAt: (deps.now ?? (() => new Date()))().toISOString(), ...result };
  console.info(JSON.stringify({ event: 'offering_rule_advice', programmeId: scope.programmeId, learningCentreId: scope.learningCentreId, subjects: data.subjects.length }));
  return authJson({ data });
}

/** Handles `forecast-live...` routes. The caller already authenticated a COORDINATOR and passes the verified actor. */
export async function handleLiveRoute(route: string, request: Request, url: URL, deps: ForecastingDependencies, actor: string, resolveTarget: ResolveTarget): Promise<Response | null> {
  const match = LIVE_ROUTE.exec(route);
  if (!match) return null;
  const isAdvice = match[2] === 'advice';
  const allowed = isAdvice ? ['GET', 'POST'] : ['GET'];
  if (!allowed.includes(request.method)) return methodNotAllowed(allowed);
  onlyParameters(url, ['programmeId', 'learningCentreId']);
  if (isAdvice && request.method === 'GET') return ruleAdvice(deps, actor, url, resolveTarget);
  if (isAdvice) return await advice(deps, actor, url, resolveTarget);
  return match[1] ? await subjectStudents(Number(match[1]), deps, actor, url, resolveTarget) : await forecast(deps, actor, url, resolveTarget);
}
