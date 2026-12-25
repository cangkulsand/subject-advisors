-- S4-P004-028: structural assertions for 0021_no_class_subjects.sql. Runner owns BEGIN READ ONLY / ROLLBACK.
WITH checks(test_name, ok) AS (VALUES
  ('subject.has_scheduled_class is required boolean defaulting true',
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'subject' AND column_name = 'has_scheduled_class'
        AND data_type = 'boolean' AND is_nullable = 'NO'
        AND column_default = 'true'
    )),
  ('subject table has no PUBLIC privileges',
    NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
           LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
      WHERE n.nspname = 'public' AND c.relname = 'subject' AND a.grantee = 0
    ))
)
SELECT test_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS status FROM checks;

DO $verify$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'subject' AND column_name = 'has_scheduled_class'
      AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'true'
  ) THEN RAISE EXCEPTION '0021 check failed: subject.has_scheduled_class missing or wrong type/default'; END IF;
END $verify$;
