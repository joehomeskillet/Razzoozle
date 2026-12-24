-- 025_organizations.sql
-- WP-0: Organization schema foundation for multi-tenant auth model (ADR §5)
--
-- Creates:
--   - organizations: Schema hierarchy (replaces implicit owner_id scoping)
--   - organization_memberships: Multi-org + multi-role user associations
--   - class_memberships: Co-teachers + per-class roster bindings
--
-- Adds organization_id to quizzes, users, classes (nullable during backfill,
-- optional NOT NULL constraint-flip in WP-0b after validation).
--
-- Idempotent (IF NOT EXISTS guards, DO blocks for conditional logic) — safe
-- to re-apply on boot. Forward-compatible: bestandsdata assigned to a
-- "_legacy_default" organization continues working until explicit org migration.

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Create organizations table
-- ────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS organizations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  owner_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_organizations_created_at ON organizations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_organizations_owner_user_id ON organizations(owner_user_id);

-- ────────────────────────────────────────────────────────────────────────────
-- 2. Insert legacy default organization (idempotent via DO block)
-- ────────────────────────────────────────────────────────────────────────────

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE name = '_legacy_default') THEN
    INSERT INTO organizations (name, owner_user_id, created_at)
    VALUES ('_legacy_default', NULL, now());
  END IF;
END $$;

-- ────────────────────────────────────────────────────────────────────────────
-- 3. Add organization_id to quizzes (nullable during backfill phase)
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS organization_id BIGINT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND table_name = 'quizzes'
      AND constraint_name = 'quizzes_organization_id_fkey'
  ) THEN
    NULL; -- Foreign key already exists, skip
  ELSE
    ALTER TABLE quizzes
    ADD CONSTRAINT quizzes_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_quizzes_organization_id ON quizzes(organization_id);

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Add organization_id to users (nullable during backfill phase)
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE users ADD COLUMN IF NOT EXISTS organization_id BIGINT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND table_name = 'users'
      AND constraint_name = 'users_organization_id_fkey'
  ) THEN
    NULL; -- Foreign key already exists, skip
  ELSE
    ALTER TABLE users
    ADD CONSTRAINT users_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_organization_id ON users(organization_id);

-- ────────────────────────────────────────────────────────────────────────────
-- 5. Add organization_id to classes (nullable during backfill phase)
-- ────────────────────────────────────────────────────────────────────────────

ALTER TABLE classes ADD COLUMN IF NOT EXISTS organization_id BIGINT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = current_schema()
      AND table_name = 'classes'
      AND constraint_name = 'classes_organization_id_fkey'
  ) THEN
    NULL; -- Foreign key already exists, skip
  ELSE
    ALTER TABLE classes
    ADD CONSTRAINT classes_organization_id_fkey
    FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_classes_organization_id ON classes(organization_id);

-- ────────────────────────────────────────────────────────────────────────────
-- 6. Backfill: Map owner_user_id → user.organization_id → quiz.organization_id
-- ────────────────────────────────────────────────────────────────────────────
-- For quizzes with an owner_id, inherit the owner's organization_id.
-- If owner has no organization_id, assign the default org.
-- Idempotent: only backfill nulls.

UPDATE quizzes q
SET organization_id = COALESCE(
  (SELECT organization_id FROM users WHERE id = q.owner_id LIMIT 1),
  (SELECT id FROM organizations WHERE name = '_legacy_default' LIMIT 1)
)
WHERE organization_id IS NULL AND owner_id IS NOT NULL;

-- For quizzes with no owner, default to legacy org
UPDATE quizzes q
SET organization_id = (
  SELECT id FROM organizations WHERE name = '_legacy_default' LIMIT 1
)
WHERE organization_id IS NULL;

-- ────────────────────────────────────────────────────────────────────────────
-- 7. Backfill: users without organization_id → default org
-- ────────────────────────────────────────────────────────────────────────────
-- Idempotent: only backfill nulls.

UPDATE users u
SET organization_id = (
  SELECT id FROM organizations WHERE name = '_legacy_default' LIMIT 1
)
WHERE organization_id IS NULL;

-- ────────────────────────────────────────────────────────────────────────────
-- 8. Backfill: classes inherit owner's organization_id
-- ────────────────────────────────────────────────────────────────────────────
-- For classes with an owner_id, inherit the owner's organization_id.
-- If owner has no organization_id (shouldn't happen after step 7), default to legacy org.

UPDATE classes c
SET organization_id = COALESCE(
  (SELECT organization_id FROM users WHERE id = c.owner_id LIMIT 1),
  (SELECT id FROM organizations WHERE name = '_legacy_default' LIMIT 1)
)
WHERE organization_id IS NULL;

-- ────────────────────────────────────────────────────────────────────────────
-- 9. Create organization_memberships table (multi-org user roles)
-- ────────────────────────────────────────────────────────────────────────────
-- Tracks explicit role bindings per user per organization (complement to
-- users.organization_id for legacy/single-org use case).
-- Roles: 'admin' (org-admin), 'teacher', 'member' (other).

CREATE TABLE IF NOT EXISTS organization_memberships (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organization_id BIGINT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'teacher', 'member')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_organization_memberships_user_id ON organization_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_organization_id ON organization_memberships(organization_id);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_role ON organization_memberships(role);

-- ────────────────────────────────────────────────────────────────────────────
-- 10. Create class_memberships table (co-teachers + roster bindings)
-- ────────────────────────────────────────────────────────────────────────────
-- Tracks explicit role bindings per user per class.
-- Roles: 'teacher' (owner), 'co_teacher', 'student'.
-- Students bound to class via roster; co-teachers via explicit grant.

CREATE TABLE IF NOT EXISTS class_memberships (
  id BIGSERIAL PRIMARY KEY,
  class_id BIGINT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(50) NOT NULL CHECK (role IN ('teacher', 'co_teacher', 'student')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(class_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_class_memberships_class_id ON class_memberships(class_id);
CREATE INDEX IF NOT EXISTS idx_class_memberships_user_id ON class_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_class_memberships_role ON class_memberships(role);

-- ────────────────────────────────────────────────────────────────────────────
-- 11. Student class memberships (retained in class_students)
-- ────────────────────────────────────────────────────────────────────────────
-- Students are NOT rows in `users` — `students.id` and `users.id` are separate
-- ID sequences, and student-to-class memberships already live in `class_students`
-- (014_class_students_junction.sql). Do NOT backfill `students.id` into
-- `class_memberships.user_id` (which references `users(id)`): doing so fails
-- with a FK violation for student IDs without a matching user row and collides
-- with unrelated user accounts when IDs happen to overlap.
-- `class_memberships` is therefore populated only with genuine `users.id`
-- principals (e.g. class owners in step 12, and future user-backed accounts).

-- ────────────────────────────────────────────────────────────────────────────
-- 12. Backfill class_memberships for class owners (teacher role)
-- ────────────────────────────────────────────────────────────────────────────
-- Map each class owner (owner_id) to a 'teacher' role for their own class.
-- Filter out classes with NULL owner_id (malformed rows).
-- Idempotent: ON CONFLICT DO NOTHING ensures safe re-application.

INSERT INTO class_memberships (class_id, user_id, role, created_at)
SELECT DISTINCT c.id, c.owner_id, 'teacher', now()
FROM classes c
WHERE c.owner_id IS NOT NULL
ON CONFLICT (class_id, user_id) DO NOTHING;
