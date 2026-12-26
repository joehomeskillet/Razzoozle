-- 030_class_assignments.sql
-- Assignments to a class (Release 9): class, fixed question set, deadline and
-- attempt limit on the assignment, plus one row per attempt and per access.
--
-- Deletes nothing. Assignments from before 030 keep their row with an empty
-- class_id. solo_sessions and solo_results.assignment_id stay for the way back
-- to 8.2, see db/rollback/030_down.sql.
--
-- Idempotent: scripts/migrate-apply.sh re-applies every file on deploy.

ALTER TABLE assignments
  ADD COLUMN IF NOT EXISTS class_id       BIGINT REFERENCES classes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS class_name     TEXT,
  ADD COLUMN IF NOT EXISTS quiz_subject   TEXT,
  ADD COLUMN IF NOT EXISTS questions      JSONB,
  ADD COLUMN IF NOT EXISTS max_score      INT,
  ADD COLUMN IF NOT EXISTS closes_at      TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS max_attempts   INT CHECK (max_attempts BETWEEN 1 AND 20),
  ADD COLUMN IF NOT EXISTS show_solutions BOOLEAN NOT NULL DEFAULT TRUE;
CREATE INDEX IF NOT EXISTS idx_assignments_class_id ON assignments(class_id);

-- A quiz with assignments cannot be deleted (was CASCADE). One statement, because the
-- deploy script commits each one: the quiz is never without its foreign key.
ALTER TABLE assignments
  DROP CONSTRAINT IF EXISTS assignments_quiz_id_fkey,
  ADD CONSTRAINT assignments_quiz_id_fkey
    FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE RESTRICT;

-- answers: [{"q": 0, "answer": {...}, "correct": true, "points": 1000}, ...] with
-- the answer as the evaluator reads it. Both verdicts are null for unscored questions.
CREATE TABLE IF NOT EXISTS assignment_attempts (
  id            BIGSERIAL PRIMARY KEY,
  assignment_id VARCHAR(100) NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id    BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  attempt_no    INT NOT NULL,
  answers       JSONB NOT NULL DEFAULT '[]',
  score         INT NOT NULL DEFAULT 0,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at  TIMESTAMPTZ,
  UNIQUE (assignment_id, student_id, attempt_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_assignment_attempts_open
  ON assignment_attempts(assignment_id, student_id) WHERE submitted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assignment_attempts_student_id ON assignment_attempts(student_id);

-- One row per student and assignment. No token_hash means logged out. joined_at names
-- the class membership of the login: a new membership has another one.
CREATE TABLE IF NOT EXISTS assignment_access (
  assignment_id    VARCHAR(100) NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id       BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  token_hash       TEXT UNIQUE,
  token_expires_at TIMESTAMPTZ,
  logged_in_at     TIMESTAMPTZ,
  joined_at        TIMESTAMPTZ,
  pin_hash         TEXT,
  failures         INT NOT NULL DEFAULT 0,
  locked_until     TIMESTAMPTZ,
  PRIMARY KEY (assignment_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_assignment_access_student_id ON assignment_access(student_id);
