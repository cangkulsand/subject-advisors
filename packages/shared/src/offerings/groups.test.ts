import { describe, expect, it } from 'vitest';
import {
  applyStudentGroupPick,
  clashingGroups,
  effectiveOfferingGroup,
  formatDecisionAuditChange,
  isCoreSubjectCategory,
  isValidAssignedGroup,
  offeringGroupFromDb,
  offeringGroupLabel,
  offeringGroupToDb,
  summarizeOfferingGroups,
  validateStudentGroupPicks,
  type StudentGroupPickSubject,
} from './groups';

describe('offering groups shared rules (S4-P004-027)', () => {
  it('converts between DB smallint values and OfferingGroup cleanly', () => {
    expect(offeringGroupFromDb(null)).toBeNull();
    expect(offeringGroupFromDb(undefined)).toBeNull();
    expect(offeringGroupFromDb(0)).toBe('NONE');
    expect(offeringGroupFromDb(1)).toBe(1);
    expect(offeringGroupFromDb(9)).toBe(9);
    expect(() => offeringGroupFromDb(-1)).toThrow('Invalid offering group number');
    expect(() => offeringGroupFromDb(10)).toThrow('Invalid offering group number');
    expect(() => offeringGroupFromDb(1.5)).toThrow('Invalid offering group number');

    expect(offeringGroupToDb(null)).toBeNull();
    expect(offeringGroupToDb('NONE')).toBe(0);
    expect(offeringGroupToDb(2)).toBe(2);
    expect(offeringGroupToDb(9)).toBe(9);
    expect(() => offeringGroupToDb(0)).toThrow('Invalid offering group');
    expect(() => offeringGroupToDb(10)).toThrow('Invalid offering group');
  });

  it('validates assigned groups and normalises groups above a lowered maxSubjects to Not set (null)', () => {
    expect(isValidAssignedGroup('NONE', 3)).toBe(true);
    expect(isValidAssignedGroup(1, 3)).toBe(true);
    expect(isValidAssignedGroup(3, 3)).toBe(true);
    expect(isValidAssignedGroup(4, 3)).toBe(false);
    expect(isValidAssignedGroup(0, 3)).toBe(false);
    expect(isValidAssignedGroup(null, 3)).toBe(false);
    expect(isValidAssignedGroup('1', 3)).toBe(false);

    expect(effectiveOfferingGroup(4, 3)).toBeNull();
    expect(effectiveOfferingGroup('NONE', 3)).toBe('NONE');
    expect(effectiveOfferingGroup(3, 3)).toBe(3);
    expect(effectiveOfferingGroup(1, 0)).toBeNull();
    expect(effectiveOfferingGroup(undefined, 3)).toBeNull();
    expect(effectiveOfferingGroup(5, null)).toBe(5);
  });

  it('matches Core subject categories case/space/underscore-insensitively', () => {
    expect(isCoreSubjectCategory('Core')).toBe(true);
    expect(isCoreSubjectCategory('CORE')).toBe(true);
    expect(isCoreSubjectCategory(' core ')).toBe(true);
    expect(isCoreSubjectCategory('University Compulsory')).toBe(false);
    expect(isCoreSubjectCategory('Elective E1')).toBe(false);
    expect(isCoreSubjectCategory('Programme Elective')).toBe(false);
    expect(isCoreSubjectCategory('Industrial Training')).toBe(false);
    expect(isCoreSubjectCategory(null)).toBe(false);
  });

  it('formats group labels for coordinator, student and short styles', () => {
    expect(offeringGroupLabel(2, 'coordinator')).toBe('Group 2');
    expect(offeringGroupLabel(2, 'student')).toBe('Group 2');
    expect(offeringGroupLabel(2, 'short')).toBe('G2');
    expect(offeringGroupLabel('NONE', 'coordinator')).toBe('No group');
    expect(offeringGroupLabel('NONE', 'student')).toBe('No class');
    expect(offeringGroupLabel(null)).toBe('Not set');
  });

  it('summarises coordinator group tiles with muted empty groups until first grouped subject', () => {
    const noneGrouped = summarizeOfferingGroups([
      { status: 'PENDING', group: null, subjectCategory: 'Core' },
      { status: 'APPROVED', group: null, subjectCategory: 'Core' },
    ], 3);
    expect(noneGrouped.anyGrouped).toBe(false);
    expect(noneGrouped.notSetCount).toBe(1);
    expect(noneGrouped.noGroupCount).toBe(0);
    expect(noneGrouped.tiles.every(tile => tile.warning === 'EMPTY' && tile.muted)).toBe(true);

    const mixed = summarizeOfferingGroups([
      { status: 'APPROVED', group: 1, subjectCategory: 'Core' },
      { status: 'APPROVED', group: 1, subjectCategory: 'Elective E1' },
      { status: 'APPROVED', group: 2, subjectCategory: 'University Compulsory' },
      { status: 'APPROVED', group: 3, subjectCategory: 'CORE' },
      { status: 'APPROVED', group: 'NONE', subjectCategory: 'Core' },
      { status: 'APPROVED', group: 4, subjectCategory: 'Core' }, // above maxSubjects=3 -> Not set
      { status: 'REMOVED', group: null, subjectCategory: 'Core' },
    ], 3);
    expect(mixed.anyGrouped).toBe(true);
    expect(mixed.noGroupCount).toBe(1);
    expect(mixed.notSetCount).toBe(1);
    expect(mixed.tiles[0]).toMatchObject({ groupNo: 1, total: 2, coreCount: 1, otherCount: 1, warning: null, warningText: null, muted: false });
    expect(mixed.tiles[1]).toMatchObject({ groupNo: 2, total: 1, coreCount: 0, otherCount: 1, warning: 'NEEDS_CORE', warningText: 'Needs a core subject', muted: false });
    expect(mixed.tiles[2]).toMatchObject({ groupNo: 3, total: 1, coreCount: 1, otherCount: 0, warning: 'NEEDS_OTHER', warningText: 'Needs an elective', muted: false });

    const withEmptyAfterGrouping = summarizeOfferingGroups([
      { status: 'APPROVED', group: 1, subjectCategory: 'Core' },
    ], 2);
    expect(withEmptyAfterGrouping.tiles[1]).toMatchObject({ groupNo: 2, warning: 'EMPTY', warningText: 'Empty', muted: false });
  });

  it('detects numbered group clashes while ignoring NONE and null', () => {
    expect([...clashingGroups([{ group: 1 }, { group: 2 }, { group: 'NONE' }, { group: 'NONE' }, { group: null }, { group: null }])]).toEqual([]);
    expect([...clashingGroups([{ group: 1 }, { group: 1 }, { group: 2 }, { group: 3 }, { group: 3 }])]).toEqual([1, 3]);
  });

  it('applies student radio swaps on net limits, keeps clashing resolution, and counts No class toward limits', () => {
    const subjectsById = new Map<string, StudentGroupPickSubject>([
      ['1', { creditHours: 3, effectiveGroup: 1 }],
      ['2', { creditHours: 3, effectiveGroup: 1 }],
      ['3', { creditHours: 4, effectiveGroup: 1 }],
      ['4', { creditHours: 3, effectiveGroup: 2 }],
      ['5', { creditHours: 3, effectiveGroup: 3 }],
      ['6', { creditHours: 2, effectiveGroup: 'NONE' }],
      ['7', { creditHours: 3, effectiveGroup: null }],
    ]);
    const limits = { maxSubjects: 3, maxCredits: 9 };

    // Swap 3cr -> 3cr in Group 1 while already at 3/3 subjects and 9/9 credits succeeds.
    expect(applyStudentGroupPick({ draftIds: ['1', '4', '5'], targetId: '2', action: 'pick', subjectsById, limits }))
      .toEqual({ ok: true, nextDraft: ['4', '5', '2'] });

    // Swap 3cr -> 4cr in Group 1 pushes credits to 10 > 9 and fails with limit message.
    const overCredits = applyStudentGroupPick({ draftIds: ['1', '4', '5'], targetId: '3', action: 'pick', subjectsById, limits });
    expect(overCredits.ok).toBe(false);

    // Adding a No class subject at 3/3 subjects fails with limit message (Option 2).
    const noClassOver = applyStudentGroupPick({ draftIds: ['1', '4', '5'], targetId: '6', action: 'pick', subjectsById, limits });
    expect(noClassOver.ok).toBe(false);

    // Adding No class at 2/3 subjects succeeds and toggling it again removes it.
    expect(applyStudentGroupPick({ draftIds: ['1', '4'], targetId: '6', action: 'pick', subjectsById, limits }))
      .toEqual({ ok: true, nextDraft: ['1', '4', '6'] });
    expect(applyStudentGroupPick({ draftIds: ['1', '4', '6'], targetId: '6', action: 'pick', subjectsById, limits }))
      .toEqual({ ok: true, nextDraft: ['1', '4'] });

    // Keep resolves a clash in Group 1 without being blocked by limits.
    expect(applyStudentGroupPick({ draftIds: ['1', '2', '4', '5'], targetId: '2', action: 'keep', subjectsById, limits }))
      .toEqual({ ok: true, nextDraft: ['2', '4', '5'] });

    // Clear removes all picks in Group 1.
    expect(applyStudentGroupPick({ draftIds: ['1', '2', '4'], targetId: '1', action: 'clear', subjectsById, limits }))
      .toEqual({ ok: true, nextDraft: ['4'] });

    // Picking a Not set subject is refused.
    expect(applyStudentGroupPick({ draftIds: [], targetId: '7', action: 'pick', subjectsById, limits }).ok).toBe(false);
  });

  it('validates student group picks (OFFERING_NO_GROUP, PICK_GROUP_CLASH, PICK_LIMIT_EXCEEDED)', () => {
    const subjectsById = new Map<string, StudentGroupPickSubject>([
      ['1', { creditHours: 3, effectiveGroup: 1 }],
      ['2', { creditHours: 3, effectiveGroup: 1 }],
      ['3', { creditHours: 3, effectiveGroup: 'NONE' }],
      ['4', { creditHours: 3, effectiveGroup: 'NONE' }],
      ['5', { creditHours: 3, effectiveGroup: null }],
    ]);
    const limits = { maxSubjects: 2, maxCredits: 9 };

    // New pick on Not set -> OFFERING_NO_GROUP
    expect(validateStudentGroupPicks({ pickedIds: ['5'], previouslySavedIds: [], subjectsById, limits }))
      .toMatchObject({ ok: false, code: 'OFFERING_NO_GROUP' });

    // Previously saved pick on Not set -> allowed to remain
    expect(validateStudentGroupPicks({ pickedIds: ['5'], previouslySavedIds: ['5'], subjectsById, limits }))
      .toEqual({ ok: true });

    // Two picks in Group 1 -> PICK_GROUP_CLASH
    expect(validateStudentGroupPicks({ pickedIds: ['1', '2'], previouslySavedIds: [], subjectsById, limits }))
      .toMatchObject({ ok: false, code: 'PICK_GROUP_CLASH' });

    // Two picks in No class within limits -> allowed
    expect(validateStudentGroupPicks({ pickedIds: ['3', '4'], previouslySavedIds: [], subjectsById, limits }))
      .toEqual({ ok: true });

    // Two No class + one Group 1 exceeds maxSubjects=2 -> PICK_LIMIT_EXCEEDED
    expect(validateStudentGroupPicks({ pickedIds: ['1', '3', '4'], previouslySavedIds: [], subjectsById, limits }))
      .toMatchObject({ ok: false, code: 'PICK_LIMIT_EXCEEDED' });
  });

  it('formats decision audit changes for moves, grouped approvals, removals and legacy rows', () => {
    expect(formatDecisionAuditChange({ beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 2, afterGroup: 1 }))
      .toBe('Group 2 → Group 1');
    expect(formatDecisionAuditChange({ beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 1 }))
      .toBe('Not set → Group 1');
    expect(formatDecisionAuditChange({ beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 1, afterGroup: 'NONE' }))
      .toBe('Group 1 → No group');
    expect(formatDecisionAuditChange({ beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 2 }))
      .toBe('Pending → Approved (Group 2)');
    expect(formatDecisionAuditChange({ beforeStatus: 'REMOVED', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: 'NONE' }))
      .toBe('Not offered → Approved (No group)');
    expect(formatDecisionAuditChange({ beforeStatus: 'APPROVED', afterStatus: 'REMOVED', beforeGroup: 2, afterGroup: null }))
      .toBe('Approved (Group 2) → Not offered');
    expect(formatDecisionAuditChange({ beforeStatus: 'PENDING', afterStatus: 'APPROVED', beforeGroup: null, afterGroup: null }))
      .toBe('Pending → Approved');
  });
});
