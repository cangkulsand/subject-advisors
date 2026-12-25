-- Structural verification of migration 0020 (offering subject groups, S4-P004-027). Runner owns BEGIN READ ONLY / ROLLBACK.
WITH expected(test_name, ok) AS (VALUES
  ('offering_decision.group_no is nullable smallint', EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.offering_decision') AND attname = 'group_no'
      AND format_type(atttypid, atttypmod) = 'smallint' AND NOT attnotnull AND NOT attisdropped)),
  ('offering_decision_audit before_group and after_group are nullable smallint', (
    SELECT count(*) FROM pg_attribute
    WHERE attrelid = to_regclass('public.offering_decision_audit') AND attname IN ('before_group', 'after_group')
      AND format_type(atttypid, atttypmod) = 'smallint' AND NOT attnotnull AND NOT attisdropped) = 2),
  ('offering_decision group check constraints exist and are validated', (
    SELECT count(*) FROM pg_constraint
    WHERE conrelid = to_regclass('public.offering_decision')
      AND conname IN ('offering_decision_group_range_rule', 'offering_decision_removed_group_rule')
      AND contype = 'c' AND convalidated) = 2),
  ('offering_decision_audit group check constraints exist and are validated', (
    SELECT count(*) FROM pg_constraint
    WHERE conrelid = to_regclass('public.offering_decision_audit')
      AND conname IN ('offering_decision_audit_before_group_rule', 'offering_decision_audit_after_group_rule', 'offering_decision_audit_status_group_rule', 'offering_decision_audit_change_rule')
      AND contype = 'c' AND convalidated) = 4),
  ('offering_decision_audit_change_rule allows audited group moves', EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = to_regclass('public.offering_decision_audit')
      AND conname = 'offering_decision_audit_change_rule' AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%before_group IS DISTINCT FROM after_group%')),
  ('offering decision tables have no PUBLIC privileges', NOT EXISTS (
    SELECT 1 FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
    WHERE c.oid IN (to_regclass('public.offering_decision'), to_regclass('public.offering_decision_audit')) AND a.grantee = 0))
)
SELECT test_name, CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END AS status FROM expected;
