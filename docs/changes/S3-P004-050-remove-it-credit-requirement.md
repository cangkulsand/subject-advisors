# S3-P004-050: Remove the Industrial Training 92-credit requirement (data)

- **Status:** applied to Neon on 2026-11-30 (dev and prod share the database). Data only: no code change, no migration.
- **Owner:** P004, at the owner's request.

## Why

**What the row meant:** curriculum 1 (programme id 5, now coded ECJH) had the requirement row `INDUSTRIAL_TRAINING`, `required_credits = 92`. The owner explained that this is an entry rule: Industrial Training is recommended once a student has 92 or more credits. It is not a graduation requirement.

**What the app did with it:** it read the row as "this group needs 92 credits". So the credit check (S3-P004-044) warned that only 12 credits were available, and the progress page showed it as never met.

**Owner decision:** the software does not cover this entry rule. Remove the row.

## Change

**Deleted:** `curriculum_requirement` row 13: `curriculum_id = 1`, `requirement_type = 'INDUSTRIAL_TRAINING'`, `required_credits = 92`, `required_subjects = NULL`. This table has no audit trigger.

**Remaining requirements for curriculum 1:**
- ELECTIVE_E1: 4 subjects
- ELECTIVE_E2: 7 subjects
- ELECTIVE_U1: 1 subject
- ELECTIVE_U2: 1 subject

**Unchanged:** the two Industrial Training subjects stay compulsory in the curriculum.

## Rollback

```sql
INSERT INTO public.curriculum_requirement(requirement_type, required_credits, required_subjects, curriculum_id)
VALUES ('INDUSTRIAL_TRAINING', 92, NULL, 1);
```
