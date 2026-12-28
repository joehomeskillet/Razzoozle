-- 030_down.sql: the way back from Release 9 to 8.2. Run by hand only, therefore
-- outside db/migrations. The 8.2 server is not ready while the ledger names 030.
-- From 9.3 run 031_down.sql first. This file refuses a ledger that ends elsewhere.
--
-- DELETES ALL ASSIGNMENTS with their attempts: 8.2 would accept results for them
-- without a login. Before running it: back up the database, stop Release 9 and
-- download the CSV files of the assignments if they are needed.
-- Free solo results and everything else stay.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/rollback/030_down.sql
--
-- Afterwards start 8.2 and check that /readyz answers 200.

BEGIN;

DO $$
BEGIN
  IF (SELECT max(version) FROM _sqlx_migrations) IS DISTINCT FROM 30
     OR NOT (SELECT success FROM _sqlx_migrations WHERE version = 30) THEN
    RAISE EXCEPTION '030_down.sql: the ledger must end with the successful migration 30';
  END IF;
END $$;

DROP TABLE assignment_access, assignment_attempts;
DELETE FROM assignments;

-- Dropping class_id also drops its index and foreign key.
ALTER TABLE assignments
  DROP COLUMN class_id,
  DROP COLUMN class_name,
  DROP COLUMN quiz_subject,
  DROP COLUMN questions,
  DROP COLUMN max_score,
  DROP COLUMN closes_at,
  DROP COLUMN max_attempts,
  DROP COLUMN show_solutions;

ALTER TABLE assignments DROP CONSTRAINT assignments_quiz_id_fkey;
ALTER TABLE assignments ADD CONSTRAINT assignments_quiz_id_fkey
  FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE;

DELETE FROM _sqlx_migrations WHERE version = 30;

COMMIT;
