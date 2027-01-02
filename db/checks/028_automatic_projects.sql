-- Structural verification only. No automated approvals occur during verification.
DO $verify$
BEGIN
  IF to_regprocedure('public.db_project_candidates()') IS NULL
    OR to_regprocedure('public.db_sync_project_offerings()') IS NULL
    OR to_regprocedure('public.db_guard_project_registrations(integer,integer)') IS NULL
    OR (SELECT count(*) FROM pg_trigger WHERE tgname='project_setup'
      AND tgfoid='public.db_project_setup_changed()'::regprocedure AND tgenabled IN ('O','A')) <> 11 THEN
    RAISE EXCEPTION 'Automatic offering setup is incomplete';
  END IF;
END $verify$;
SELECT 'PASS' AS automatic_project_offerings;
