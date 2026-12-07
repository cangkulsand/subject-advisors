import { Pool } from '@neondatabase/serverless';
import { P001Error } from '../../profile/validation';
import type { Query } from '../../profile/contracts';
import type { RecordStatus } from '../contracts';

export interface ImportContext {
  studentId: number;
  matricNo: string | null;
  curriculumId: number;
  programmeCode: string;
  profileVersion: string;
  subjects: Array<{ subjectId: number; subjectCode: string; creditHours: number }>;
  semesters: Array<{ semesterId: number; academicYear: string; semesterNo: number }>;
  records: Array<{ subjectId: number; semesterId: number | null; status: RecordStatus; grade: string | null; recognizedCredits: number }>;
}

export interface ImportRecord {
  subjectId: number;
  /** Null when the result is from a semester the app does not have; saved like a manual (undated) record. */
  semesterId: number | null;
  status: RecordStatus;
  grade: string;
  recognizedCredits: number;
}

export type StudentRecordTransaction = <T>(userId: string, operation: (query: Query) => Promise<T>) => Promise<T>;

/** All manual and import writes for the same student take this lock before reading attempts. */
export function createStudentRecordTransaction(databaseUrl: string): StudentRecordTransaction {
  return async (userId, operation) => {
    const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 10_000 });
    try {
      const connection = await pool.connect();
      try {
        await connection.query('BEGIN');
        try {
          const query: Query = async (sql, values) => (await connection.query<Record<string, unknown>>(sql, values)).rows;
          const owner = await query('SELECT student_id FROM public.student_profile WHERE clerk_user_id=$1 FOR NO KEY UPDATE', [userId]);
          if (!owner.length) throw new P001Error(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile first.');
          const result = await operation(query);
          await connection.query('COMMIT');
          return result;
        } catch (error) {
          await connection.query('ROLLBACK').catch(() => undefined);
          throw error;
        }
      } finally { connection.release(); }
    } finally { await pool.end(); }
  };
}

export async function loadImportContext(query: Query, userId: string): Promise<ImportContext> {
  const [row] = await query(
    `SELECT p.student_id AS "studentId", p.matric_no AS "matricNo", p.curriculum_id AS "curriculumId",
       g.programme_code AS "programmeCode", extract(epoch FROM p.updated_at)::text AS "profileVersion",
       COALESCE((SELECT jsonb_agg(jsonb_build_object('subjectId', s.subject_id, 'subjectCode', s.subject_code, 'creditHours', s.credit_hours))
         FROM public.curriculum_subject c JOIN public.subject s USING(subject_id)
         WHERE c.curriculum_id = p.curriculum_id), '[]'::jsonb) AS subjects,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('semesterId', a.semester_id, 'academicYear', a.academic_year, 'semesterNo', a.semester_no))
         FROM public.academic_semester a), '[]'::jsonb) AS semesters,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('subjectId', a.subject_id, 'semesterId', a.semester_id, 'status', a.status,
         'grade', a.grade, 'recognizedCredits', a.recognized_credits)) FROM public.academic_record a WHERE a.student_id = p.student_id), '[]'::jsonb) AS records
     FROM public.student_profile p JOIN public.curriculum c USING(curriculum_id) JOIN public.programme g USING(programme_id)
     WHERE p.clerk_user_id = $1`, [userId],
  );
  if (!row) throw new P001Error(403, 'PROFILE_SETUP_REQUIRED', 'Complete your academic profile first.');
  return row as unknown as ImportContext;
}

export async function insertImportRecords(query: Query, studentId: number, rows: ImportRecord[]): Promise<number> {
  if (!rows.length) return 0;
  const inserted = await query(
    `INSERT INTO public.academic_record(student_id, subject_id, semester_id, status, grade, recognized_credits)
     SELECT $1::integer, imported."subjectId", imported."semesterId", imported.status, imported.grade, imported."recognizedCredits"
     FROM jsonb_to_recordset($2::jsonb) AS imported("subjectId" integer, "semesterId" integer, status text, grade text, "recognizedCredits" integer)
     RETURNING record_id`, [studentId, JSON.stringify(rows)],
  );
  if (inserted.length !== rows.length) throw new P001Error(409, 'IMPORT_INCOMPLETE', 'The selected results could not all be saved.');
  return inserted.length;
}
