-- 027_solo_sessions_token_hash.sql
-- WP-3a: Student-Token-Lifecycle — token consumption atomicity & hash-based validation
--
-- Adds:
--   - token_hash: SHA-256 hash of plaintext token (security: prevents plaintext storage in logs)
--   - consumed_at: timestamp when token was consumed (audit trail)
--   - id: surrogate primary key (enables concurrent consumption race detection)
--
-- Removes:
--   - token: plaintext token (forward-hashed into token_hash, then dropped)
--
-- Consumption pattern (ADR §4.4):
--   UPDATE solo_sessions SET used = true, consumed_at = NOW()
--     WHERE token_hash = HASH(plaintext) AND used = false RETURNING id
--   Race test: parallel requests consume same token → exactly one wins, second gets 0 rows.
--
-- Idempotent (DO blocks + IF NOT EXISTS guards) — safe to re-apply on boot.
-- Backward compatible: used column already exists (migration 015).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Add surrogate id (if not present) + token_hash + consumed_at columns
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE solo_sessions ADD COLUMN IF NOT EXISTS id BIGSERIAL;
ALTER TABLE solo_sessions ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE solo_sessions ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ;

-- ────────────────────────────────────────────────────────────────────────────
-- 2. Forward-hash existing plaintext tokens into token_hash (idempotent)
-- ────────────────────────────────────────────────────────────────────────────
-- Only hash tokens that haven't been hashed yet AND have a plaintext token.
-- Guard: check that the `token` column still exists (on re-apply, it will be dropped).

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'solo_sessions' AND column_name = 'token'
  ) THEN
    UPDATE solo_sessions
    SET token_hash = encode(digest(token, 'sha256'), 'hex')
    WHERE token_hash IS NULL AND token IS NOT NULL;
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 3. Safety net: delete any rows without a recoverable token_hash
-- ────────────────────────────────────────────────────────────────────────────

DELETE FROM solo_sessions WHERE token_hash IS NULL;

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Drop the old plaintext token column + old primary key
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE solo_sessions DROP CONSTRAINT IF EXISTS solo_sessions_pkey;
ALTER TABLE solo_sessions DROP COLUMN IF EXISTS token;

-- ────────────────────────────────────────────────────────────────────────────
-- 5. Set up new surrogate primary key (idempotent)
-- ────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'solo_sessions'::regclass AND contype = 'p'
  ) THEN
    ALTER TABLE solo_sessions ADD CONSTRAINT solo_sessions_pkey PRIMARY KEY (id);
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 6. Ensure token_hash is NOT NULL and UNIQUE
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE solo_sessions ALTER COLUMN token_hash SET NOT NULL;

-- Add unique constraint (idempotent via DO block)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'solo_sessions'::regclass AND constraint_name = 'solo_sessions_token_hash_key'
  ) THEN
    ALTER TABLE solo_sessions ADD CONSTRAINT solo_sessions_token_hash_key UNIQUE (token_hash);
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 7. Create indexes for consumption queries & audit
-- ────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_solo_sessions_token_hash ON solo_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_solo_sessions_used ON solo_sessions(used) WHERE used = false;
CREATE INDEX IF NOT EXISTS idx_solo_sessions_student_id ON solo_sessions(student_id);
CREATE INDEX IF NOT EXISTS idx_solo_sessions_assignment_id ON solo_sessions(assignment_id);
CREATE INDEX IF NOT EXISTS idx_solo_sessions_consumed_at ON solo_sessions(consumed_at DESC);
