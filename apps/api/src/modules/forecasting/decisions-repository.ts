import type { ClassType, ForecastScope } from '../../../../../packages/shared/src/forecasting/contracts';
import type { OfferingDecisionAuditEntry, OfferingDecisionStatus, SubjectRequestDashboard } from '../../../../../packages/shared/src/forecasting/offering-decisions';
import { effectiveOfferingGroup, offeringGroupFromDb, offeringGroupToDb } from '../../../../../packages/shared/src/offerings/groups';
import type { SubjectRequestReason } from '../../../../../packages/shared/src/offerings/subject-requests';
import { REQUEST_FROM, REQUEST_WHERE } from './request-scope';
import { groupTransaction } from './group-transaction';
import { DECISION_GUARD_STALE, mapForecastingDatabaseError } from './errors';
import type { DecisionRow, OfferingDecisionsRepository, PickerRow, StudentPickRow } from './decisions-contracts';
import type { ForecastingQuery, ForecastingStatement, ForecastingTransaction } from './repository';

const integer = (value: unknown): number => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error('Unexpected numeric database value');
  return number;
};
const text = (value: unknown): string => String(value ?? '');
const isoSql = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const groupFromRow = (value: unknown) => offeringGroupFromDb(value == null ? null : integer(value));

// Student picks of one scope: the semester's picks of students at the centre whose curriculum belongs to the programme ($1 programme, $2 centre, $3 semester).
const PICKS_FROM = `FROM public.semester_offering o
  JOIN public.student_profile p ON p.student_id = o.student_id
  JOIN public.curriculum c ON c.curriculum_id = p.curriculum_id
  JOIN public.curriculum_subject cs ON cs.curriculum_subject_id = o.curriculum_subject_id
  WHERE o.semester_id = $3::integer AND c.programme_id = $1::integer AND p.learning_centre_id = $2::integer`;

const SUBJECT_CATEGORY_LATERAL = `LEFT JOIN LATERAL (
  SELECT cs.subject_category, bool_or(
    NOT EXISTS (SELECT 1 FROM public.subject_semester_rule sr WHERE sr.curriculum_subject_id=cs.curriculum_subject_id)
    OR EXISTS (SELECT 1 FROM public.subject_semester_rule sr WHERE sr.curriculum_subject_id=cs.curriculum_subject_id AND sr.semester_type='NORMAL')
  ) OVER () AS runs_normally
  FROM public.curriculum_subject cs
  JOIN public.curriculum c ON c.curriculum_id = cs.curriculum_id
  WHERE c.programme_id = $1::integer AND cs.subject_id = s.subject_id
  ORDER BY (coalesce(upper(c.status), 'ACTIVE') = 'ACTIVE') DESC, c.effective_year DESC NULLS LAST, c.curriculum_id DESC
  LIMIT 1
) cat ON true`;

const SCOPED = 'programme_id = $1::integer AND learning_centre_id = $2::integer AND semester_id = $3::integer';

const requestRow = (row: Record<string, unknown>) => ({
  requestId: integer(row.request_id), studentId: integer(row.student_id), studentName: text(row.student_name),
  matricNo: typeof row.matric_no === 'string' && row.matric_no.trim() ? row.matric_no.trim() : null,
  reason: text(row.reason) as SubjectRequestReason, notes: typeof row.notes === 'string' ? row.notes : null, createdAt: text(row.created_at),
});

export function createOfferingDecisionsRepository(query: ForecastingQuery, transaction: ForecastingTransaction): OfferingDecisionsRepository {
  const guarded = async <T>(operation: () => Promise<T>): Promise<T> => {
    try { return await operation(); } catch (error) { throw mapForecastingDatabaseError(error, 'decision'); }
  };

  return {
    get: (scope: ForecastScope) => guarded(async () => {
      const rows = await query(`SELECT d.subject_id, s.subject_code, s.subject_name, s.credit_hours, s.class_type, s.has_scheduled_class, d.status, d.group_no, cat.subject_category, (cat.runs_normally IS FALSE OR (NOT s.has_scheduled_class AND NOT s.include_in_offering_forecast)) AS outside_normal_scope, d.decided_by, ${isoSql('d.decided_at')} AS decided_at
        FROM public.offering_decision d JOIN public.subject s ON s.subject_id = d.subject_id
        ${SUBJECT_CATEGORY_LATERAL}
        WHERE d.programme_id = $1::integer AND d.learning_centre_id = $2::integer AND d.semester_id = $3::integer ORDER BY s.subject_code`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId]);
      return rows.map((row): DecisionRow => ({
        subjectId: integer(row.subject_id), subjectCode: text(row.subject_code), subjectName: text(row.subject_name), creditHours: Number(row.credit_hours),
        classType: (row.class_type == null ? null : text(row.class_type)) as ClassType, status: text(row.status) as 'APPROVED' | 'REMOVED',
        group: groupFromRow(row.group_no),
        ...(row.subject_category !== undefined ? { subjectCategory: row.subject_category == null ? null : text(row.subject_category) } : {}),
        ...(row.outside_normal_scope === true ? { outsideNormalScope: true } : {}),
        ...(row.has_scheduled_class !== undefined ? { hasScheduledClass: row.has_scheduled_class !== false } : {}),
        decidedBy: text(row.decided_by), decidedAt: text(row.decided_at),
      }));
    }),

    applyGroups: input => guarded(async () => {
      await transaction(groupTransaction(input, PICKS_FROM, SCOPED, isoSql('decided_at')));
    }),

    decide: (input) => guarded(async () => {
      const { scope } = input;
      const key = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, input.subjectId];
      const where = `${SCOPED} AND subject_id = $4::integer`;
      const expectedGroupDb = offeringGroupToDb(input.expectedGroup);
      const afterGroupDb = offeringGroupToDb(input.group);
      const leavingApproved = input.expectedStatus === 'APPROVED' && input.status !== 'APPROVED';
      const statements: ForecastingStatement[] = [
        // There is no row to lock while a subject is Pending, so concurrent writers of one subject are serialised by an advisory lock.
        { text: 'SELECT pg_advisory_xact_lock(hashtext($1::text)) AS locked', values: [key.join(':')] },
        // Its own statement, so it runs on a fresh snapshot after the lock was granted; the failing cast is evaluated only on mismatch.
        // The cast input must include the row value: a constant-only cast is folded (and fails) at plan time, before CASE is evaluated.
        // When max_subjects was lowered below a stored group_no, expectedGroup=NULL ("Not set") also matches cur.group_no > maxSubjects.
        {
          text: `SELECT CASE
              WHEN EXISTS (SELECT 1 FROM public.subject s WHERE s.subject_id=$4 AND s.has_scheduled_class
                AND EXISTS (SELECT 1 FROM public.curriculum_subject cs JOIN public.curriculum c USING(curriculum_id)
                  WHERE c.programme_id=$1 AND cs.subject_id=s.subject_id AND
                    (NOT EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id)
                     OR EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id AND r.semester_type='NORMAL')))
                FOR SHARE)
                AND cur.status = $5::text AND (
                cur.group_no IS NOT DISTINCT FROM $6::smallint
                OR ($5::text = 'APPROVED' AND $6::smallint IS NULL AND cur.group_no > $7::smallint)
              ) THEN 0
              ELSE ('${DECISION_GUARD_STALE}:' || cur.status || ':' || coalesce(cur.group_no::text, 'null'))::integer
            END AS ok
            FROM (
              SELECT coalesce((SELECT status FROM public.offering_decision WHERE ${where}), 'PENDING') AS status,
                     (SELECT group_no FROM public.offering_decision WHERE ${where}) AS group_no
            ) cur`,
          values: [...key, input.expectedStatus, expectedGroupDb, input.maxSubjects],
        },
        input.status === 'PENDING'
          ? { text: `DELETE FROM public.offering_decision WHERE ${where}`, values: key }
          : {
            text: `INSERT INTO public.offering_decision(programme_id, learning_centre_id, semester_id, subject_id, status, group_no, decided_by)
              VALUES ($1::integer, $2::integer, $3::integer, $4::integer, $5::text, $6::smallint, $7::text)
              ON CONFLICT (programme_id, learning_centre_id, semester_id, subject_id)
              DO UPDATE SET status = EXCLUDED.status, group_no = EXCLUDED.group_no, decided_by = EXCLUDED.decided_by, decided_at = now()`,
            values: [...key, input.status, afterGroupDb, input.actor],
          },
        // Leaving APPROVED (to REMOVED or back to PENDING) withdraws scoped picks and records withdrawals.
        // Staying APPROVED (group move) keeps picks intact and counts students who now have a clash in the target group.
        leavingApproved
          ? {
            text: `WITH scoped AS (SELECT o.offering_id, o.student_id ${PICKS_FROM} AND cs.subject_id = $4::integer),
              a AS (INSERT INTO public.offering_decision_audit(programme_id, learning_centre_id, semester_id, subject_id, before_status, after_status, before_group, after_group, import_batch_id, affected_picks, recorded_by)
                VALUES ($1::integer, $2::integer, $3::integer, $4::integer, $5::text, $6::text, $7::smallint, $8::smallint, $9::integer, (SELECT count(*) FROM scoped), $10::text) RETURNING audit_id),
              gone AS (DELETE FROM public.semester_offering o USING scoped WHERE o.offering_id = scoped.offering_id RETURNING o.student_id),
              w AS (INSERT INTO public.offering_pick_withdrawal(audit_id, student_id, semester_id, subject_id)
                SELECT a.audit_id, gone.student_id, $3::integer, $4::integer FROM a, gone RETURNING withdrawal_id)
              SELECT (SELECT audit_id FROM a) AS audit_id, (SELECT count(*) FROM w)::int AS affected_picks, 0 AS clashing_students`,
            values: [...key, input.expectedStatus, input.status, expectedGroupDb, afterGroupDb, input.importBatchId, input.actor],
          }
          : {
            text: `WITH a AS (
                INSERT INTO public.offering_decision_audit(programme_id, learning_centre_id, semester_id, subject_id, before_status, after_status, before_group, after_group, import_batch_id, affected_picks, recorded_by)
                VALUES ($1::integer, $2::integer, $3::integer, $4::integer, $5::text, $6::text, $7::smallint, $8::smallint, $9::integer, 0, $10::text)
                RETURNING audit_id
              )
              SELECT (SELECT audit_id FROM a) AS audit_id, 0 AS affected_picks,
                CASE WHEN $6::text <> 'APPROVED' OR $8::smallint IS NULL OR $8::smallint = 0 THEN 0
                ELSE (
                  SELECT count(DISTINCT o.student_id)::int ${PICKS_FROM} AND cs.subject_id = $4::integer
                    AND EXISTS (
                      SELECT 1 FROM public.semester_offering o2
                      JOIN public.curriculum_subject cs2 ON cs2.curriculum_subject_id = o2.curriculum_subject_id AND cs2.curriculum_id = p.curriculum_id
                      JOIN public.offering_decision d2 ON d2.programme_id = $1::integer AND d2.learning_centre_id = $2::integer AND d2.semester_id = $3::integer
                        AND d2.subject_id = cs2.subject_id AND d2.status = 'APPROVED' AND d2.group_no = $8::smallint
                      WHERE o2.student_id = o.student_id AND o2.semester_id = $3::integer AND cs2.subject_id <> $4::integer
                    )
                ) END AS clashing_students`,
            values: [...key, input.expectedStatus, input.status, expectedGroupDb, afterGroupDb, input.importBatchId, input.actor],
          },
      ];
      const results = await transaction(statements);
      const last = results[results.length - 1]?.[0];
      if (!last || last.audit_id == null) throw new Error('Decision audit was not returned');
      return {
        beforeStatus: input.expectedStatus,
        afterStatus: input.status,
        beforeGroup: input.expectedGroup,
        afterGroup: input.group,
        affectedPicks: integer(last.affected_picks),
        clashingStudents: integer(last.clashing_students ?? 0),
      };
    }),

    moveImpact: (scope, subjectId, group) => guarded(async () => {
      const groupDb = offeringGroupToDb(group);
      const rows = await query(`SELECT
          count(DISTINCT o.student_id)::int AS picked_count,
          CASE WHEN $5::smallint = 0 THEN 0
          ELSE count(DISTINCT CASE WHEN EXISTS (
            SELECT 1 FROM public.semester_offering o2
            JOIN public.curriculum_subject cs2 ON cs2.curriculum_subject_id = o2.curriculum_subject_id AND cs2.curriculum_id = p.curriculum_id
            JOIN public.offering_decision d2 ON d2.programme_id = $1::integer AND d2.learning_centre_id = $2::integer AND d2.semester_id = $3::integer
              AND d2.subject_id = cs2.subject_id AND d2.status = 'APPROVED' AND d2.group_no = $5::smallint
            WHERE o2.student_id = o.student_id AND o2.semester_id = $3::integer AND cs2.subject_id <> $4::integer
          ) THEN o.student_id END)::int END AS clashing_students
        ${PICKS_FROM} AND cs.subject_id = $4::integer`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId, groupDb]);
      const row = rows[0];
      return {
        pickedCount: row ? integer(row.picked_count ?? 0) : 0,
        clashingStudents: row ? integer(row.clashing_students ?? 0) : 0,
      };
    }),

    listAudit: (scope, limit, beforeAuditId) => guarded(async () => {
      const rows = await query(`SELECT a.audit_id, a.subject_id, s.subject_code, s.subject_name, a.before_status, a.after_status, a.before_group, a.after_group, a.import_batch_id, a.affected_picks,
          a.recorded_by, ${isoSql('a.recorded_at')} AS recorded_at,
          (EXISTS (SELECT 1 FROM public.user_access_assignment u JOIN public.user_role_assignment r USING(access_assignment_id)
             WHERE u.clerk_user_id = a.recorded_by AND r.app_role = 'SYSTEM_ADMIN')
           AND NOT EXISTS (SELECT 1 FROM public.user_access_assignment u JOIN public.user_role_assignment r USING(access_assignment_id)
             WHERE u.clerk_user_id = a.recorded_by AND r.app_role = 'COORDINATOR')) AS recorded_by_admin
        FROM public.offering_decision_audit a JOIN public.subject s ON s.subject_id = a.subject_id
        WHERE a.programme_id = $1::integer AND a.learning_centre_id = $2::integer AND a.semester_id = $3::integer AND ($4::bigint IS NULL OR a.audit_id < $4::bigint)
        ORDER BY a.audit_id DESC LIMIT $5::integer`, [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, beforeAuditId, limit]);
      return rows.map((row): OfferingDecisionAuditEntry => ({
        auditId: integer(row.audit_id), scope: { ...scope }, subjectId: integer(row.subject_id), subjectCode: text(row.subject_code), subjectName: text(row.subject_name),
        beforeStatus: text(row.before_status) as OfferingDecisionStatus, afterStatus: text(row.after_status) as OfferingDecisionStatus,
        beforeGroup: groupFromRow(row.before_group), afterGroup: groupFromRow(row.after_group),
        importBatchId: row.import_batch_id == null ? null : integer(row.import_batch_id), affectedPicks: integer(row.affected_picks),
        recordedBy: text(row.recorded_by), recordedByAdmin: row.recorded_by_admin === true, recordedAt: text(row.recorded_at),
      }));
    }),

    pickCounts: (scope) => guarded(async () => {
      const rows = await query(`SELECT cs.subject_id, count(DISTINCT o.student_id)::int AS pick_count ${PICKS_FROM} GROUP BY cs.subject_id ORDER BY cs.subject_id`,
        [scope.programmeId, scope.learningCentreId, scope.targetSemesterId]);
      return rows.map((row) => ({ subjectId: integer(row.subject_id), pickCount: integer(row.pick_count) }));
    }),

    // Student Picks (S4-P004-015): the roster comes from the profiles, so students who picked nothing are listed too.
    // Same students as the live forecast: an ACTIVE access assignment holding the STUDENT role (review fix). Picks only count
    // from the student's own curriculum, so a programme change after selection closed cannot show the old programme's subjects.
    studentPicks: (scope) => guarded(async () => {
      const [rows, semester] = await Promise.all([
        query(`SELECT p.student_id, p.student_name, p.matric_no, s.subject_id, s.subject_code, s.subject_name, s.credit_hours, d.group_no
          FROM public.student_profile p
          JOIN public.curriculum c ON c.curriculum_id = p.curriculum_id
          LEFT JOIN public.semester_offering o ON o.student_id = p.student_id AND o.semester_id = $3::integer
          LEFT JOIN public.curriculum_subject cs ON cs.curriculum_subject_id = o.curriculum_subject_id AND cs.curriculum_id = p.curriculum_id
          LEFT JOIN public.subject s ON s.subject_id = cs.subject_id
          LEFT JOIN public.offering_decision d ON d.programme_id = $1::integer AND d.learning_centre_id = $2::integer
            AND d.semester_id = $3::integer AND d.subject_id = cs.subject_id AND d.status = 'APPROVED'
          WHERE c.programme_id = $1::integer AND p.learning_centre_id = $2::integer
            AND EXISTS (SELECT 1 FROM public.user_access_assignment ua JOIN public.user_role_assignment ur ON ur.access_assignment_id = ua.access_assignment_id
              WHERE ua.clerk_user_id = p.clerk_user_id AND ua.access_status = 'ACTIVE' AND ur.app_role = 'STUDENT')
          ORDER BY p.student_name, p.student_id, s.subject_code`, [scope.programmeId, scope.learningCentreId, scope.targetSemesterId]),
        query('SELECT max_subjects, max_credits FROM public.academic_semester WHERE semester_id = $1::integer', [scope.targetSemesterId]),
      ]);
      const limit = semester[0];
      const limits = limit && limit.max_subjects != null && limit.max_credits != null ? { maxSubjects: integer(limit.max_subjects), maxCredits: integer(limit.max_credits) } : null;
      const students = new Map<number, StudentPickRow>();
      for (const row of rows) {
        const studentId = integer(row.student_id);
        let student = students.get(studentId);
        if (!student) {
          student = { studentId, studentName: text(row.student_name), matricNo: typeof row.matric_no === 'string' && row.matric_no.trim() ? row.matric_no.trim() : null, picks: [] };
          students.set(studentId, student);
        }
        if (row.subject_id != null) {
          student.picks.push({
            subjectId: integer(row.subject_id), subjectCode: text(row.subject_code), subjectName: text(row.subject_name), creditHours: Number(row.credit_hours),
            group: effectiveOfferingGroup(groupFromRow(row.group_no), limits?.maxSubjects),
          });
        }
      }
      return { limits, students: [...students.values()] };
    }),

    pickers: (scope, subjectId) => guarded(async () => {
      const rows = await query(`SELECT DISTINCT p.student_id, p.student_name, p.matric_no,
          EXISTS (
            SELECT 1
            FROM public.offering_decision d1
            JOIN public.academic_semester sem ON sem.semester_id = $3::integer
            JOIN public.semester_offering o2 ON o2.student_id = o.student_id AND o2.semester_id = $3::integer
            JOIN public.curriculum_subject cs2 ON cs2.curriculum_subject_id = o2.curriculum_subject_id AND cs2.curriculum_id = p.curriculum_id
            JOIN public.offering_decision d2 ON d2.programme_id = $1::integer AND d2.learning_centre_id = $2::integer AND d2.semester_id = $3::integer
              AND d2.subject_id = cs2.subject_id AND d2.status = 'APPROVED' AND d2.group_no = d1.group_no
            WHERE d1.programme_id = $1::integer AND d1.learning_centre_id = $2::integer AND d1.semester_id = $3::integer
              AND d1.subject_id = $4::integer AND d1.status = 'APPROVED'
              AND d1.group_no >= 1 AND d1.group_no <= coalesce(sem.max_subjects, 9)
              AND cs2.subject_id <> $4::integer
          ) AS has_clash
        ${PICKS_FROM} AND cs.subject_id = $4::integer ORDER BY p.student_name, p.student_id`,
        [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId]);
      return rows.map((row): PickerRow => ({
        studentId: integer(row.student_id), studentName: text(row.student_name),
        matricNo: typeof row.matric_no === 'string' && row.matric_no.trim() ? row.matric_no.trim() : null,
        clash: row.has_clash === true,
      }));
    }),

    requestCounts: (scope) => guarded(async () => {
      const rows = await query(`SELECT r.subject_id, s.subject_code, s.subject_name, s.credit_hours, s.class_type, s.has_scheduled_class, cat.subject_category, (cat.runs_normally IS FALSE) AS outside_normal_scope, count(*)::int AS request_count
        ${REQUEST_FROM}
        ${SUBJECT_CATEGORY_LATERAL}
        ${REQUEST_WHERE}
        GROUP BY r.subject_id, s.subject_code, s.subject_name, s.credit_hours, s.class_type, s.has_scheduled_class, cat.subject_category, cat.runs_normally ORDER BY s.subject_code`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId]);
      return rows.map((row) => ({
        subjectId: integer(row.subject_id), subjectCode: text(row.subject_code), subjectName: text(row.subject_name), creditHours: Number(row.credit_hours),
        classType: (row.class_type == null ? null : text(row.class_type)) as ClassType,
        ...(row.subject_category !== undefined ? { subjectCategory: row.subject_category == null ? null : text(row.subject_category) } : {}),
        ...(row.outside_normal_scope === true ? { outsideNormalScope: true } : {}),
        ...(row.has_scheduled_class !== undefined ? { hasScheduledClass: row.has_scheduled_class !== false } : {}),
        requestCount: integer(row.request_count),
      }));
    }),

    // One snapshot for all requesters, decisions and replies in the selected scope.
    requestDashboard: (scope) => guarded(async () => {
      const rows = await query(`SELECT r.subject_id, s.subject_code, s.subject_name, s.credit_hours, d.status AS decision,
          r.request_id, r.student_id, p.student_name, p.matric_no, r.reason, r.notes, ${isoSql('r.created_at')} AS created_at,
          reply.remark, reply.replied_by, ${isoSql('reply.replied_at')} AS replied_at
        ${REQUEST_FROM}
        LEFT JOIN public.offering_decision d ON d.programme_id = r.programme_id AND d.learning_centre_id = r.learning_centre_id
          AND d.semester_id = r.semester_id AND d.subject_id = r.subject_id
        LEFT JOIN public.offering_request_reply reply ON reply.programme_id = r.programme_id AND reply.learning_centre_id = r.learning_centre_id
          AND reply.semester_id = r.semester_id AND reply.subject_id = r.subject_id
        ${REQUEST_WHERE}
        ORDER BY r.subject_id, r.created_at, r.request_id`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId]);
      const grouped = new Map<number, SubjectRequestDashboard['subjects'][number]>();
      for (const row of rows) {
        const subjectId = integer(row.subject_id);
        let group = grouped.get(subjectId);
        if (!group) {
          group = {
            subjectId, subjectCode: text(row.subject_code), subjectName: text(row.subject_name), creditHours: integer(row.credit_hours),
            decision: (row.decision ?? 'PENDING') as OfferingDecisionStatus, requests: [],
            reply: row.remark == null ? null : { remark: text(row.remark), repliedBy: text(row.replied_by), repliedAt: text(row.replied_at) },
          };
          grouped.set(subjectId, group);
        }
        group.requests.push(requestRow(row));
      }
      return [...grouped.values()];
    }),

    requests: (scope, subjectId) => guarded(async () => {
      const rows = await query(`SELECT r.request_id, r.student_id, p.student_name, p.matric_no, r.reason, r.notes, ${isoSql('r.created_at')} AS created_at
        ${REQUEST_FROM}
        ${REQUEST_WHERE} AND r.subject_id = $4::integer
        ORDER BY r.created_at, r.request_id`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId]);
      return rows.map(requestRow);
    }),

    reply: (scope, subjectId) => guarded(async () => {
      const rows = await query(`SELECT remark, replied_by, ${isoSql('replied_at')} AS replied_at FROM public.offering_request_reply WHERE ${SCOPED} AND subject_id = $4::integer`,
        [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId]);
      const row = rows[0];
      return row ? { remark: text(row.remark), repliedBy: text(row.replied_by), repliedAt: text(row.replied_at) } : null;
    }),

    setReply: (scope, subjectId, remark, actor) => guarded(async () => {
      await query(`INSERT INTO public.offering_request_reply (programme_id, learning_centre_id, semester_id, subject_id, remark, replied_by)
        VALUES ($1::integer, $2::integer, $3::integer, $4::integer, $5::text, $6::text)
        ON CONFLICT (programme_id, learning_centre_id, semester_id, subject_id) DO UPDATE SET remark = EXCLUDED.remark, replied_by = EXCLUDED.replied_by, replied_at = now()`,
      [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId, remark, actor]);
    }),

    deleteReply: (scope, subjectId) => guarded(async () => {
      await query(`DELETE FROM public.offering_request_reply WHERE ${SCOPED} AND subject_id = $4::integer`,
        [scope.programmeId, scope.learningCentreId, scope.targetSemesterId, subjectId]);
    }),
  };
}
