import { readFile } from 'node:fs/promises';

// The same SELECT works before and after migrating. No contact information or student identifiers.
export async function projectReport(db) {
  const migration = await readFile(new URL('../../db/migrations/0022_automatic_projects.sql', import.meta.url), 'utf8');
  const candidate = migration.split('$candidates$');
  if (candidate.length !== 3) throw new Error('Could not locate the project candidate query');
  return (await db.query(`WITH projects AS (${candidate[1]})
    SELECT x.programme_id, x.learning_centre_id, x.semester_id, s.subject_code,
      CASE WHEN d.decision_id IS NULL THEN 'ADD'
        WHEN d.status = 'APPROVED' AND d.group_no = 0 THEN 'OFFERED'
        WHEN d.status = 'REMOVED' THEN 'KEEP_NOT_OFFERED' ELSE 'REVIEW_GROUP' END AS action,
      (SELECT count(DISTINCT o.student_id)::int FROM public.semester_offering o
       JOIN public.student_profile p ON p.student_id=o.student_id
       JOIN public.curriculum c ON c.curriculum_id=p.curriculum_id
       JOIN public.curriculum_subject cs ON cs.curriculum_subject_id=o.curriculum_subject_id
       WHERE cs.subject_id=x.subject_id AND o.semester_id=x.semester_id
         AND p.learning_centre_id=x.learning_centre_id AND c.programme_id=x.programme_id) AS registered
    FROM projects x JOIN public.subject s USING(subject_id)
    LEFT JOIN public.offering_decision d ON (d.programme_id,d.learning_centre_id,d.semester_id,d.subject_id)
      = (x.programme_id,x.learning_centre_id,x.semester_id,x.subject_id)
    ORDER BY 1,2,3,4`)).rows;
}
