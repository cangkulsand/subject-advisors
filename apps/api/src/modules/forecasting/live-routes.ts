/**
 * Live coordinator forecast (S3-P004-032). Calculated from the students in the system on every read and never stored:
 * the system-snapshot selection (`buildSystemSnapshot`) and the UC20 engine, without a snapshot or a forecast run.
 */
import { authJson } from '../auth';
import type { ForecastScope, SemesterOption } from '../../../../../packages/shared/src/forecasting/contracts';
import { rank } from '../../../../../packages/shared/src/forecasting/rule-advice/engine';
import type { RuleAdvice } from '../../../../../packages/shared/src/forecasting/rule-advice/catalogue';
import { subjectStudentOutcomes } from '../../../../../packages/shared/src/forecasting/engine';
import type { LiveForecast, LiveSubject, LiveSubjectStudents } from '../../../../../packages/shared/src/forecasting/live';
import type { ForecastingDependencies } from './contracts';
import { offeringAdvice, type AdviceSubject, type OfferingAdvice } from '../../../../../packages/shared/src/forecasting/advice';
import { mergeAdvice, type AdviceAiInput, type AdviceWriterResult } from './ai-advice';
import { ForecastingError } from './errors';
import { bad, methodNotAllowed, onlyParameters, positive } from './http';
import { loadLiveInput, liveSubjectsOf } from './live-input';
import { withContacts } from './runs-routes';
import { smartGroups } from './smart-groups';
import { resolveSemesterWindow } from './semester-window';

export const LIVE_ROUTE = /^forecast-live(?:\/subjects\/([1-9]\d*)\/students|\/(advice))?$/;
type ResolveTarget = (deps: ForecastingDependencies) => Promise<{ target: SemesterOption | null }>;

/** The engine input for the scope's students right now. `null` when the scope has no students (nothing to calculate). */
async function liveEngineRequest(deps: ForecastingDependencies, actor: string, url: URL, resolveTarget: ResolveTarget) {
  const assigned = await assignedScope(deps, actor, url);
  const { target } = await resolveTarget(deps);
  if (!target) throw new ForecastingError('TARGET_SEMESTER_UNAVAILABLE');
  return loadLiveInput(deps, { ...assigned, targetSemesterId: target.semesterId }, target);
}

async function assignedScope(deps: ForecastingDependencies, actor: string, url: URL) {
  const programmeId = positive(url.searchParams.get('programmeId'), 'programmeId');
  const learningCentreId = positive(url.searchParams.get('learningCentreId'), 'learningCentreId');
  if (!(await deps.scopes.isScopeAssigned(actor, programmeId, learningCentreId))) throw new ForecastingError('SCOPE_NOT_ASSIGNED');
  return { programmeId, learningCentreId };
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
  const ranking = offeringAdvice(liveSubjectsOf(request).filter(s => s.hasScheduledClass !== false), request.capacityRules, scope.learningCentreId, statuses);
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
  if (url.searchParams.has('includeGroups')) {
    if (url.searchParams.get('includeGroups') !== '1') return bad('Invalid includeGroups value.');
    const assigned = await assignedScope(deps, actor, url);
    const window = await resolveSemesterWindow(deps, 'NEXT');
    const scope: ForecastScope = { ...assigned, targetSemesterId: window.semester.semesterId };
    return smartGroups(deps, actor, scope, { scope, subjectIds: [], pins: [] }, false, window);
  }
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
  onlyParameters(url, ['programmeId', 'learningCentreId', ...(isAdvice && request.method === 'GET' ? ['includeGroups'] : [])]);
  if (isAdvice && request.method === 'GET') return ruleAdvice(deps, actor, url, resolveTarget);
  if (isAdvice) return await advice(deps, actor, url, resolveTarget);
  return match[1] ? await subjectStudents(Number(match[1]), deps, actor, url, resolveTarget) : await forecast(deps, actor, url, resolveTarget);
}
