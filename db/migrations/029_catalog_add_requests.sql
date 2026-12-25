-- 029_catalog_add_requests.sql
-- Entry saved for each catalog:add request, so a repeated request never adds a
-- second entry, not even after a server restart.
--
-- entry_id becomes NULL when the entry is deleted. The row stays, so a late
-- repetition does not bring the entry back.
--
-- Idempotent (IF NOT EXISTS). Needs no backfill: older entries have no request.

CREATE TABLE IF NOT EXISTS catalog_add_requests (
  user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_ref VARCHAR(64) NOT NULL,
  entry_id   safe_id     REFERENCES catalog_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, client_ref)
);
CREATE INDEX IF NOT EXISTS idx_catalog_add_requests_entry_id ON catalog_add_requests(entry_id);
