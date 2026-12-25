-- S4-P004-027 (FR-H19 / FR-C9): subject groups on coordinator offering decisions and decision audit.
-- group_no: NULL = Not set (or REMOVED), 0 = No group (no class), 1..9 = Group 1..9. Semester max_subjects bound is API-enforced.
ALTER TABLE public.offering_decision ADD COLUMN group_no smallint;
ALTER TABLE public.offering_decision ADD CONSTRAINT offering_decision_group_range_rule
  CHECK (group_no IS NULL OR group_no BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision ADD CONSTRAINT offering_decision_removed_group_rule
  CHECK (status = 'APPROVED' OR group_no IS NULL);

ALTER TABLE public.offering_decision_audit ADD COLUMN before_group smallint;
ALTER TABLE public.offering_decision_audit ADD COLUMN after_group smallint;
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_before_group_rule
  CHECK (before_group IS NULL OR before_group BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_after_group_rule
  CHECK (after_group IS NULL OR after_group BETWEEN 0 AND 9);
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_status_group_rule
  CHECK ((before_status = 'APPROVED' OR before_group IS NULL) AND (after_status = 'APPROVED' OR after_group IS NULL));
ALTER TABLE public.offering_decision_audit DROP CONSTRAINT offering_decision_audit_change_rule;
ALTER TABLE public.offering_decision_audit ADD CONSTRAINT offering_decision_audit_change_rule
  CHECK (before_status <> after_status OR before_group IS DISTINCT FROM after_group);
