-- Marb0r0Bets — Sprint 01
-- Additive PostgreSQL foundation. Does not alter or migrate existing application tables.
-- Apply once to the target PostgreSQL database after taking a backup.

BEGIN;

CREATE SCHEMA IF NOT EXISTS sports_intelligence;

CREATE TABLE IF NOT EXISTS sports_intelligence.schema_migrations (
  version TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sports_intelligence.competitions (
  competition_id UUID PRIMARY KEY,
  sport TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  country_code CHAR(2),
  season TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT competitions_sport_not_blank CHECK (length(trim(sport)) > 0),
  CONSTRAINT competitions_name_not_blank CHECK (length(trim(canonical_name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS competitions_identity_uq
  ON sports_intelligence.competitions (sport, lower(canonical_name), COALESCE(season, ''));

CREATE TABLE IF NOT EXISTS sports_intelligence.participants (
  participant_id UUID PRIMARY KEY,
  sport TEXT NOT NULL,
  participant_type TEXT NOT NULL CHECK (participant_type IN ('team', 'athlete')),
  canonical_name TEXT NOT NULL,
  country_code CHAR(2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT participants_sport_not_blank CHECK (length(trim(sport)) > 0),
  CONSTRAINT participants_name_not_blank CHECK (length(trim(canonical_name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS participants_identity_uq
  ON sports_intelligence.participants (sport, participant_type, lower(canonical_name));

CREATE TABLE IF NOT EXISTS sports_intelligence.events (
  event_id UUID PRIMARY KEY,
  sport TEXT NOT NULL,
  competition_id UUID REFERENCES sports_intelligence.competitions(competition_id),
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (status IN ('scheduled', 'live', 'finished', 'postponed', 'cancelled', 'unknown')),
  venue TEXT,
  season TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT events_sport_not_blank CHECK (length(trim(sport)) > 0)
);

CREATE INDEX IF NOT EXISTS events_sport_scheduled_idx
  ON sports_intelligence.events (sport, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS events_competition_scheduled_idx
  ON sports_intelligence.events (competition_id, scheduled_at DESC);

CREATE TABLE IF NOT EXISTS sports_intelligence.event_participants (
  event_id UUID NOT NULL REFERENCES sports_intelligence.events(event_id) ON DELETE CASCADE,
  participant_id UUID NOT NULL REFERENCES sports_intelligence.participants(participant_id),
  role TEXT NOT NULL,
  position SMALLINT,
  PRIMARY KEY (event_id, role),
  CONSTRAINT event_participants_role_not_blank CHECK (length(trim(role)) > 0)
);

CREATE INDEX IF NOT EXISTS event_participants_participant_idx
  ON sports_intelligence.event_participants (participant_id, event_id);

CREATE TABLE IF NOT EXISTS sports_intelligence.provider_event_mappings (
  provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_id UUID NOT NULL REFERENCES sports_intelligence.events(event_id),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, provider_event_id),
  CONSTRAINT provider_event_id_not_blank CHECK (length(trim(provider_event_id)) > 0),
  CONSTRAINT provider_name_not_blank CHECK (length(trim(provider)) > 0)
);

CREATE INDEX IF NOT EXISTS provider_event_mappings_event_idx
  ON sports_intelligence.provider_event_mappings (event_id);

CREATE TABLE IF NOT EXISTS sports_intelligence.provider_observations (
  observation_id UUID PRIMARY KEY,
  provider TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('event', 'participant', 'competition', 'odds')),
  provider_entity_id TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  payload_sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT provider_observations_provider_not_blank CHECK (length(trim(provider)) > 0),
  CONSTRAINT provider_observations_entity_not_blank CHECK (length(trim(provider_entity_id)) > 0)
);

CREATE INDEX IF NOT EXISTS provider_observations_lookup_idx
  ON sports_intelligence.provider_observations (provider, entity_type, provider_entity_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS sports_intelligence.event_snapshots (
  snapshot_id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES sports_intelligence.events(event_id),
  provider TEXT NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  payload JSONB NOT NULL,
  payload_sha256 TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT event_snapshots_provider_not_blank CHECK (length(trim(provider)) > 0)
);

CREATE INDEX IF NOT EXISTS event_snapshots_event_time_idx
  ON sports_intelligence.event_snapshots (event_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS sports_intelligence.odds_snapshots (
  odds_snapshot_id UUID PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES sports_intelligence.events(event_id),
  provider TEXT NOT NULL,
  bookmaker TEXT NOT NULL,
  market_key TEXT NOT NULL,
  selection_key TEXT NOT NULL,
  decimal_odds NUMERIC(12, 6) NOT NULL CHECK (decimal_odds > 1),
  captured_at TIMESTAMPTZ NOT NULL,
  is_live BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT odds_snapshots_provider_not_blank CHECK (length(trim(provider)) > 0),
  CONSTRAINT odds_snapshots_bookmaker_not_blank CHECK (length(trim(bookmaker)) > 0),
  CONSTRAINT odds_snapshots_market_not_blank CHECK (length(trim(market_key)) > 0),
  CONSTRAINT odds_snapshots_selection_not_blank CHECK (length(trim(selection_key)) > 0)
);

CREATE INDEX IF NOT EXISTS odds_snapshots_event_market_time_idx
  ON sports_intelligence.odds_snapshots (event_id, market_key, selection_key, captured_at DESC);
CREATE INDEX IF NOT EXISTS odds_snapshots_provider_time_idx
  ON sports_intelligence.odds_snapshots (provider, captured_at DESC);

CREATE TABLE IF NOT EXISTS sports_intelligence.provider_health (
  provider TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('healthy', 'degraded', 'unavailable', 'unconfigured', 'unknown')),
  checked_at TIMESTAMPTZ NOT NULL,
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_success_at TIMESTAMPTZ,
  last_error_code TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT provider_health_name_not_blank CHECK (length(trim(provider)) > 0)
);

COMMENT ON SCHEMA sports_intelligence IS
  'Canonical, provider-neutral sports data. Existing public application tables remain untouched.';
COMMENT ON TABLE sports_intelligence.event_snapshots IS
  'Append-only event observations used to reproduce the information available at prediction time.';
COMMENT ON TABLE sports_intelligence.odds_snapshots IS
  'Append-only bookmaker prices. Never overwrite historical quotes with current prices.';

COMMIT;
