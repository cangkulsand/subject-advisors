import { offeringGroupToDb } from '../../../../../packages/shared/src/offerings/groups';
import type { OfferingDecisionsRepository } from './decisions-contracts';
import { DECISION_GUARD_STALE } from './errors';
import type { ForecastingStatement } from './repository';

type Batch = Parameters<OfferingDecisionsRepository['applyGroups']>[0];

/** Same advisory keys as manual decisions. The separate FOR UPDATE waits for student saves
 * holding FOR SHARE. The following statement then sees committed registrations at READ COMMITTED. */
export function groupTransaction(input: Batch, picksFrom: string, scoped: string, decidedAt: string): ForecastingStatement[] {
  const { scope, changes, expected, maxSubjects, maxCredits, phase, actor, curriculumIds } = input;
  const key = [scope.programmeId, scope.learningCentreId, scope.targetSemesterId];
  const before = [...expected].sort((a, b) => a.subjectId - b.subjectId)
    .map(d => [d.subjectId, d.status, offeringGroupToDb(d.group ?? null), d.decidedAt, d.decidedBy]);
  const selected = changes.map(c => c.subjectId);
  return [
    { text: 'SELECT semester_id FROM public.academic_semester ORDER BY semester_id FOR SHARE', values: [] },
    { text: `SELECT pg_advisory_xact_lock(hashtext($1::text || ':' || id::text))
      FROM (SELECT DISTINCT unnest($2::integer[]) AS id ORDER BY id) keys`,
      values: [key.join(':'), input.lockIds] },
    { text: 'SELECT subject_id FROM public.subject WHERE subject_id = ANY($1::integer[]) ORDER BY subject_id FOR SHARE', values: [selected] },
    { text: `SELECT subject_id FROM public.offering_decision WHERE ${scoped} ORDER BY subject_id FOR UPDATE`, values: key },
    {
      text: `WITH proposed AS (
        SELECT * FROM jsonb_to_recordset($4::jsonb) AS p(id integer, target smallint, prior text)
      ), next_term AS (
        SELECT s.* FROM public.academic_semester s JOIN public.academic_semester cur ON cur.is_current
        WHERE (s.academic_year,s.semester_no) > (cur.academic_year,cur.semester_no)
          AND coalesce(s.semester_type,'NORMAL') <> 'SHORT'
        ORDER BY s.academic_year,s.semester_no LIMIT 1
      ), allowed AS (
        SELECT 1 FROM public.user_access_assignment a JOIN public.user_role_assignment r USING(access_assignment_id)
        JOIN public.programme p ON p.programme_id = $1 AND coalesce(upper(p.status),'ACTIVE') = 'ACTIVE'
        JOIN public.faculty f ON f.faculty_id = p.faculty_id AND f.is_active
        JOIN public.learning_centre l ON l.learning_centre_id = $2 AND l.is_active
        WHERE a.clerk_user_id = $5 AND a.access_status = 'ACTIVE' AND (r.app_role = 'SYSTEM_ADMIN'
          OR (r.app_role = 'COORDINATOR' AND EXISTS (
            SELECT 1 FROM public.coordinator_assignment c WHERE c.access_assignment_id = a.access_assignment_id
            AND c.faculty_id = p.faculty_id AND (c.programme_id IS NULL OR c.programme_id = $1)
            AND c.learning_centre_id = $2 AND c.ended_at IS NULL)))
      ), guard AS (
        SELECT EXISTS (SELECT 1 FROM allowed)
          AND EXISTS (SELECT 1 FROM next_term WHERE semester_id = $3 AND least(max_subjects,9) = $6 AND max_credits = $7
            AND CASE WHEN selection_opens_at IS NULL OR statement_timestamp() < selection_opens_at THEN 'PLANNING'
              WHEN selection_closes_at IS NOT NULL AND statement_timestamp() >= selection_closes_at THEN 'CLOSED'
              ELSE 'OPEN' END = $8)
          AND (SELECT coalesce(jsonb_agg(jsonb_build_array(subject_id,status,group_no,${decidedAt},decided_by)
            ORDER BY subject_id),'[]'::jsonb) FROM public.offering_decision WHERE ${scoped}) = $9::jsonb
          AND NOT EXISTS (SELECT 1 ${picksFrom} AND cs.subject_id IN (SELECT id FROM proposed))
          AND NOT EXISTS (SELECT 1 FROM proposed x WHERE NOT EXISTS (
            SELECT 1 FROM public.subject s JOIN public.curriculum_subject cs USING(subject_id)
            JOIN public.curriculum c USING(curriculum_id)
            WHERE s.subject_id = x.id AND s.include_in_offering_forecast AND s.has_scheduled_class
              AND c.programme_id = $1 AND c.curriculum_id = ANY($10::integer[])
              AND (NOT EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id = cs.curriculum_subject_id)
                OR EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id = cs.curriculum_subject_id AND r.semester_type = 'NORMAL'))
          )) AS ok
      ), prior_rows AS MATERIALIZED (
        SELECT x.*, d.group_no FROM proposed x LEFT JOIN (SELECT * FROM public.offering_decision WHERE ${scoped}) d ON d.subject_id = x.id
      ), saved AS (
        INSERT INTO public.offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
        SELECT $1,$2,$3,id,'APPROVED',
          CASE WHEN guard.ok AND target BETWEEN 1 AND $6 AND
            (prior = 'PENDING' OR (prior = 'APPROVED' AND (group_no IS NULL OR group_no > $6)))
            THEN target ELSE ('${DECISION_GUARD_STALE}:' || id)::smallint END, $5
        FROM prior_rows CROSS JOIN guard
        ON CONFLICT (programme_id,learning_centre_id,semester_id,subject_id) DO UPDATE
          SET group_no = excluded.group_no, decided_by = excluded.decided_by, decided_at = clock_timestamp()
        RETURNING subject_id
      )
      INSERT INTO public.offering_decision_audit(programme_id,learning_centre_id,semester_id,subject_id,
        before_status,after_status,before_group,after_group,import_batch_id,affected_picks,recorded_by)
      SELECT $1,$2,$3,id,prior,'APPROVED',group_no,target,NULL,0,$5 FROM prior_rows JOIN saved ON subject_id = id`,
      values: [...key, JSON.stringify(changes.map(c => ({ id: c.subjectId, target: c.group, prior: c.expectedStatus }))),
        actor, maxSubjects, maxCredits, phase, JSON.stringify(before), curriculumIds],
    },
  ];
}
