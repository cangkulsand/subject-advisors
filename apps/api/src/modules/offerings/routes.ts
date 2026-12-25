import { authorize } from '../../middleware/auth';
import { AuthError, authErrorResponse, authJson } from '../auth/errors';
import type { OfferingDependencies, OfferingScope } from './contracts';
import { readSave, requireId } from './validation';
import { pickLimitMessage } from '../../../../../packages/shared/src/offerings/offerings';
import { effectiveOfferingGroup, validateStudentGroupPicks, type StudentGroupPickSubject } from '../../../../../packages/shared/src/offerings/groups';
import { evaluateOfferingEligibility } from '../../../../../packages/shared/src/offerings/eligibility';
import { OFFERING_NO_GROUP_MESSAGE, OFFERING_NOT_APPROVED_MESSAGE, PICK_GROUP_CLASH_MESSAGE, PICKS_CLOSED_MESSAGE, PICKS_NOT_OPEN_MESSAGE, SEMESTER_NOT_TARGET_MESSAGE } from './messages';
import { offeringsAdviceRules, OFFERINGS_ADVICE_STATUS_TEXT, type OfferingsAdvice } from '../../../../../packages/shared/src/recommendations/offerings-advice';
import { mergeOfferingsAdvice, offeringsAdviceAiInput, type OfferingsAdviceWriterResult } from './ai-advice';
import { handleSubjectRequests, isSubjectRequestsPath } from './subject-requests-routes';

export const OFFERINGS_ADVICE_PATH = '/api/semester-offerings/advice';
const ADVICE_UNAVAILABLE = { code: 'ADVICE_UNAVAILABLE', message: 'AI advice could not be loaded. Please retry.' };

/**
 * Student AI advice (S4-P004-002, FR-C6). The engine picks the set from the page's Eligible approved subjects for the target
 * semester; the AI only words it. Nothing is saved, so View as Student may ask too. Allowed only while selection is open.
 */
async function advice(request: Request, url: URL, deps: OfferingDependencies): Promise<Response> {
  try {
    if (request.method !== 'POST') {
      const response = authJson({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST for offerings advice.' } }, 405);
      response.headers.set('Allow', 'POST');
      return response;
    }
    const account = await authorize(request, deps.auth, { roles: ['STUDENT'], requireProfile: true, changesNothing: true });
    if (url.search) throw new AuthError(400, 'INVALID_QUERY', 'Offerings advice takes no query parameters.');
    const context = await deps.contextFor(account.clerkUserId, { includePrerequisites: true });
    if (!context) throw new AuthError(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile before entering offerings.');
    const { window } = context;
    if (window.status === 'CLOSED') throw new AuthError(409, 'PICKS_CLOSED', PICKS_CLOSED_MESSAGE);
    if (window.status !== 'OPEN') throw new AuthError(409, 'PICKS_NOT_OPEN', PICKS_NOT_OPEN_MESSAGE);
    const target = context.semesters.find(semester => semester.semesterId === window.targetSemesterId);
    if (!deps.planning || !target) return authJson({ error: ADVICE_UNAVAILABLE }, 503);
    const planning = await deps.planning.load(account.clerkUserId);
    if (!planning) throw new AuthError(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile before entering offerings.');
    const rules = offeringsAdviceRules({
      planning, target: { academicYear: target.academicYear, semesterNo: target.semesterNo },
      subjects: context.subjects, catalogue: context.prerequisiteCatalogue ?? context.subjects, history: context.history ?? { status: 'unavailable' },
    });
    const { recommendations } = rules;
    const base = {
      targetSemesterId: target.semesterId, calculatedAt: (deps.now ?? (() => new Date()))().toISOString(), status: rules.status,
      semester: recommendations.semester, best: recommendations.best, alternatives: recommendations.alternatives,
      warnings: recommendations.warnings, alsoPossible: rules.alsoPossible,
    };
    let data: OfferingsAdvice;
    if (rules.status !== 'READY' || !recommendations.best) {
      data = { ...base, summary: OFFERINGS_ADVICE_STATUS_TEXT[rules.status === 'READY' ? 'NO_CANDIDATES' : rules.status], summaryAi: false, notes: {},
        ai: { status: 'UNAVAILABLE', reason: 'NOT_NEEDED' } };
    } else {
      const input = offeringsAdviceAiInput(recommendations);
      const result: OfferingsAdviceWriterResult = deps.adviceWriter ? await deps.adviceWriter(input) : { ok: false, reason: 'NO_KEY' };
      data = { ...base, ...mergeOfferingsAdvice(input, recommendations.best, result),
        ai: result.ok ? { status: 'OK', model: result.model } : { status: 'UNAVAILABLE', reason: result.reason } };
    }
    const ai = data.ai.status === 'OK' ? { ai: 'OK', model: data.ai.model } : { ai: 'UNAVAILABLE', reason: data.ai.reason };
    console.info(JSON.stringify({ event: 'offerings_advice', clerkUserId: account.clerkUserId, status: rules.status, ...ai }));
    return authJson({ data });
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return authJson({ error: ADVICE_UNAVAILABLE }, 503);
  }
}

/** FOUNDATION registers this handler; unmatched routes return null. */
export async function handleOfferingRequest(request: Request, deps: OfferingDependencies): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname === OFFERINGS_ADVICE_PATH) return await advice(request, url, deps);
  if (isSubjectRequestsPath(url.pathname)) return await handleSubjectRequests(request, url, deps);
  if (url.pathname !== '/api/semester-offerings') return null;
  try {
    if (request.method !== 'GET' && request.method !== 'PUT') {
      const response = authJson({ error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or PUT for semester offerings.' } }, 405);
      response.headers.set('Allow', 'GET, PUT');
      return response;
    }
    const account = await authorize(request, deps.auth, { roles: ['STUDENT'], requireProfile: true });
    const context = await deps.contextFor(account.clerkUserId, { includePrerequisites: true });
    if (!context) throw new AuthError(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile before entering offerings.');
    const { window } = context;
    const target = window.targetSemesterId;
    const publicContext = {
      curriculum: context.curriculum, ...(context.currentSemesterId ? { currentSemesterId: context.currentSemesterId } : {}),
      subjects: context.subjects, semesters: context.semesters, window,
      ...(context.limits ? { limits: context.limits } : {}),
      ...(context.prerequisiteCatalogue ? { prerequisiteCatalogue: context.prerequisiteCatalogue } : {}),
      withdrawnSubjects: context.withdrawnSubjects,
    };
    const scope: OfferingScope | null = context.learningCentreId === null ? null : {
      clerkUserId: account.clerkUserId, studentId: context.studentId, curriculumId: context.curriculum.curriculumId,
      programmeId: context.programmeId, learningCentreId: context.learningCentreId,
    };
    if ([...url.searchParams.keys()].some(key => key !== 'semesterId') || url.searchParams.getAll('semesterId').length > 1 ||
        (request.method === 'PUT' && url.search)) {
      throw new AuthError(400, 'INVALID_QUERY', 'Use only one semesterId query parameter for GET; PUT uses a JSON body.');
    }
    const input = request.method === 'PUT' ? await readSave(request) : null;
    const requested = input?.semesterId ?? (url.searchParams.has('semesterId') ? requireId(url.searchParams.get('semesterId')) : target);
    if (requested !== null && !context.semesters.some(semester => semester.semesterId === requested)) {
      throw new AuthError(404, 'SEMESTER_NOT_FOUND', 'This semester is not configured. Choose another semester.');
    }
    if (requested !== null && requested !== target) throw new AuthError(409, 'SEMESTER_NOT_TARGET', SEMESTER_NOT_TARGET_MESSAGE);
    if (input) {
      // The repository repeats the window, approved-set and limit checks inside its transaction.
      if (window.status === 'CLOSED') throw new AuthError(409, 'PICKS_CLOSED', PICKS_CLOSED_MESSAGE);
      if (window.status !== 'OPEN' || !scope) throw new AuthError(409, 'PICKS_NOT_OPEN', PICKS_NOT_OPEN_MESSAGE);
      const offered = new Map(context.subjects.map(subject => [subject.curriculumSubjectId, subject]));
      if (input.curriculumSubjectIds.some(id => !offered.has(id))) throw new AuthError(409, 'OFFERING_NOT_APPROVED', OFFERING_NOT_APPROVED_MESSAGE);
      const hasGroupMetadata = input.curriculumSubjectIds.some(id => offered.get(id)?.group !== undefined);
      if (hasGroupMetadata) {
        const subjectsById = new Map<string, StudentGroupPickSubject>(
          input.curriculumSubjectIds.map(id => {
            const subject = offered.get(id)!;
            return [id, {
              creditHours: subject.creditHours,
              effectiveGroup: subject.group === undefined ? 'NONE' : effectiveOfferingGroup(subject.group, context.limits?.maxSubjects),
            }];
          }),
        );
        const hasNotSet = [...subjectsById.values()].some(entry => entry.effectiveGroup === null);
        const previouslySavedIds = hasNotSet ? (await deps.repository.read(scope, input.semesterId)).curriculumSubjectIds : [];
        const check = validateStudentGroupPicks({
          pickedIds: input.curriculumSubjectIds,
          previouslySavedIds,
          subjectsById,
          limits: context.limits,
        });
        if (!check.ok) {
          const message = check.code === 'OFFERING_NO_GROUP' ? OFFERING_NO_GROUP_MESSAGE
            : check.code === 'PICK_GROUP_CLASH' ? PICK_GROUP_CLASH_MESSAGE : check.message;
          throw new AuthError(409, check.code, message);
        }
      } else {
        const credits = input.curriculumSubjectIds.reduce((total, id) => total + (offered.get(id)?.creditHours ?? 0), 0);
        if (context.limits && (input.curriculumSubjectIds.length > context.limits.maxSubjects || credits > context.limits.maxCredits)) {
          throw new AuthError(409, 'PICK_LIMIT_EXCEEDED', pickLimitMessage(context.limits));
        }
      }
      const catalogue = context.prerequisiteCatalogue ?? context.subjects;
      const history = context.history ?? { status: 'unavailable' as const };
      for (const id of input.curriculumSubjectIds) {
        const subject = offered.get(id)!;
        const blocking = evaluateOfferingEligibility({ subject, catalogue, history, pickedCurriculumSubjectIds: input.curriculumSubjectIds })
          .reasons.find(reason => reason.blocking);
        if (blocking) throw new AuthError(409, 'OFFERING_NOT_ELIGIBLE', `${subject.code} cannot be picked: ${blocking.message}.`);
      }
      return authJson({ data: await deps.repository.replace(scope, input) });
    }
    let selection = null;
    if (scope && target) {
      const read = await deps.repository.read(scope, target);
      // Picks that are no longer offered are not listed; the page only decodes picks it can show.
      selection = { ...read, curriculumSubjectIds: read.curriculumSubjectIds.filter(id => context.subjects.some(subject => subject.curriculumSubjectId === id)) };
    }
    return authJson({ data: { ...publicContext, selection } });
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    // Do not serialize database, provider or context-reader errors.
    return authJson({ error: { code: 'OFFERINGS_UNAVAILABLE', message: 'Offerings could not be loaded or saved. Please retry; no success has been confirmed.' } }, 503);
  }
}
