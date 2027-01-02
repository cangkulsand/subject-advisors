// Use both the saved request scope and the student's current programme and centre.
// A transfer must not leave personal details in the old coordinator's counts, dialog or dashboard.
export const REQUEST_FROM = `FROM public.offering_request r
JOIN public.subject s ON s.subject_id = r.subject_id AND s.has_scheduled_class AND s.include_in_offering_forecast
JOIN public.student_profile p ON p.student_id = r.student_id AND p.learning_centre_id = r.learning_centre_id
JOIN public.curriculum c ON c.curriculum_id = p.curriculum_id AND c.programme_id = r.programme_id`;
export const REQUEST_WHERE = `WHERE r.programme_id = $1::integer AND r.learning_centre_id = $2::integer AND r.semester_id = $3::integer
  AND EXISTS (SELECT 1 FROM public.curriculum_subject cs
    WHERE cs.curriculum_id = c.curriculum_id AND cs.subject_id = r.subject_id
      AND (NOT EXISTS (SELECT 1 FROM public.subject_semester_rule sr WHERE sr.curriculum_subject_id = cs.curriculum_subject_id)
        OR EXISTS (SELECT 1 FROM public.subject_semester_rule sr WHERE sr.curriculum_subject_id = cs.curriculum_subject_id AND sr.semester_type = 'NORMAL')))`;
