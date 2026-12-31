-- Back up chosen covers before reverting to a server without cover support.
BEGIN;
LOCK TABLE _sqlx_migrations IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF (SELECT max(version) FROM _sqlx_migrations) IS DISTINCT FROM 33
     OR NOT (SELECT success FROM _sqlx_migrations WHERE version = 33) THEN
    RAISE EXCEPTION '033_down.sql: the ledger must end with the successful migration 33';
  END IF;
END $$;
ALTER TABLE quizzes DROP COLUMN cover;
DELETE FROM _sqlx_migrations WHERE version = 33;
COMMIT;
