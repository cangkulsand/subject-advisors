-- Structural verification of migration 0019 (subject requests, S4-P004-004). Runner owns BEGIN READ ONLY / ROLLBACK.
WITH expected(test_name, ok) AS (VALUES
  ('offering_request exists with a primary key', EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request') AND contype='p')),
  ('one request per student, semester and subject', EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request') AND conname='offering_request_student_subject_unique' AND contype='u')),
  ('request reason is one of the five codes', EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request') AND conname='offering_request_reason_rule' AND contype='c')),
  ('request references student, programme, centre, semester and subject', (SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request') AND contype='f') = 5),
  ('request scope index exists', to_regclass('public.offering_request_scope_idx') IS NOT NULL),
  ('offering_request_reply exists with one decline per scope and subject', EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request_reply') AND conname='offering_request_reply_scope_subject_unique' AND contype='u')),
  ('reply remark and replied_by are required', (SELECT count(*) FROM pg_attribute WHERE attrelid=to_regclass('public.offering_request_reply') AND attname IN ('remark','replied_by') AND attnotnull) = 2),
  ('reply references programme, centre, semester and subject', (SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.offering_request_reply') AND contype='f') = 4),
  ('request tables have no PUBLIC privileges', NOT EXISTS (SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE c.oid IN (to_regclass('public.offering_request'), to_regclass('public.offering_request_reply')) AND a.grantee=0))
)
SELECT test_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS status FROM expected;
