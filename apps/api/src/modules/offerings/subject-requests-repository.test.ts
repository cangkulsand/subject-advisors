import { describe, expect, it, vi } from 'vitest';
import { createSubjectRequestsRepository } from './subject-requests-repository';

describe('subject requests SQL (S4-P004-005)', () => {
  it('reads the student\'s requests with the decision and decline of the request\'s own scope', async () => {
    const query = vi.fn(async () => [{ request_id: 9, subject_id: 102, subject_code: 'SECB1013', subject_name: 'B', semester_id: 204, reason: 'GRADUATION', notes: null,
      created_at: '2026-12-02T00:00:00.000Z', decision: 'APPROVED', remark: 'x' }]);
    const repository = createSubjectRequestsRepository(query);
    expect(await repository.forStudent('301', '204')).toEqual([{ requestId: '9', subjectId: '102', code: 'SECB1013', name: 'B', semesterId: '204', reason: 'GRADUATION', notes: null,
      createdAt: '2026-12-02T00:00:00.000Z', decision: 'APPROVED', remark: 'x' }]);
    const [sql, values] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(values).toEqual(['301', '204']);
    expect(sql).toMatch(/LEFT JOIN offering_decision d ON d\.programme_id = r\.programme_id AND d\.learning_centre_id = r\.learning_centre_id AND d\.semester_id = r\.semester_id AND d\.subject_id = r\.subject_id/);
    expect(sql).toMatch(/LEFT JOIN offering_request_reply/);
    expect(sql).toMatch(/WHERE r\.student_id = \$1 AND r\.semester_id = \$2/);
  });

  it('counts other students in the scope only', async () => {
    const query = vi.fn(async () => [{ subject_id: 101, request_count: 2 }]);
    expect(await createSubjectRequestsRepository(query).otherCounts({ programmeId: '501', learningCentreId: '601', semesterId: '204' }, '301')).toEqual(new Map([['101', 2]]));
    const [sql, values] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(values).toEqual(['501', '601', '204', '301']);
    expect(sql).toMatch(/student_id <> \$4/);
  });

  it('creates once and reports a duplicate without throwing', async () => {
    const query = vi.fn(async () => [{ request_id: 10, created_at: '2026-12-03T00:00:00.000Z' }]);
    const repository = createSubjectRequestsRepository(query);
    const row = { studentId: '301', programmeId: '501', learningCentreId: '601', semesterId: '204', subjectId: '101', reason: 'INTEREST' as const, notes: null };
    expect(await repository.create(row)).toEqual({ requestId: '10', createdAt: '2026-12-03T00:00:00.000Z' });
    const [sql, values] = query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/ON CONFLICT ON CONSTRAINT offering_request_student_subject_unique DO NOTHING/);
    expect(values).toEqual(['301', '501', '601', '204', '101', 'INTEREST', null]);
    query.mockResolvedValueOnce([]);
    expect(await repository.create(row)).toBe('DUPLICATE');
  });

  it('removes only the student\'s own request', async () => {
    const query = vi.fn(async () => [{ request_id: 9 }]);
    const repository = createSubjectRequestsRepository(query);
    expect(await repository.remove('301', '9')).toBe(true);
    expect((query.mock.calls[0] as unknown as [string, unknown[]])[1]).toEqual(['9', '301']);
    query.mockResolvedValueOnce([]);
    expect(await repository.remove('301', '9')).toBe(false);
  });
});
