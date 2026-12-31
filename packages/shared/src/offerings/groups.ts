import { pickLimitMessage, type OfferingPickLimits } from './offerings';

/** Maximum group number allowed by the offering_decision SQL CHECK constraint. */
export const MAX_OFFERING_GROUP = 9;

/**
 * Offering timetable group (S4-P004-027, FR-H19 / FR-C9):
 * - 1..9: numbered weekend timetable group (subjects in the same group clash)
 * - 'NONE': No group / no weekend class (DB 0; never clashes, still counts toward semester limits)
 * - null: Not set or not approved (DB NULL, or a stored group above a lowered semester max_subjects)
 */
export type OfferingGroup = number | 'NONE' | null;

export function offeringGroupFromDb(groupNo: number | null | undefined): OfferingGroup {
  if (groupNo === null || groupNo === undefined) return null;
  if (groupNo === 0) return 'NONE';
  if (typeof groupNo === 'number' && Number.isInteger(groupNo) && groupNo >= 1 && groupNo <= MAX_OFFERING_GROUP) {
    return groupNo;
  }
  throw new Error('Invalid offering group number');
}

export function offeringGroupToDb(group: OfferingGroup): number | null {
  if (group === null) return null;
  if (group === 'NONE') return 0;
  if (typeof group === 'number' && Number.isInteger(group) && group >= 1 && group <= MAX_OFFERING_GROUP) {
    return group;
  }
  throw new Error('Invalid offering group');
}

export function isValidAssignedGroup(group: unknown, maxSubjects: number): group is number | 'NONE' {
  if (group === 'NONE') return true;
  const upper = Math.min(Math.max(0, Math.floor(maxSubjects)), MAX_OFFERING_GROUP);
  return typeof group === 'number' && Number.isInteger(group) && group >= 1 && group <= upper;
}

/**
 * Normalises a stored group against the target semester's current maxSubjects.
 * Groups above a lowered maxSubjects become null ("Not set") rather than an out-of-range group.
 */
export function effectiveOfferingGroup(
  group: OfferingGroup | undefined,
  maxSubjects: number | null | undefined,
): OfferingGroup {
  if (group === undefined || group === null) return null;
  if (group === 'NONE') return 'NONE';
  if (typeof group !== 'number' || !Number.isInteger(group) || group < 1 || group > MAX_OFFERING_GROUP) return null;
  if (typeof maxSubjects === 'number') {
    const upper = Math.min(Math.max(0, Math.floor(maxSubjects)), MAX_OFFERING_GROUP);
    if (group > upper) return null;
  }
  return group;
}

/** Matches curriculum credit-check category normalisation: only CORE counts as Core; everything else is non-Core. */
export function isCoreSubjectCategory(category: string | null | undefined): boolean {
  return (category ?? '').trim().toUpperCase().replace(/[\s_]+/g, '_') === 'CORE';
}

export function offeringGroupLabel(
  group: OfferingGroup,
  style: 'coordinator' | 'student' | 'short' = 'coordinator',
): string {
  if (typeof group === 'number') return style === 'short' ? `G${group}` : `Group ${group}`;
  if (group === 'NONE') return style === 'coordinator' ? 'Offered' : 'No class';
  return 'Not set';
}

export function approvedOfferingLabel(group: OfferingGroup): string {
  return group === 'NONE' ? 'Offered' : 'Approved · ' + offeringGroupLabel(group);
}

export type GroupTileWarning = 'EMPTY' | 'NEEDS_CORE' | 'NEEDS_OTHER' | null;

export interface OfferingGroupTile {
  groupNo: number;
  total: number;
  coreCount: number;
  otherCount: number;
  warning: GroupTileWarning;
  warningText: string | null;
  muted: boolean;
}

export interface OfferingGroupSummary {
  tiles: OfferingGroupTile[];
  noGroupCount: number;
  notSetCount: number;
  anyGrouped: boolean;
}

export function summarizeOfferingGroups(
  rows: ReadonlyArray<{
    status: 'PENDING' | 'APPROVED' | 'REMOVED';
    group?: OfferingGroup;
    subjectCategory?: string | null;
  }>,
  maxSubjects: number,
): OfferingGroupSummary {
  const groupCount = Math.max(0, Math.min(Math.floor(maxSubjects), MAX_OFFERING_GROUP));
  const counts = Array.from({ length: groupCount }, () => ({ total: 0, coreCount: 0, otherCount: 0 }));
  let noGroupCount = 0;
  let notSetCount = 0;

  for (const row of rows) {
    if (row.status !== 'APPROVED') continue;
    const effective = effectiveOfferingGroup(row.group, groupCount);
    if (effective === null) {
      notSetCount++;
    } else if (effective === 'NONE') {
      noGroupCount++;
    } else {
      const bucket = counts[effective - 1]!;
      bucket.total++;
      if (isCoreSubjectCategory(row.subjectCategory)) bucket.coreCount++;
      else bucket.otherCount++;
    }
  }

  const anyGrouped = noGroupCount > 0 || counts.some(bucket => bucket.total > 0);
  const tiles: OfferingGroupTile[] = counts.map((bucket, index) => {
    const groupNo = index + 1;
    if (bucket.total === 0) {
      return {
        groupNo,
        total: 0,
        coreCount: 0,
        otherCount: 0,
        warning: 'EMPTY',
        warningText: 'Empty',
        muted: !anyGrouped,
      };
    }
    if (bucket.coreCount === 0) {
      return {
        groupNo,
        ...bucket,
        warning: 'NEEDS_CORE',
        warningText: 'Needs a core subject',
        muted: false,
      };
    }
    if (bucket.otherCount === 0) {
      return {
        groupNo,
        ...bucket,
        warning: 'NEEDS_OTHER',
        warningText: 'Needs an elective',
        muted: false,
      };
    }
    return {
      groupNo,
      ...bucket,
      warning: null,
      warningText: null,
      muted: false,
    };
  });

  return { tiles, noGroupCount, notSetCount, anyGrouped };
}

/** Returns numbered groups (1..9) that appear two or more times. 'NONE' and null never clash. */
export function clashingGroups(items: ReadonlyArray<{ group?: OfferingGroup }>): Set<number> {
  const seen = new Set<number>();
  const clashes = new Set<number>();
  for (const item of items) {
    if (typeof item.group !== 'number' || item.group < 1) continue;
    if (seen.has(item.group)) clashes.add(item.group);
    else seen.add(item.group);
  }
  return clashes;
}

export interface StudentGroupPickSubject {
  creditHours: number;
  effectiveGroup: OfferingGroup;
}

export function applyStudentGroupPick(input: {
  draftIds: readonly string[];
  targetId: string;
  action: 'pick' | 'clear' | 'keep';
  subjectsById: ReadonlyMap<string, StudentGroupPickSubject>;
  limits?: OfferingPickLimits;
}): { ok: true; nextDraft: string[] } | { ok: false; error: string } {
  const target = input.subjectsById.get(input.targetId);
  const uniqueDraft = [...new Set(input.draftIds)];

  if (input.action === 'clear') {
    if (target && typeof target.effectiveGroup === 'number') {
      const groupNo = target.effectiveGroup;
      return {
        ok: true,
        nextDraft: uniqueDraft.filter(id => input.subjectsById.get(id)?.effectiveGroup !== groupNo),
      };
    }
    return { ok: true, nextDraft: uniqueDraft.filter(id => id !== input.targetId) };
  }

  if (!target) return { ok: false, error: 'Subject is not available.' };

  if (input.action === 'keep') {
    if (typeof target.effectiveGroup === 'number') {
      const groupNo = target.effectiveGroup;
      const nextDraft = uniqueDraft.filter(
        id => id === input.targetId || input.subjectsById.get(id)?.effectiveGroup !== groupNo,
      );
      if (!nextDraft.includes(input.targetId)) nextDraft.push(input.targetId);
      return { ok: true, nextDraft };
    }
    return { ok: true, nextDraft: uniqueDraft };
  }

  // action === 'pick'
  if (target.effectiveGroup === null) {
    return { ok: false, error: 'This subject does not have a group yet.' };
  }

  let nextDraft: string[];
  if (target.effectiveGroup === 'NONE') {
    if (uniqueDraft.includes(input.targetId)) {
      return { ok: true, nextDraft: uniqueDraft.filter(id => id !== input.targetId) };
    }
    nextDraft = [...uniqueDraft, input.targetId];
  } else {
    const groupNo = target.effectiveGroup;
    const withoutGroup = uniqueDraft.filter(id => input.subjectsById.get(id)?.effectiveGroup !== groupNo);
    const sameGroupPicks = uniqueDraft.filter(id => input.subjectsById.get(id)?.effectiveGroup === groupNo);
    if (sameGroupPicks.length === 1 && sameGroupPicks[0] === input.targetId) {
      return { ok: true, nextDraft: withoutGroup };
    }
    nextDraft = [...withoutGroup, input.targetId];
  }

  if (input.limits) {
    const totalCredits = nextDraft.reduce((sum, id) => sum + (input.subjectsById.get(id)?.creditHours ?? 0), 0);
    if (nextDraft.length > input.limits.maxSubjects || totalCredits > input.limits.maxCredits) {
      return { ok: false, error: pickLimitMessage(input.limits) };
    }
  }

  return { ok: true, nextDraft };
}

export type StudentGroupValidationCode = 'OFFERING_NO_GROUP' | 'PICK_GROUP_CLASH' | 'PICK_LIMIT_EXCEEDED';

export function validateStudentGroupPicks(input: {
  pickedIds: readonly string[];
  previouslySavedIds: readonly string[];
  subjectsById: ReadonlyMap<string, StudentGroupPickSubject>;
  limits?: OfferingPickLimits;
}): { ok: true } | { ok: false; code: StudentGroupValidationCode; message: string } {
  const previouslySaved = new Set(input.previouslySavedIds);
  const uniquePicked = [...new Set(input.pickedIds)];

  for (const id of uniquePicked) {
    const subject = input.subjectsById.get(id);
    if (subject && subject.effectiveGroup === null && !previouslySaved.has(id)) {
      return {
        ok: false,
        code: 'OFFERING_NO_GROUP',
        message: 'A subject you picked does not have a group yet. Reload offerings.',
      };
    }
  }

  const clashes = clashingGroups(
    uniquePicked.map(id => ({ group: input.subjectsById.get(id)?.effectiveGroup ?? null })),
  );
  if (clashes.size > 0) {
    return {
      ok: false,
      code: 'PICK_GROUP_CLASH',
      message: 'You can pick at most one subject from each group.',
    };
  }

  if (input.limits) {
    const totalCredits = uniquePicked.reduce((sum, id) => sum + (input.subjectsById.get(id)?.creditHours ?? 0), 0);
    if (uniquePicked.length > input.limits.maxSubjects || totalCredits > input.limits.maxCredits) {
      return {
        ok: false,
        code: 'PICK_LIMIT_EXCEEDED',
        message: pickLimitMessage(input.limits),
      };
    }
  }

  return { ok: true };
}

const AUDIT_STATUS_LABEL: Record<'PENDING' | 'APPROVED' | 'REMOVED', string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  REMOVED: 'Not offered',
};

export function formatDecisionAuditChange(entry: {
  beforeStatus: 'PENDING' | 'APPROVED' | 'REMOVED';
  afterStatus: 'PENDING' | 'APPROVED' | 'REMOVED';
  beforeGroup?: OfferingGroup;
  afterGroup?: OfferingGroup;
}): string {
  if (entry.beforeStatus === 'APPROVED' && entry.afterStatus === 'APPROVED') {
    return `${offeringGroupLabel(entry.beforeGroup ?? null, 'coordinator')} → ${offeringGroupLabel(entry.afterGroup ?? null, 'coordinator')}`;
  }
  function label(status: keyof typeof AUDIT_STATUS_LABEL, group?: OfferingGroup) {
    if (status !== 'APPROVED' || group == null) return AUDIT_STATUS_LABEL[status];
    return group === 'NONE' ? 'Offered' : 'Approved (' + offeringGroupLabel(group) + ')';
  }
  const before = label(entry.beforeStatus, entry.beforeGroup);
  const after = label(entry.afterStatus, entry.afterGroup);
  return `${before} → ${after}`;
}
