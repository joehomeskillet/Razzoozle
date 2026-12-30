ALTER TABLE submissions
  ADD COLUMN catalog_entry_id safe_id REFERENCES catalog_entries(id) ON DELETE SET NULL,
  ADD COLUMN decided_at TIMESTAMPTZ,
  ADD COLUMN deleted_at TIMESTAMPTZ;

-- A foreign-key action can change the visible destination without moderation.
CREATE FUNCTION bump_submission_version_on_target_loss() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := COALESCE(OLD.version, 0) + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER submission_target_loss_version
  BEFORE UPDATE OF quiz_id, catalog_entry_id ON submissions
  FOR EACH ROW
  WHEN (OLD.decided_at IS NOT NULL AND NEW.version IS NOT DISTINCT FROM OLD.version
        AND ((OLD.quiz_id IS NOT NULL AND NEW.quiz_id IS NULL)
             OR (OLD.catalog_entry_id IS NOT NULL AND NEW.catalog_entry_id IS NULL)))
  EXECUTE FUNCTION bump_submission_version_on_target_loss();
