import type { OfferingSql } from './repository';
import { offeringId } from '../../../../../packages/shared/src/offerings/identifiers';
import type { SubjectRequestReason } from '../../../../../packages/shared/src/offerings/subject-requests';

/** One of the student's requests, with the decision and decline of the scope it was sent in (S4-P004-005). */
export interface StoredSubjectRequest {
  requestId: string; subjectId: string; code: string; name: string; semesterId: string;
  reason: SubjectRequestReason; notes: string | null; createdAt: string;
  decision: 'PENDING' | 'APPROVED' | 'REMOVED'; remark: string | null;
}
export interface NewSubjectRequest {
  studentId: string; programmeId: string; learningCentreId: string; semesterId: string; subjectId: string; reason: SubjectRequestReason; notes: string | null;
}
export interface SubjectRequestsRepository {
  forStudent(studentId: string, semesterId: string): Promise<StoredSubjectRequest[]>;
  /** Requests by other students of the scope, per subject. */
  otherCounts(scope: { programmeId: string; learningCentreId: string; semesterId: string }, studentId: string): Promise<Map<string, number>>;
  /** 'DUPLICATE' when the student already asked for this subject in this semester (the UNIQUE constraint decides). */
  create(row: NewSubjectRequest): Promise<{ requestId: string; createdAt: string } | 'DUPLICATE'>;
  /** Deletes the student's own request; false when there is no such row. */
  remove(studentId: string, requestId: string): Promise<boolean>;
}

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const iso = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', ${ISO})`;
const text = (value: unknown) => String(value ?? '');

export function createSubjectRequestsRepository(query: OfferingSql['query']): SubjectRequestsRepository {
  return {
    async forStudent(studentId, semesterId) {
      const rows = await query(`SELECT r.request_id, r.subject_id, s.subject_code, s.subject_name, r.semester_id, r.reason, r.notes, ${iso('r.created_at')} AS created_at,
          COALESCE(d.status, 'PENDING') AS decision, rr.remark
        FROM offering_request r
        JOIN subject s ON s.subject_id = r.subject_id
        LEFT JOIN offering_decision d ON d.programme_id = r.programme_id AND d.learning_centre_id = r.learning_centre_id AND d.semester_id = r.semester_id AND d.subject_id = r.subject_id
        LEFT JOIN offering_request_reply rr ON rr.programme_id = r.programme_id AND rr.learning_centre_id = r.learning_centre_id AND rr.semester_id = r.semester_id AND rr.subject_id = r.subject_id
        WHERE r.student_id = $1 AND r.semester_id = $2
        ORDER BY r.created_at DESC, r.request_id DESC`, [studentId, semesterId]);
      return rows.map(row => ({
        requestId: offeringId(row.request_id), subjectId: offeringId(row.subject_id), code: text(row.subject_code), name: text(row.subject_name),
        semesterId: offeringId(row.semester_id), reason: text(row.reason) as SubjectRequestReason, notes: typeof row.notes === 'string' ? row.notes : null,
        createdAt: text(row.created_at), decision: text(row.decision) as StoredSubjectRequest['decision'], remark: typeof row.remark === 'string' ? row.remark : null,
      }));
    },
    async otherCounts(scope, studentId) {
      const rows = await query(`SELECT subject_id, count(*)::int AS request_count FROM offering_request
        WHERE programme_id = $1 AND learning_centre_id = $2 AND semester_id = $3 AND student_id <> $4 GROUP BY subject_id`,
      [scope.programmeId, scope.learningCentreId, scope.semesterId, studentId]);
      return new Map(rows.map(row => [offeringId(row.subject_id), Number(row.request_count)]));
    },
    async create(row) {
      const rows = await query(`INSERT INTO offering_request (student_id, programme_id, learning_centre_id, semester_id, subject_id, reason, notes)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT ON CONSTRAINT offering_request_student_subject_unique DO NOTHING
        RETURNING request_id, ${iso('created_at')} AS created_at`,
      [row.studentId, row.programmeId, row.learningCentreId, row.semesterId, row.subjectId, row.reason, row.notes]);
      const created = rows[0];
      return created ? { requestId: offeringId(created.request_id), createdAt: text(created.created_at) } : 'DUPLICATE';
    },
    async remove(studentId, requestId) {
      const rows = await query('DELETE FROM offering_request WHERE request_id = $1 AND student_id = $2 RETURNING request_id', [requestId, studentId]);
      return rows.length > 0;
    },
  };
}
