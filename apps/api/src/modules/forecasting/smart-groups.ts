import { authJson } from '../auth';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { stableStringify } from '../../../../../packages/shared/src/forecasting/engine/hash';
import { inDemandForecast } from '../../../../../packages/shared/src/forecasting/live';
import { rank } from '../../../../../packages/shared/src/forecasting/rule-advice/engine';
import { assignGroups, sharedEligibility, type GroupPreview, type GroupSubject, type Placement } from '../../../../../packages/shared/src/forecasting/smart-groups';
import { effectiveOfferingGroup, isCoreSubjectCategory, MAX_OFFERING_GROUP } from '../../../../../packages/shared/src/offerings/groups';
import type { ForecastingDependencies } from './contracts';
import { ForecastingError } from './errors';
import { bad, sha256Hex } from './http';
import { liveSubjectsOf, loadLiveInput } from './live-routes';
import { resolveSemesterWindow } from './semester-window';

function parseDraft(body: Record<string, unknown>, apply: boolean) {
  const fields = ['scope', 'subjectIds', 'pins', ...(apply ? ['revision', 'changes'] : [])];
  if (Object.keys(body).some(k => !fields.includes(k)) || fields.some(k => !(k in body))) return bad('Invalid group draft fields.');
  const ids = body.subjectIds;
  if (!Array.isArray(ids) || ids.length > 128 || ids.some(id => !Number.isInteger(id) || id < 1 || id > 2147483647)
    || new Set(ids).size !== ids.length || (apply && !ids.length)) return bad('Select up to 128 distinct subjects.');
  const selected = new Set<number>(ids);
  function placements(value: unknown, changes: boolean): Placement[] {
    if (!Array.isArray(value) || value.length > selected.size || value.some(p => !p || typeof p !== 'object'
      || Object.keys(p).length !== (changes ? 3 : 2) || !selected.has(p.subjectId)
      || !Number.isInteger(p.group) || p.group < 1 || p.group > MAX_OFFERING_GROUP
      || (changes && !['APPROVED', 'PENDING'].includes(p.expectedStatus)))
      || new Set(value.map(p => p.subjectId)).size !== value.length) return bad('Invalid group assignments.');
    return value;
  }
  if (apply) {
    if (typeof body.revision !== 'string' || placements(body.changes, true).length !== ids.length) return bad('Review every change first.');
  }
  return { selected, pins: new Map(placements(body.pins, false).map(p => [p.subjectId, p.group])) };
}

export async function smartGroups(deps: ForecastingDependencies, actor: string, scope: ForecastScope, body: Record<string, unknown>, apply: boolean) {
  const { selected, pins } = parseDraft(body, apply);
  const { semester, phase, isNext } = await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (!isNext) throw new ForecastingError('SEMESTER_READ_ONLY');
  if (phase === 'CLOSED') throw new ForecastingError('SELECTION_CLOSED');
  const [{ request, targetType }, decisions, picks, requests] = await Promise.all([
    loadLiveInput(deps, scope, semester), deps.decisions.get(scope), deps.decisions.pickCounts(scope), deps.decisions.requestCounts(scope),
  ]);
  const maxGroups = Math.min(MAX_OFFERING_GROUP, semester.maxSubjects ?? request?.target.maxSubjects ?? 3);
  const maxCredits = semester.maxCredits ?? request?.target.maxCredits ?? 0;
  if (maxGroups < 1 || [...pins.values()].some(g => g > maxGroups)) throw new ForecastingError('DECISION_STALE');
  const live = request ? liveSubjectsOf(request).filter(inDemandForecast) : [];
  const advice = rank(live, request?.capacityRules ?? [], scope.learningCentreId, targetType, request?.curricula);
  const byId = new Map(live.map(s => [s.subjectId, s]));
  const saved = new Map(decisions.map(d => [d.subjectId, d]));
  const registered = new Set(picks.filter(p => p.pickCount > 0).map(p => p.subjectId));
  const rows: GroupPreview['rows'] = [];
  const choices: GroupPreview['choices'] = [];
  const locked: GroupPreview['locked'] = [];
  const subjects: GroupSubject[] = [];
  const universe = new Map([...requests, ...decisions, ...live].map(s => [s.subjectId, s]));
  for (const [subjectId, item] of universe) {
    const { subjectCode, subjectName } = item;
    const subject = byId.get(subjectId);
    const decision = saved.get(subjectId);
    const status = decision?.status ?? 'PENDING';
    const effectiveGroup = effectiveOfferingGroup(decision?.group, maxGroups);
    const subjectCategory = subject?.subjectCategory ?? decision?.subjectCategory ?? item.subjectCategory ?? null;
    const core = isCoreSubjectCategory(subjectCategory);
    rows.push({ subjectId, subjectCode, status, effectiveGroup, subjectCategory, isCore: core });
    if (status === 'REMOVED' || (subject?.hasScheduledClass ?? decision?.hasScheduledClass) === false || effectiveGroup === 'NONE') continue;
    const fixed = typeof effectiveGroup === 'number' ? effectiveGroup : undefined;
    const rec = advice.subjects.find(r => r.subjectId === subjectId);
    const eligible = subject?.supportedEligibleCount ?? 0;
    if (fixed || registered.has(subjectId) || !subject || !rec || (status === 'PENDING' && rec.decision === 'DO_NOT_OFFER')) {
      if (status === 'APPROVED' || registered.has(subjectId)) {
        const reason = [fixed ? 'Group ' + fixed : 'Manual review', registered.has(subjectId) && 'Registered', !subject && 'No forecast evidence'];
        locked.push({ subjectCode, reason: reason.filter(Boolean).join(' · ') });
      }
      if (!fixed) continue;
    } else {
      choices.push({ subjectId, subjectCode, subjectName, status, eligible, decision: rec.decision });
      if (!selected.has(subjectId)) continue;
    }
    const group = fixed ?? pins.get(subjectId);
    subjects.push({ id: subjectId, code: subjectCode, core, demand: eligible,
      incomplete: !subject || subject.uncertainStudentCount > 0, ...(group ? { fixed: group } : {}) });
  }
  if ([...selected].some(id => !choices.some(c => c.subjectId === id))) throw new ForecastingError('DECISION_STALE');
  const weights = request && selected.size
    ? sharedEligibility(request, new Set(subjects.filter(s => byId.has(s.id)).map(s => s.id)), maxGroups, maxCredits) : new Map<number, Map<number, number>>();
  const plan = assignGroups(subjects, weights, maxGroups);
  const changes = subjects.filter(s => selected.has(s.id)).map(s => ({
    subjectId: s.id, expectedStatus: saved.has(s.id) ? 'APPROVED' as const : 'PENDING' as const, ...plan.explain(s),
  }));
  const pairs = [...weights].flatMap(([id, edges]) => [...edges].map(([other, n]) => [id, other, n])).sort();
  const preview: GroupPreview = { rows, choices, changes, locked, maxGroups,
    hasOverlapData: pairs.some(([a, b]) => selected.has(a!) || selected.has(b!)),
    revision: await sha256Hex(stableStringify({ scope, semester, phase, decisions, picks, rows, choices, subjects, pairs, changes, pins: body.pins })),
  };
  if (!apply) return authJson({ data: preview });
  const reviewed = changes.map(({ subjectId, group, expectedStatus }) => ({ subjectId, group, expectedStatus }));
  if (body.revision !== preview.revision || stableStringify(body.changes) !== stableStringify(reviewed)) throw new ForecastingError('DECISION_STALE');
  await deps.decisions.applyGroups({ scope, actor, phase, maxSubjects: maxGroups, maxCredits, expected: decisions, changes: reviewed,
    lockIds: [...universe.keys()], curriculumIds: request!.curricula.map(c => c.curriculumId) });
  return authJson({ data: { applied: reviewed.length } });
}
