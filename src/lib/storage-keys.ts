/** Centralized localStorage/sessionStorage key registry for Marb0r0Bets. */
export const STORAGE_KEYS = {
  BET_LEDGER: "marb0ro-bets:bet-ledger:v1",
  TIP_JOURNAL: "marb0ro-bets:tip-journal:v1",
  BANKROLL: "marb0ro-bets:bankroll:v1",
  BANKROLL_BETS: "marb0ro-bets:bankroll-bets:v1",
  ODDS_SNAPSHOTS: "marb0ro-bets:odds-snapshots:v1",
  CLOSING_ODDS: "marb0ro-bets:closing-odds:v1",
  TIPSTER_DISCIPLINE: "marb0ro-bets:tipster-discipline:v1",
  AGENT_FAMILY_STATS: "marb0ro-bets:agent-family-stats:v1",
  AGENT_LEARNING: "marb0ro-bets:agent-learning:v1",
  FAMILY_HOLDOUT_META: "marb0ro-bets:family-holdout-meta:v1",
  LEAGUE_MARKET_CALIBRATION: "marb0ro-bets:league-market-calibration:v1",
  HISTORICAL_RESULTS: "marb0ro-bets:historical-results:v1",
  MULTI_SPORT_LEDGER: "marb0ro-bets:multi-sport-forecasts:v1",
  SLOT_SESSIONS: "marb0ro-bets:betclic-slot-sessions:v1",
  SLOT_SESSIONS_RESET_AT: "marb0ro-bets:betclic-slot-sessions-reset-at:v1",
  SLOT_SESSIONS_DELETED_AT: "marb0ro-bets:betclic-slot-sessions-deleted-at:v1",
  SLOT_FAVORITES: "marb0ro-bets:betclic-slot-favorites:v1",
  SLOT_RTP_OVERRIDES: "marb0ro-bets:betclic-slot-rtp-overrides:v1",
  CHALLENGE_STATE: "marb0ro-bets:challenge-1m:v1",
  NOTIFY_ENABLED: "marb0ro-bets:notify-enabled:v1",
  FORECASTS: "marb0ro-bets:forecasts:v1",
  SLIP: "marb0ro-bets:slip:v1",
  STAKE: "marb0ro-bets:stake:v1",
} as const;

export type StorageKeyName = keyof typeof STORAGE_KEYS;
