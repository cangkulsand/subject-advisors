import { describe, expect, it, vi } from 'vitest';
import { createOfferingDecisionsRepository } from './decisions-repository';

const row = (recordedBy: string, admin: boolean) => ({ audit_id: 1, subject_id: 3, subject_code: 'SECJ1013', subject_name: 'Programming', before_status: 'PENDING',
  after_status: 'OFFERED', import_batch_id: null, affected_picks: 0, recorded_by: recordedBy, recorded_at: '2026-11-22T00:00:00.000Z', recorded_by_admin: admin });

describe('offering decision audit: System Admin marker (S3-P004-033)', () => {
  it('marks entries whose recorder holds SYSTEM_ADMIN, read in the same query', async () => {
    const query = vi.fn(async () => [row('user_admin', true), row('user_coordinator', false)]);
    const repository = createOfferingDecisionsRepository(query as never, vi.fn() as never);
    const entries = await repository.listAudit({ programmeId: 5, learningCentreId: 2, targetSemesterId: 4 }, 10, null);
    expect(entries.map(entry => [entry.recordedBy, entry.recordedByAdmin])).toEqual([['user_admin', true], ['user_coordinator', false]]);
    const sql = String((query.mock.calls[0] as unknown[])[0]);
    expect(sql).toMatch(/app_role\s*=\s*'SYSTEM_ADMIN'/);
    expect(sql).toMatch(/clerk_user_id\s*=\s*a\.recorded_by/);
    // A coordinator who still holds an old (unusable) SYSTEM_ADMIN membership is not marked (S3-P004-033 review).
    expect(sql).toMatch(/NOT EXISTS[\s\S]*app_role\s*=\s*'COORDINATOR'/);
  });
});

describe('subject request SQL (S4-P004-004)', () => {
  const scope = { programmeId: 5, learningCentreId: 2, targetSemesterId: 4 };
  it('counts and lists only the given scope, parameterized', async () => {
    const query = vi.fn(async () => [] as Record<string, unknown>[]);
    const repository = createOfferingDecisionsRepository(query as never, vi.fn() as never);
    await repository.requestCounts(scope);
    await repository.requests(scope, 101);
    await repository.reply(scope, 101);
    for (const call of query.mock.calls as unknown as Array<[string, unknown[]]>) {
      expect(call[0]).toMatch(/programme_id = \$1::integer AND [a-z.]*learning_centre_id = \$2::integer AND [a-z.]*semester_id = \$3::integer/);
      expect(call[1].slice(0, 3)).toEqual([5, 2, 4]);
    }
    expect((query.mock.calls as unknown as Array<[string, unknown[]]>)[1]![1]).toEqual([5, 2, 4, 101]);
  });
  it('setReply upserts on the scope and subject; deleteReply removes it', async () => {
    const query = vi.fn(async () => [] as Record<string, unknown>[]);
    const repository = createOfferingDecisionsRepository(query as never, vi.fn() as never);
    await repository.setReply(scope, 101, 'No lecturer', 'user_coord');
    await repository.deleteReply(scope, 101);
    const [put, del] = query.mock.calls as unknown as Array<[string, unknown[]]>;
    expect(put![0]).toMatch(/INSERT INTO public\.offering_request_reply[\s\S]*ON CONFLICT \(programme_id, learning_centre_id, semester_id, subject_id\) DO UPDATE/);
    expect(put![1]).toEqual([5, 2, 4, 101, 'No lecturer', 'user_coord']);
    expect(del![0]).toMatch(/DELETE FROM public\.offering_request_reply WHERE/);
    expect(del![1]).toEqual([5, 2, 4, 101]);
  });
});

describe('offering groups SQL (S4-P004-027)', () => {
  const scope = { programmeId: 5, learningCentreId: 2, targetSemesterId: 4 };
  it('decide checks both status and group_no, keeps picks on APPROVED -> APPROVED moves, and audits before_group/after_group', async () => {
    const transaction = vi.fn(async (statements: Array<{ text: string; values: unknown[] }>) =>
      statements.map((_, idx) => idx === statements.length - 1 ? [{ audit_id: 9, affected_picks: 0, clashing_students: 2 }] : []),
    );
    const repository = createOfferingDecisionsRepository(vi.fn() as never, transaction as never);
    const outcome = await repository.decide({
      scope, subjectId: 101, expectedStatus: 'APPROVED', status: 'APPROVED',
      expectedGroup: 2, group: 1, maxSubjects: 3, actor: 'user_coord', importBatchId: null,
    });
    expect(outcome).toEqual({
      beforeStatus: 'APPROVED', afterStatus: 'APPROVED', beforeGroup: 2, afterGroup: 1, affectedPicks: 0, clashingStudents: 2,
    });
    const stmts = transaction.mock.calls[0]![0];
    expect(stmts[1]!.text).toMatch(/cur\.group_no IS NOT DISTINCT FROM \$6::smallint/);
    expect(stmts[2]!.text).toMatch(/group_no = EXCLUDED\.group_no/);
    expect(stmts[3]!.text).toMatch(/before_group, after_group/);
    expect(stmts[3]!.text).not.toMatch(/DELETE FROM public\.semester_offering/);
  });

  it('moveImpact queries picked_count and clashing_students parameterized for the scope and target group', async () => {
    const query = vi.fn(async () => [{ picked_count: 14, clashing_students: 3 }]);
    const repository = createOfferingDecisionsRepository(query as never, vi.fn() as never);
    expect(await repository.moveImpact(scope, 101, 1)).toEqual({ pickedCount: 14, clashingStudents: 3 });
    expect((query.mock.calls[0] as unknown[])[1]).toEqual([5, 2, 4, 101, 1]);
  });
});
