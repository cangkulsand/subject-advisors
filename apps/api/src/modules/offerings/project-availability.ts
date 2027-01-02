// The approval is programme-wide, but semester rules belong to a curriculum version.
export const runsInNormalSemester = `(
  NOT EXISTS (SELECT 1 FROM subject_semester_rule sr WHERE sr.curriculum_subject_id = cs.curriculum_subject_id)
  OR EXISTS (SELECT 1 FROM subject_semester_rule sr WHERE sr.curriculum_subject_id = cs.curriculum_subject_id AND sr.semester_type = 'NORMAL')
)`;

// Use the same predicate for the student's list, transactional save and planner (aliases d, s, cs).
export const normalProjectAvailable = `((s.has_scheduled_class AND d.group_no IS DISTINCT FROM 0) OR (
  NOT s.has_scheduled_class AND d.group_no = 0 AND s.include_in_offering_forecast AND ${runsInNormalSemester}
))`;
