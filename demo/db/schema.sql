-- BackendKit Bookmarks — Supabase schema
-- Paste this into the Supabase SQL editor (Dashboard → SQL Editor → New query)

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE bookmarks (
  id          UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  instance_id TEXT        NOT NULL,
  url         TEXT        NOT NULL,
  title       TEXT        NOT NULL,
  description TEXT,
  tags        TEXT[]      NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- indexes for the two common query patterns
CREATE INDEX idx_bookmarks_instance         ON bookmarks (instance_id);
CREATE INDEX idx_bookmarks_instance_created ON bookmarks (instance_id, created_at DESC);
CREATE INDEX idx_bookmarks_tags             ON bookmarks USING GIN (tags);

-- auto-update updated_at on PATCH
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bookmarks_set_updated_at
  BEFORE UPDATE ON bookmarks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Row Level Security
-- Using service key only (no user auth yet). The policy below allows all
-- operations via the service role. When you add JWT auth, replace this with
-- a policy that checks instance_id against the JWT sub claim.
ALTER TABLE bookmarks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "allow_all_via_service_key" ON bookmarks
  FOR ALL
  USING (true)
  WITH CHECK (true);
