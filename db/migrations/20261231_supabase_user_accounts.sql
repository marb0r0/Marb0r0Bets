-- Commercial accounts foundation for Marb0r0Bets.
-- Supabase Auth owns identity; Neon remains the application database.
-- Intentionally does not copy or expose the legacy shared "primary" workspace.

CREATE TABLE IF NOT EXISTS marborobets_users (
  supabase_user_id UUID PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS marborobets_users_email_active_uq
  ON marborobets_users (LOWER(email))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS marborobets_user_workspace (
  supabase_user_id UUID PRIMARY KEY
    REFERENCES marborobets_users (supabase_user_id) ON DELETE CASCADE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS marborobets_entitlements (
  supabase_user_id UUID PRIMARY KEY
    REFERENCES marborobets_users (supabase_user_id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free'
    CHECK (plan IN ('free', 'pro')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'trialing', 'past_due', 'canceled', 'expired')),
  source TEXT NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'admin', 'payment_provider')),
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS marborobets_entitlements_plan_status_idx
  ON marborobets_entitlements (plan, status);

COMMENT ON TABLE marborobets_users IS
  'Application profile keyed by the immutable Supabase Auth user UUID. Neon stores profile metadata, not passwords.';
COMMENT ON TABLE marborobets_user_workspace IS
  'Private user-owned workspace. Every read/write must use the authenticated Supabase UUID from server-verified claims.';
COMMENT ON TABLE marborobets_entitlements IS
  'Server-side plan entitlement. Never trust a plan value submitted by the browser.';

-- Backfill is deliberately not automatic: the legacy primary workspace is shared
-- and cannot safely be assigned to an individual account without owner review.
