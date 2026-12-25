-- S4-P004-028 (FR-H19): flag subjects without scheduled weekend classes (e.g. Project I/II, Industrial Training and Report)
-- so coordinators can only approve them as No group (no class) and future programmes can configure the flag in Curriculum & Subjects.
-- Additive column on public.subject; existing subjects default to true (scheduled weekend class).
-- Rollback: ALTER TABLE public.subject DROP COLUMN IF EXISTS has_scheduled_class;
ALTER TABLE public.subject ADD COLUMN has_scheduled_class boolean NOT NULL DEFAULT true;

UPDATE public.subject
SET has_scheduled_class = false
WHERE subject_code IN (
  'SECJ3032', 'SECJ4134', 'SECJ4114', 'SECJ4118',
  'SECR3032', 'SECR4134', 'SECR4114', 'SECR4118'
);
