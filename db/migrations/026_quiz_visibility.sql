-- 026_quiz_visibility.sql
-- WP-2a: Quiz visibility (private|org|link|public) for authorization matrix (ADR §4.1, §7.1)
--
-- Adds:
--   - visibility enum type
--   - quizzes.visibility column (default 'org' to maintain current behavior: all org members see quiz)
--
-- Idempotent (IF NOT EXISTS guards). Backward-compatible: existing quizzes get
-- 'org' visibility by default (same effective access as today).

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Create visibility enum type (if not exists, check via type existence)
-- ────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'quiz_visibility') THEN
    CREATE TYPE quiz_visibility AS ENUM ('private', 'org', 'link', 'public');
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. Add visibility column to quizzes (nullable during backfill phase)
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS visibility quiz_visibility DEFAULT 'org';

-- ────────────────────────────────────────────────────────────────────────────
-- 3. Create index for quiz visibility filtering (commonly queried in authorize checks)
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_quizzes_visibility ON quizzes(visibility);

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Backfill: All existing quizzes default to 'org' (maintains current behavior:
--    owner_user_id defined + organization_id known → org-level visibility)
-- ────────────────────────────────────────────────────────────────────────────
-- Idempotent: only fills NULLs (though initial DEFAULT 'org' should prevent this).

UPDATE quizzes
SET visibility = 'org'
WHERE visibility IS NULL;
