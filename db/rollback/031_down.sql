-- 031_down.sql: the way back from Release 9.3 to 9.2 and 9.1. Run by hand only,
-- therefore outside db/migrations. The older server is not ready while the ledger
-- names 031. On the way to 8.x run this file first, then 030_down.sql.
--
-- Deletes only the notes that recognise a repeated import of the same child. All
-- children, classes and assignments stay. A child list that was interrupted before
-- can create children twice when it is imported again.
-- Before running it: back up the database and stop Release 9.3.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/rollback/031_down.sql
--
-- Afterwards start 9.2 or 9.1 and check that /readyz answers 200.

BEGIN;

DO $$
BEGIN
  IF (SELECT max(version) FROM _sqlx_migrations) IS DISTINCT FROM 31
     OR NOT (SELECT success FROM _sqlx_migrations WHERE version = 31) THEN
    RAISE EXCEPTION '031_down.sql: the ledger must end with the successful migration 31';
  END IF;
END $$;

DROP TABLE student_create_requests;
DELETE FROM _sqlx_migrations WHERE version = 31;

COMMIT;
