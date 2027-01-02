import { describe, expect, it } from 'vitest';
import type { OfferingSubject } from './offerings';
import type { EligibilityHistory } from './eligibility';
import {
  compareRequestPriority, requestAcademicStatus, requestableSubjects, subjectRequestStatus, validateCreateSubjectRequest,
  SUBJECT_REQUEST_NOTICE, SUBJECT_REQUEST_REASON_LABELS, SUBJECT_REQUEST_REASONS, SUBJECT_REQUEST_STATUS_LABELS,
} from './subject-requests';

type Curriculum = OfferingSubject & { includeInOfferingForecast: boolean };
const subject = (id: number, code: string, extra: Partial<Curriculum> = {}): Curriculum => ({
  curriculumSubjectId: String(id), subjectId: String(100 + id), code, name: 'Name ' + code, creditHours: 3,
  prerequisites: { status: 'available', items: [] }, includeInOfferingForecast: true, ...extra,
});
const curriculum: Curriculum[] = [
  subject(1, 'SECA1013'),
  subject(2, 'SECB2013', { prerequisites: { status: 'available', items: [{ requiredCurriculumSubjectId: '1', requirementType: 'MANDATORY' }] } }),
  subject(3, 'SECC1013'), // approved
  subject(4, 'SECD1013'), // taken
  subject(5, 'SECE1013', { includeInOfferingForecast: false }),
  subject(6, 'ULAB1022', { creditHours: 2 }), // short-semester only
  subject(7, 'SECF1013'), // already requested
  subject(8, 'SECG1013'), // removed by the coordinator: not approved, so still requestable
];
const history: EligibilityHistory = { status: 'available', records: [{ subjectId: '104', status: 'COMPLETED', recognizedCredits: 3 }] };
const input = (extra: Partial<Parameters<typeof requestableSubjects>[0]> = {}) => ({
  curriculum, catalogue: curriculum, history, approvedSubjectIds: new Set(['103']), requestedSubjectIds: new Set(['107']),
  semesterNo: 2 as const, otherCounts: new Map([['108', 4]]), ...extra,
});

describe('request history summaries', () => {
  it('keeps uncertain attempts unknown and uses the saved outcome for a retake', () => {
    const failed = { subjectId: '101', semesterId: '1', status: 'FAILED' as const, recognizedCredits: 0 };
    const passed = { ...failed, status: 'COMPLETED' as const, recognizedCredits: 3 };
    expect(requestAcademicStatus('101', { status: 'unavailable' })).toBe('UNKNOWN');
    expect(requestAcademicStatus('101', { status: 'available', records: [failed, passed] })).toBe('UNKNOWN');
    expect(requestAcademicStatus('101', { status: 'available', records: [failed, { ...passed, semesterId: '2' }] })).toBe('PASSED');
  });
});

describe('requestable subjects (S4-P004-004)', () => {
  it('excludes taken, approved, already requested, excluded from offering and wrong semester type; keeps removed ones', () => {
    expect(requestableSubjects(input()).map(s => s.code)).toEqual(['SECA1013', 'SECB2013', 'SECG1013']);
  });
  it('treats a dated retake that was later completed as taken', () => {
    const retake: EligibilityHistory = { status: 'available', records: [
      { subjectId: '104', semesterId: '1', status: 'FAILED', recognizedCredits: 0 },
      { subjectId: '104', semesterId: '2', status: 'COMPLETED', recognizedCredits: 3 },
    ] };
    expect(requestableSubjects(input({ history: retake })).map(s => s.code)).toEqual(['SECA1013', 'SECB2013', 'SECG1013']);
  });
  it('gives a prerequisite notice only when the subject is not Eligible', () => {
    const [a, b] = requestableSubjects(input());
    expect(a!.prerequisiteNotice).toEqual([]);
    expect(b!.prerequisiteNotice.length).toBe(1);
    expect(b!.prerequisiteNotice[0]).toContain('SECA1013');
  });
  it('counts other students, 0 when nobody else asked', () => {
    const result = requestableSubjects(input());
    expect(result.find(s => s.code === 'SECG1013')!.otherRequests).toBe(4);
    expect(result.find(s => s.code === 'SECA1013')!.otherRequests).toBe(0);
  });
  it('sorts by code and carries ids and credits', () => {
    expect(requestableSubjects(input())[0]).toEqual({ subjectId: '101', curriculumSubjectId: '1', code: 'SECA1013', name: 'Name SECA1013', creditHours: 3, prerequisiteNotice: [], otherRequests: 0 });
  });
});

describe('request status (S4-P004-004)', () => {
  it('approval wins over a decline', () => {
    expect(subjectRequestStatus({ decision: 'APPROVED', declined: true, phase: 'OPEN' })).toBe('ACCEPTED');
    expect(subjectRequestStatus({ decision: 'APPROVED', declined: false, phase: 'CLOSED' })).toBe('ACCEPTED');
  });
  it('a decline gives DECLINED, also after closing', () => {
    expect(subjectRequestStatus({ decision: 'REMOVED', declined: true, phase: 'OPEN' })).toBe('DECLINED');
    expect(subjectRequestStatus({ decision: 'PENDING', declined: true, phase: 'CLOSED' })).toBe('DECLINED');
  });
  it('closed without an answer is NOT_OFFERED; otherwise WAITING for pending and removed alike', () => {
    expect(subjectRequestStatus({ decision: 'PENDING', declined: false, phase: 'CLOSED' })).toBe('NOT_OFFERED');
    expect(subjectRequestStatus({ decision: 'PENDING', declined: false, phase: 'OPEN' })).toBe('WAITING');
    expect(subjectRequestStatus({ decision: 'REMOVED', declined: false, phase: 'OPEN' })).toBe('WAITING');
  });
});

describe('validate a new request (S4-P004-004)', () => {
  it('accepts a valid body, trims notes and turns blank notes into null', () => {
    expect(validateCreateSubjectRequest({ subjectId: '12', reason: 'GRADUATION', notes: '  evenings  ' })).toEqual({ ok: true, value: { subjectId: '12', reason: 'GRADUATION', notes: 'evenings' } });
    expect(validateCreateSubjectRequest({ subjectId: '12', reason: 'INTEREST', notes: '   ' })).toEqual({ ok: true, value: { subjectId: '12', reason: 'INTEREST', notes: null } });
    expect(validateCreateSubjectRequest({ subjectId: '12', reason: 'INTEREST' })).toEqual({ ok: true, value: { subjectId: '12', reason: 'INTEREST', notes: null } });
  });
  it('refuses unknown keys, bad ids, unknown reasons and long notes', () => {
    for (const body of [null, [], { subjectId: '12', reason: 'INTEREST', extra: 1 }, { reason: 'INTEREST' }, { subjectId: 'x1', reason: 'INTEREST' },
      { subjectId: '0', reason: 'INTEREST' }, { subjectId: 12, reason: 'INTEREST' }, { subjectId: '12', reason: 'OTHER' },
      { subjectId: '12', reason: 'INTEREST', notes: 'a'.repeat(501) }, { subjectId: '12', reason: 'INTEREST', notes: 5 }]) {
      expect(validateCreateSubjectRequest(body).ok, JSON.stringify(body)).toBe(false);
    }
    expect(validateCreateSubjectRequest({ subjectId: '12', reason: 'INTEREST', notes: 'a'.repeat(500) }).ok).toBe(true);
  });
});

describe('priority and copy (S4-P004-004)', () => {
  it('graduation first, then repeating, then the rest; ties oldest first', () => {
    const rows = [
      { reason: 'INTEREST' as const, createdAt: '2026-12-01T00:00:00Z' }, { reason: 'REPEATING' as const, createdAt: '2026-12-02T00:00:00Z' },
      { reason: 'TIMETABLE' as const, createdAt: '2026-11-30T00:00:00Z' }, { reason: 'GRADUATION' as const, createdAt: '2026-12-03T00:00:00Z' },
      { reason: 'GRADUATION' as const, createdAt: '2026-12-01T00:00:00Z' },
    ];
    expect([...rows].sort(compareRequestPriority).map(r => r.reason + ' ' + r.createdAt.slice(0, 10))).toEqual([
      'GRADUATION 2026-12-01', 'GRADUATION 2026-12-03', 'REPEATING 2026-12-02', 'TIMETABLE 2026-11-30', 'INTEREST 2026-12-01']);
  });
  it('labels', () => {
    expect(SUBJECT_REQUEST_REASONS).toEqual(['GRADUATION', 'REPEATING', 'PREREQUISITE', 'TIMETABLE', 'INTEREST']);
    expect(SUBJECT_REQUEST_REASON_LABELS).toEqual({
      GRADUATION: { label: 'Required for graduation this semester', tag: 'Highest priority' },
      REPEATING: { label: 'Failed / repeating subject', tag: 'High priority' },
      PREREQUISITE: { label: "Prerequisite for next semester's subjects", tag: null },
      TIMETABLE: { label: 'Timetable clash with current available sections', tag: null },
      INTEREST: { label: 'Elective / personal interest', tag: null },
    });
    expect(SUBJECT_REQUEST_STATUS_LABELS).toEqual({ WAITING: 'Waiting', ACCEPTED: 'Accepted', DECLINED: 'Declined', NOT_OFFERED: 'Not offered' });
    expect(SUBJECT_REQUEST_NOTICE).toBe("A request doesn't guarantee the subject will be offered.");
  });
});
