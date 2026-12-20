import assert from "node:assert/strict";
import test from "node:test";
import {
  canSendToChat,
  computeAlertDedupeKey,
  escapeTelegramMarkdownV2,
  evaluateLiveOddsMovement,
  filterAlertCandidates,
  formatLiveEdgeAlert,
  formatLiveReadingAlert,
  formatPreLiveRadarDigest,
  formatPreMatchDigest,
  isValidPublicHttpUrl,
  parseBotCommand,
  recordChatSend,
  type TelegramAlertCandidate,
} from "./telegram-alerts.ts";

const baseCandidate = (overrides: Partial<TelegramAlertCandidate> = {}): TelegramAlertCandidate => ({
  pickId: "pick-1",
  matchId: "m-1",
  match: "Benfica vs Porto",
  league: "Liga Portugal",
  kickoff: "2026-12-20T20:30:00Z",
  market: "1",
  selection: "Benfica",
  odds: 1.95,
  probability: 0.56,
  edge: 0.045,
  expectedValue: 0.092,
  historicalMatches: 40,
  grade: "A",
  degraded: false,
  ...overrides,
});

test("escapeTelegramMarkdownV2 escapes all Telegram reserved symbols", () => {
  const out = escapeTelegramMarkdownV2("EV +6.4% (odd 1.92) [A+] - #1!");
  assert.ok(out.includes("\\+"));
  assert.ok(out.includes("\\."));
  assert.ok(out.includes("\\("));
  assert.ok(out.includes("\\)"));
  assert.ok(out.includes("\\["));
  assert.ok(out.includes("\\]"));
  assert.ok(out.includes("\\-"));
  assert.ok(out.includes("\\#"));
  assert.ok(out.includes("\\!"));
});

test("filterAlertCandidates enforces quality gates, deduplication, and EV ordering", () => {
  const sent = new Set([computeAlertDedupeKey("pre", "m-dup", "1")]);
  const picks = filterAlertCandidates(
    [
      baseCandidate({ matchId: "m-low-ev", expectedValue: 0.01 }),
      baseCandidate({ matchId: "m-low-sample", historicalMatches: 18 }),
      baseCandidate({ matchId: "m-degraded", degraded: true }),
      baseCandidate({ matchId: "m-dup" }),
      baseCandidate({ matchId: "m-good-1", expectedValue: 0.04 }),
      baseCandidate({ matchId: "m-good-2", expectedValue: 0.11 }),
      baseCandidate({ matchId: "m-good-2", expectedValue: 0.09 }),
    ],
    { sentKeys: sent, maxPicks: 5 }
  );
  assert.equal(picks.length, 2);
  assert.equal(picks[0].matchId, "m-good-2");
  assert.equal(picks[1].matchId, "m-good-1");
});

test("evaluateLiveOddsMovement accepts valid post-move edge and blocks collapsed edge", () => {
  const good = evaluateLiveOddsMovement({
    eventId: "e1",
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "Liga Portugal",
    minute: 67,
    score: "2-1",
    market: "Over 3.5",
    selection: "Mais de 3.5",
    modelProb: 0.54,
    oldOdds: 1.85,
    newOdds: 2.1,
  });
  assert.equal(good.shouldAlert, true);
  assert.ok(good.newEv > 0.1);

  const collapsed = evaluateLiveOddsMovement({
    eventId: "e2",
    matchId: "m1",
    match: "Benfica vs Porto",
    league: "Liga Portugal",
    minute: 69,
    score: "2-1",
    market: "Over 3.5",
    selection: "Mais de 3.5",
    modelProb: 0.54,
    oldOdds: 2.1,
    newOdds: 1.78,
  });
  assert.equal(collapsed.shouldAlert, false);
});

test("formatters produce valid non-empty messages with safe URL validation", () => {
  const digest = formatPreMatchDigest([baseCandidate({ alternativeLine: "Benfica (DNB)" })], {
    nowIso: "2026-12-19T09:00:00Z",
    appUrl: "https://marb0ro-bets.vercel.app",
  });
  assert.ok(digest.includes("MARB0R0BETS"));
  assert.ok(digest.includes("marb0ro\\-bets\\.vercel\\.app"));
  assert.ok(digest.includes("/stop"));

  const liveInput = {
    eventId: "e1",
    matchId: "m1",
    match: "Arsenal vs Chelsea",
    league: "Premier League",
    minute: 54,
    score: "1-1",
    market: "Over 2.5",
    selection: "Mais de 2.5",
    modelProb: 0.62,
    oldOdds: 1.7,
    newOdds: 1.9,
  };
  const liveMsg = formatLiveEdgeAlert(liveInput, evaluateLiveOddsMovement(liveInput), "javascript:alert(1)");
  assert.ok(liveMsg.includes("AO VIVO"));
  assert.ok(!liveMsg.includes("javascript"));
  assert.equal(isValidPublicHttpUrl("http://127.0.0.1:3000"), null);
  assert.equal(isValidPublicHttpUrl("https://marb0ro-bets.vercel.app/"), "https://marb0ro-bets.vercel.app");
});

test("canSendToChat enforces hourly cap and 1.1s interval spacing", () => {
  const hist: Record<string, number[]> = {};
  const now = 1_700_000_000_000;
  assert.equal(canSendToChat(hist, "-100123", now).allowed, true);
  recordChatSend(hist, "-100123", now);
  assert.equal(canSendToChat(hist, "-100123", now + 500).allowed, false);
  assert.equal(canSendToChat(hist, "-100123", now + 1500).allowed, true);
  for (let i = 1; i < 10; i++) {
    recordChatSend(hist, "-100123", now + i * 2000);
  }
  assert.equal(canSendToChat(hist, "-100123", now + 30_000).allowed, false);
});

test("parseBotCommand parses subscriber commands safely", () => {
  assert.deepEqual(parseBotCommand("/start"), { command: "start" });
  assert.deepEqual(parseBotCommand("/stop@marb0ro_bot"), { command: "stop" });
  assert.deepEqual(parseBotCommand("/picks"), { command: "picks" });
  assert.deepEqual(parseBotCommand("/live@marb0ro_bot"), { command: "live" });
  assert.deepEqual(parseBotCommand("/aovivo"), { command: "live" });
  assert.deepEqual(parseBotCommand("/ev 4,5"), { command: "ev", value: 0.045 });
  assert.deepEqual(parseBotCommand("/ev 99"), { command: "ev" });
  assert.deepEqual(parseBotCommand("olá"), { command: null });
});

test("pre-live radar and live reading formatters escape content cleanly", () => {
  const radar = formatPreLiveRadarDigest(
    [
      {
        matchId: "m-radar",
        league: "Liga Portugal",
        match: "Braga vs Académico de Viseu",
        kickoff: "2026-12-22T20:15:00Z",
        pickLabel: "Braga (1)",
        safeLine: "Braga ou Empate (1X)",
        odd: 1.41,
        fairProbPct: 68.2,
        modelProbPct: 54.0,
        xgHome: 1.75,
        xgAway: 0.85,
        over25Pct: 52.0,
        bttsPct: 48.0,
        book: "DraftKings",
        historicalMatches: 12,
      },
    ],
    { nowIso: "2026-12-20T21:00:00Z", appUrl: "https://marb0ro-bets.vercel.app" }
  );
  assert.ok(radar.includes("PROGNÓSTICOS PRÉ\\-LIVE"));
  assert.ok(radar.includes("DraftKings"));
  assert.ok(radar.includes("/picks"));

  const liveRead = formatLiveReadingAlert({
    matchId: "m-live",
    league: "Premier League",
    match: "Chelsea vs Aston Villa",
    minute: 58,
    score: "1-0",
    detail: "58'",
    trendLabel: "Chelsea a segurar vantagem",
    confidenceLabel: "moderada",
    over25Pct: 61,
    bttsPct: 57,
    liveOdds: { home: 1.52, draw: 3.9, away: 6.4 },
    historicalMatches: 22,
  });
  assert.ok(liveRead.includes("AO VIVO"));
  assert.ok(liveRead.includes("1\\.52"));
});
