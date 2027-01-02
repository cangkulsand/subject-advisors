-- S4-P004-048. The faculty workspace always targets the next Normal semester.
-- Setup writes and the initial reconciliation run in the caller's transaction.
-- Rollback: remove the project_setup triggers and helper functions. Keep decisions and audit history.
CREATE FUNCTION public.db_project_candidates()
RETURNS TABLE(programme_id integer, learning_centre_id integer, semester_id integer, subject_id integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $candidates$
  WITH target AS (
    SELECT s.semester_id, s.selection_closes_at
    FROM public.academic_semester s JOIN public.academic_semester cur ON cur.is_current
    WHERE (s.academic_year,s.semester_no) > (cur.academic_year,cur.semester_no) AND s.semester_type='NORMAL'
    ORDER BY s.academic_year,s.semester_no LIMIT 1
  ), scopes AS (
    SELECT DISTINCT p.programme_id, l.learning_centre_id
    FROM public.coordinator_assignment a
    JOIN public.programme p ON p.faculty_id=a.faculty_id AND (a.programme_id IS NULL OR a.programme_id=p.programme_id)
    JOIN public.faculty f ON f.faculty_id=a.faculty_id AND f.is_active
    JOIN public.learning_centre l ON l.learning_centre_id=a.learning_centre_id AND l.is_active
    JOIN public.user_access_assignment u ON u.access_assignment_id=a.access_assignment_id AND u.access_status='ACTIVE'
    JOIN public.user_role_assignment r ON r.access_assignment_id=u.access_assignment_id AND r.app_role='COORDINATOR'
    WHERE a.ended_at IS NULL AND coalesce(upper(p.status),'ACTIVE')='ACTIVE'
  )
  SELECT DISTINCT sc.programme_id, sc.learning_centre_id, t.semester_id, s.subject_id
  FROM scopes sc CROSS JOIN target t
  JOIN public.curriculum c ON c.programme_id=sc.programme_id
  JOIN public.curriculum_subject cs ON cs.curriculum_id=c.curriculum_id
  JOIN public.subject s ON s.subject_id=cs.subject_id
  WHERE (t.selection_closes_at IS NULL OR t.selection_closes_at > statement_timestamp())
    AND NOT s.has_scheduled_class AND s.include_in_offering_forecast
    AND (NOT EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id)
      OR EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id AND r.semester_type='NORMAL'))
$candidates$;
REVOKE EXECUTE ON FUNCTION public.db_project_candidates() FROM PUBLIC;

-- Setup cannot invalidate saved selections. Check system approvals before retirement,
-- plus all decisions (including manual approvals) for the edited subject or curriculum rule.
CREATE FUNCTION public.db_guard_project_registrations(changed_subject integer, changed_mapping integer)
RETURNS integer LANGUAGE plpgsql SET search_path = pg_catalog, public AS $guard$
DECLARE target_id integer;
BEGIN
  PERFORM pg_advisory_xact_lock(22048, 1);
  SELECT t.semester_id INTO target_id FROM (
    SELECT s.semester_id,s.selection_closes_at FROM public.academic_semester s
    JOIN public.academic_semester cur ON cur.is_current
    WHERE s.semester_type='NORMAL' AND (s.academic_year,s.semester_no) > (cur.academic_year,cur.semester_no)
    ORDER BY s.academic_year,s.semester_no LIMIT 1
  ) t WHERE t.selection_closes_at IS NULL OR t.selection_closes_at > statement_timestamp();
  IF target_id IS NULL THEN RETURN NULL; END IF;

  -- Student saves take a share lock on the decision. Check picks after obtaining the lock.
  PERFORM 1 FROM public.offering_decision d
    WHERE d.semester_id=target_id AND d.status='APPROVED'
      AND (d.subject_id=changed_subject OR (changed_subject IS NULL AND d.decided_by='system:project-offerings' AND d.group_no=0))
    ORDER BY d.decision_id FOR UPDATE;
  IF EXISTS (
    SELECT 1 FROM public.offering_decision d
    JOIN public.subject s USING(subject_id)
    JOIN public.student_profile p ON p.learning_centre_id=d.learning_centre_id
    JOIN public.curriculum c ON c.curriculum_id=p.curriculum_id AND c.programme_id=d.programme_id
    JOIN public.curriculum_subject cs ON cs.curriculum_id=c.curriculum_id AND cs.subject_id=d.subject_id
    JOIN public.semester_offering o ON o.student_id=p.student_id AND o.semester_id=d.semester_id
      AND o.curriculum_subject_id=cs.curriculum_subject_id
    WHERE d.semester_id=target_id AND d.status='APPROVED'
      AND (d.subject_id=changed_subject OR (changed_subject IS NULL AND d.decided_by='system:project-offerings' AND d.group_no=0))
      AND (changed_mapping IS NULL OR changed_mapping=cs.curriculum_subject_id)
      AND ((s.has_scheduled_class AND d.group_no=0) OR (NOT s.has_scheduled_class AND
        (d.group_no IS DISTINCT FROM 0 OR NOT s.include_in_offering_forecast OR
          (EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id)
           AND NOT EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id AND r.semester_type='NORMAL')))))
  ) THEN
    RAISE EXCEPTION 'PROJECT_HAS_REGISTRATIONS: resolve saved student selections before changing availability' USING ERRCODE='23514';
  END IF;
  RETURN target_id;
END $guard$;
REVOKE EXECUTE ON FUNCTION public.db_guard_project_registrations(integer,integer) FROM PUBLIC;

CREATE FUNCTION public.db_sync_project_offerings() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $sync$
DECLARE
  target_id integer;
  actor constant text := 'system:project-offerings';
BEGIN
  target_id := public.db_guard_project_registrations(NULL, NULL);
  IF target_id IS NULL THEN RETURN; END IF;

  -- Retire only our own approvals if the course is no longer applicable.
  -- Ending a staff assignment alone must never withdraw an offering.
  WITH retired AS (
    DELETE FROM public.offering_decision d
    WHERE d.semester_id=target_id AND d.decided_by=actor AND d.status='APPROVED' AND d.group_no=0
      AND NOT EXISTS (
        SELECT 1 FROM public.curriculum c JOIN public.curriculum_subject cs USING(curriculum_id)
        JOIN public.subject s ON s.subject_id=cs.subject_id
        WHERE c.programme_id=d.programme_id AND cs.subject_id=d.subject_id
          AND NOT s.has_scheduled_class AND s.include_in_offering_forecast
          AND (NOT EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id)
            OR EXISTS (SELECT 1 FROM public.subject_semester_rule r WHERE r.curriculum_subject_id=cs.curriculum_subject_id AND r.semester_type='NORMAL'))
      )
    RETURNING programme_id,learning_centre_id,semester_id,subject_id
  )
  INSERT INTO public.offering_decision_audit(programme_id,learning_centre_id,semester_id,subject_id,before_status,after_status,before_group,recorded_by)
    SELECT *, 'APPROVED','PENDING',0,actor FROM retired;

  WITH added AS (
    INSERT INTO public.offering_decision(programme_id,learning_centre_id,semester_id,subject_id,status,group_no,decided_by)
      SELECT x.*, 'APPROVED',0,actor FROM public.db_project_candidates() x
      WHERE NOT EXISTS (SELECT 1 FROM public.offering_decision d WHERE
        (d.programme_id,d.learning_centre_id,d.semester_id,d.subject_id)=(x.programme_id,x.learning_centre_id,x.semester_id,x.subject_id))
      ORDER BY 1,2,3,4 ON CONFLICT (programme_id,learning_centre_id,semester_id,subject_id) DO NOTHING
    RETURNING programme_id,learning_centre_id,semester_id,subject_id
  )
  INSERT INTO public.offering_decision_audit(programme_id,learning_centre_id,semester_id,subject_id,before_status,after_status,after_group,recorded_by)
    SELECT *, 'PENDING','APPROVED',0,actor FROM added;
END $sync$;
REVOKE EXECUTE ON FUNCTION public.db_sync_project_offerings() FROM PUBLIC;

CREATE FUNCTION public.db_project_setup_changed() RETURNS trigger LANGUAGE plpgsql AS $trigger$
DECLARE
  changed_subject integer;
  changed_mapping integer;
BEGIN
  -- Manual approvals remain owned by their original coordinator. Validate just the affected
  -- subject or mapping so an unrelated legacy decision cannot block other setup work.
  IF TG_TABLE_NAME='subject' AND TG_OP='UPDATE' THEN
    IF OLD.has_scheduled_class IS DISTINCT FROM NEW.has_scheduled_class
       OR OLD.include_in_offering_forecast IS DISTINCT FROM NEW.include_in_offering_forecast THEN
      changed_subject := NEW.subject_id;
    END IF;
  ELSIF TG_TABLE_NAME='subject_semester_rule' THEN
    changed_mapping := coalesce(NEW.curriculum_subject_id, OLD.curriculum_subject_id);
    SELECT subject_id INTO changed_subject FROM public.curriculum_subject WHERE curriculum_subject_id=changed_mapping;
  END IF;
  IF changed_subject IS NOT NULL THEN
    PERFORM public.db_guard_project_registrations(changed_subject, changed_mapping);
  END IF;
  -- Evaluate the final rules after the curriculum editor replaces them in a transaction.
  -- A bulk edit can queue many row triggers for that same final state.
  IF TG_LEVEL = 'STATEMENT' THEN
    PERFORM public.db_sync_project_offerings();
  ELSIF current_setting('app.projects_synced',true) IS DISTINCT FROM pg_current_xact_id()::text THEN
    PERFORM public.db_sync_project_offerings();
    PERFORM set_config('app.projects_synced',pg_current_xact_id()::text,true);
  END IF;
  RETURN NULL;
END $trigger$;
REVOKE EXECUTE ON FUNCTION public.db_project_setup_changed() FROM PUBLIC;

DO $install$
DECLARE source text;
BEGIN
  FOREACH source IN ARRAY ARRAY['academic_semester','coordinator_assignment','curriculum','curriculum_subject',
    'subject','subject_semester_rule','programme','faculty','learning_centre','user_role_assignment']
  LOOP
    IF source IN ('curriculum_subject','subject_semester_rule','subject','curriculum') THEN
      EXECUTE format('CREATE CONSTRAINT TRIGGER project_setup AFTER INSERT OR UPDATE OR DELETE ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.db_project_setup_changed()',source);
    ELSE
      EXECUTE format('CREATE TRIGGER project_setup AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.db_project_setup_changed()',source);
    END IF;
  END LOOP;
END $install$;
CREATE TRIGGER project_setup AFTER UPDATE OF access_status ON public.user_access_assignment
  FOR EACH STATEMENT EXECUTE FUNCTION public.db_project_setup_changed();

SELECT public.db_sync_project_offerings();
