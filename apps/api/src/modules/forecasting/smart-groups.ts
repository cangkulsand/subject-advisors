import { authJson } from '../auth';
import type { ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import { stableStringify } from '../../../../../packages/shared/src/forecasting/engine/hash';
import { inDemandForecast } from '../../../../../packages/shared/src/forecasting/live';
import { rank } from '../../../../../packages/shared/src/forecasting/rule-advice/engine';
import { groupEvidence } from '../../../../../packages/shared/src/forecasting/group-evidence';
import { assignGroups, type Weights, type GroupPreview, type GroupSubject, type Placement } from '../../../../../packages/shared/src/forecasting/smart-groups';
import { effectiveOfferingGroup, isCoreSubjectCategory, MAX_OFFERING_GROUP } from '../../../../../packages/shared/src/offerings/groups';
import type { ForecastingDependencies } from './contracts';
import { ForecastingError } from './errors';
import { bad, sha256Hex } from './http';
import { liveSubjectsOf, loadLiveInput } from './live-input';
import { resolveSemesterWindow, type SemesterWindow } from './semester-window';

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

export async function smartGroups(deps: ForecastingDependencies, actor: string, scope: ForecastScope, body: Record<string, unknown>, apply: boolean, adviceWindow?: SemesterWindow) {
  const { selected, pins } = parseDraft(body, apply);
  const { semester, semesters, phase, isNext } = adviceWindow ?? await resolveSemesterWindow(deps, scope.targetSemesterId);
  if (!isNext) throw new ForecastingError('SEMESTER_READ_ONLY');
  if (phase === 'CLOSED') throw new ForecastingError('SELECTION_CLOSED');
  const [{ request, targetType }, decisions, picks, requests] = await Promise.all([
    loadLiveInput(deps, scope, semester), deps.decisions.get(scope), deps.decisions.pickCounts(scope), deps.decisions.requestCounts(scope),
  ]);
  const maxGroups = Math.min(MAX_OFFERING_GROUP, semester.maxSubjects ?? request?.target.maxSubjects ?? 3);
  const maxCredits = semester.maxCredits ?? request?.target.maxCredits ?? 0;
  if (maxGroups < 1 || [...pins.values()].some(g => g > maxGroups)) throw new ForecastingError('DECISION_STALE');
  const available = request ? liveSubjectsOf(request) : [];
  const live = available.filter(inDemandForecast);
  const hidden = new Set(available.filter(s => s.semesterTypeExcluded || s.hasScheduledClass === false).map(s => s.subjectId));
  const advice = rank(live, request?.capacityRules ?? [], scope.learningCentreId, targetType, request?.curricula);
  const byId = new Map(live.map(s => [s.subjectId, s]));
  const saved = new Map(decisions.map(d => [d.subjectId, d]));
  const registered = new Set(picks.filter(p => p.pickCount > 0).map(p => p.subjectId));
  const rows: GroupPreview['rows'] = [];
  const choices: GroupPreview['choices'] = [];
  const locked: GroupPreview['locked'] = [];
  const subjects: GroupSubject[] = [];
  const savedGroups = new Map<number, number | 'NONE'>();
  const universe = new Map([...requests, ...decisions, ...live].map(s => [s.subjectId, s]));
  for (const [subjectId, item] of universe) {
    const { subjectCode, subjectName } = item;
    const subject = byId.get(subjectId);
    const decision = saved.get(subjectId);
    const status = decision?.status ?? 'PENDING';
    const effectiveGroup = effectiveOfferingGroup(decision?.group, maxGroups);
    if (decision?.outsideNormalScope || ('outsideNormalScope' in item && item.outsideNormalScope)) continue;
    // Automatic approvals still consume credits in the student combinations used for overlap estimates.
    if ((subject?.hasScheduledClass ?? decision?.hasScheduledClass ?? item.hasScheduledClass) === false || effectiveGroup === 'NONE') {
      if (status === 'APPROVED' && effectiveGroup === 'NONE') savedGroups.set(subjectId, 'NONE');
      continue;
    }
    if (hidden.has(subjectId)) continue;
    const subjectCategory = subject?.subjectCategory ?? decision?.subjectCategory ?? item.subjectCategory ?? null;
    const core = isCoreSubjectCategory(subjectCategory);
    rows.push({ subjectId, subjectCode, status, effectiveGroup, subjectCategory, isCore: core });
    if (subject && status === 'APPROVED' && effectiveGroup !== null) savedGroups.set(subjectId, effectiveGroup);
    if (status === 'REMOVED') continue;
    const fixed = typeof effectiveGroup === 'number' ? effectiveGroup : undefined;
    const rec = advice.subjects.find(r => r.subjectId === subjectId);
    const eligible = subject?.supportedEligibleCount ?? 0;
    if (fixed || registered.has(subjectId) || !subject || !rec || rec.decision === 'DO_NOT_OFFER') {
      if (status === 'APPROVED' || registered.has(subjectId)) {
        const reason = [fixed ? 'Group ' + fixed : 'Manual review', registered.has(subjectId) && 'Registered', !subject && 'No forecast evidence'];
        locked.push({ subjectCode, reason: reason.filter(Boolean).join(' · ') });
      }
      if (!fixed) continue;
    } else {
      choices.push({ subjectId, subjectCode, subjectName, status, eligible, decision: rec.decision });
      if (adviceWindow && rec.decision === 'OFFER' && selected.size < 128) selected.add(subjectId);
      if (!selected.has(subjectId)) continue;
    }
    const group = fixed ?? pins.get(subjectId);
    subjects.push({ id: subjectId, code: subjectCode, core, demand: eligible,
      incomplete: !subject || subject.uncertainStudentCount > 0, ...(group ? { fixed: group } : {}) });
  }
  if ([...selected].some(id => !choices.some(c => c.subjectId === id))) throw new ForecastingError('DECISION_STALE');
  const limits = semesters.map(s => ({
    semesterId: s.semesterId, academicYear: s.academicYear, semesterNo: s.semesterNumber,
    maxSubjects: s.maxSubjects ?? maxGroups, maxCredits: s.maxCredits ?? maxCredits,
  }));
  const ids = new Set([...savedGroups.keys(), ...selected]);
  const evidence = request && selected.size
    ? groupEvidence({ ...request, target: { ...request.target, maxSubjects: maxGroups, maxCredits } }, ids, semester, savedGroups, limits)
    : undefined;
  const weights: Weights = evidence?.eligible ?? new Map();
  // No-class offerings contribute to workload but never create a timetable conflict.
  const numbered = new Set(subjects.map(s => s.id));
  const plan = assignGroups(subjects, weights, maxGroups, evidence);
  const changes = subjects.filter(s => selected.has(s.id)).map(s => {
    const detail = plan.explain(s);
    if (pins.has(s.id)) {
      detail.explanation = 'You pinned Group ' + detail.group + '. ' + detail.explanation;
      detail.singleReason = true;
    }
    return { subjectId: s.id, expectedStatus: saved.has(s.id) ? 'APPROVED' as const : 'PENDING' as const, ...detail };
  });
  const pairs = (matrix?: Weights) => [...(matrix ?? [])].flatMap(([id, edges]) =>
    [...edges].map(([other, n]) => [id, other, n] as const)).sort();
  const overlaps = pairs(weights);
  const graduation = pairs(evidence?.graduation), recommended = pairs(evidence?.recommended);
  const affectsSelection = ([a, b]: readonly [number, number, number]) =>
    numbered.has(a) && numbered.has(b) && (selected.has(a) || selected.has(b));
  const recommendationClashes = evidence?.clashes(plan.positions) ?? 0;
  const partialRecommendations = evidence?.skipped ?? false;
  const preview: GroupPreview = { rows, choices, changes, locked, maxGroups, recommendationClashes, partialRecommendations,
    hasOverlapData: overlaps.some(affectsSelection),
    hasRecommendationData: graduation.some(affectsSelection) || recommended.some(affectsSelection),
    revision: await sha256Hex(stableStringify({ scope, semester, phase, decisions, picks, rows, choices, subjects, overlaps,
      graduation, recommended, recommendationClashes,
      partialRecommendations, changes, pins: body.pins })),
  };
  if (adviceWindow) return authJson({ data: { ...scope, targetType, calculatedAt: (deps.now ?? (() => new Date()))().toISOString(),
    ...advice, groups: preview } });
  if (!apply) return authJson({ data: preview });
  const reviewed = changes.map(({ subjectId, group, expectedStatus }) => ({ subjectId, group, expectedStatus }));
  if (body.revision !== preview.revision || stableStringify(body.changes) !== stableStringify(reviewed)) throw new ForecastingError('DECISION_STALE');
  await deps.decisions.applyGroups({ scope, actor, phase, maxSubjects: maxGroups, maxCredits, expected: decisions, changes: reviewed,
    lockIds: [...universe.keys()], curriculumIds: request!.curricula.map(c => c.curriculumId) });
  return authJson({ data: { applied: reviewed.length } });
}
