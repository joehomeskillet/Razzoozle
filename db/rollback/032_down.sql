-- Run by hand after stopping 10.3.1 and backing up the database.
-- Tombstones are removed so 10.3 does not show them as empty submissions.

BEGIN;

LOCK TABLE _sqlx_migrations IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF (SELECT max(version) FROM _sqlx_migrations) IS DISTINCT FROM 32
     OR NOT (SELECT success FROM _sqlx_migrations WHERE version = 32) THEN
    RAISE EXCEPTION '032_down.sql: the ledger must end with the successful migration 32';
  END IF;
END $$;

DELETE FROM submissions WHERE deleted_at IS NOT NULL;

DROP TRIGGER submission_target_loss_version ON submissions;
DROP FUNCTION bump_submission_version_on_target_loss();

ALTER TABLE submissions
  DROP COLUMN catalog_entry_id,
  DROP COLUMN decided_at,
  DROP COLUMN deleted_at;

DELETE FROM _sqlx_migrations WHERE version = 32;

COMMIT;
