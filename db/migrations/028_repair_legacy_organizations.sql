-- The origin/main variant of 025 could insert student IDs into user memberships.
-- SQLx accepts its checksum for this upgrade only and applies this file transactionally.
DO $$
DECLARE
  legacy_checksum CONSTANT bytea := decode('e597226cdd65c8c9798dd133e90171386018534770b5a9c1939d5acbc62b45af81ab6feb9f5ca8710dc34df0f8247292', 'hex');
  corrected_checksum CONSTANT bytea := decode('81acb65e7a4469061cfa75f6dcb3e0dd3f0be0c19dac9c8dc2f525857d6d546ccceb163df67d78acb7bb6115d0a8cc3e', 'hex');
  applied_at timestamptz;
  fk record;
  source_table regclass;
  actual_definition text;
BEGIN
  IF to_regclass(format('%I._sqlx_migrations', current_schema())) IS NULL THEN
    RETURN;
  END IF;

  SELECT installed_on INTO applied_at
  FROM _sqlx_migrations
  WHERE version = 25 AND success AND checksum = legacy_checksum
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  FOR fk IN SELECT * FROM (VALUES
    ('organizations', 'owner_user_id', 'users', 'SET NULL', false),
    ('quizzes', 'organization_id', 'organizations', 'CASCADE', true),
    ('users', 'organization_id', 'organizations', 'SET NULL', true),
    ('classes', 'organization_id', 'organizations', 'CASCADE', true),
    ('organization_memberships', 'organization_id', 'organizations', 'CASCADE', false),
    ('organization_memberships', 'user_id', 'users', 'CASCADE', false),
    ('class_memberships', 'class_id', 'classes', 'CASCADE', false),
    ('class_memberships', 'user_id', 'users', 'CASCADE', false)
  ) AS keys(source_name, column_name, target_name, on_delete, may_be_missing)
  LOOP
    source_table := to_regclass(format('%I.%I', current_schema(), fk.source_name));
    IF source_table IS NULL OR to_regclass(format('%I.%I', current_schema(), fk.target_name)) IS NULL THEN
      RAISE EXCEPTION 'migration 025 repair: missing table for %.%', fk.source_name, fk.column_name;
    END IF;

    SELECT pg_get_constraintdef(oid) INTO actual_definition
    FROM pg_constraint
    WHERE conrelid = source_table AND conname = fk.source_name || '_' || fk.column_name || '_fkey';

    IF NOT FOUND AND fk.may_be_missing THEN
      -- Old 025 could skip this FK after finding its name in a different schema.
      EXECUTE format('ALTER TABLE %s ADD FOREIGN KEY (%I) REFERENCES %I.%I(id) ON DELETE %s',
                     source_table, fk.column_name, current_schema(), fk.target_name, fk.on_delete);
    ELSIF actual_definition IS DISTINCT FROM
      format('FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE %s', fk.column_name, fk.target_name, fk.on_delete)
    THEN
      RAISE EXCEPTION 'migration 025 repair: unexpected foreign key for %.%', fk.source_name, fk.column_name;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'class_memberships'::regclass
      AND pg_get_constraintdef(oid) = 'UNIQUE (class_id, user_id)'
  ) THEN
    RAISE EXCEPTION 'migration 025 repair: missing unique class membership constraint';
  END IF;

  -- SQLx records installed_on in the same transaction as 025, whose inserts use now().
  IF NOT EXISTS (
    SELECT 1 FROM organizations WHERE name = '_legacy_default' AND created_at = applied_at
  ) THEN
    RAISE EXCEPTION 'migration 025 repair: 025 ledger timestamp does not match _legacy_default.created_at';
  END IF;

  -- Recover class owners whose teacher insert lost to the earlier student insert.
  UPDATE class_memberships m SET role = 'teacher'
  FROM classes c
  WHERE m.class_id = c.id AND m.user_id = c.owner_id
    AND m.role = 'student' AND m.created_at = applied_at;

  DELETE FROM class_memberships WHERE role = 'student' AND created_at = applied_at;

  UPDATE _sqlx_migrations SET checksum = corrected_checksum
  WHERE version = 25 AND success AND checksum = legacy_checksum;
END $$;
