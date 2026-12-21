import assert from "node:assert/strict";
import test from "node:test";
import {
  canSendToChat,
  computeAlertDedupeKey,
  createEmptyLearningState,
  escapeTelegramMarkdownV2,
  evaluateLiveOddsMovement,
  evaluateTrackedPickOutcome,
  filterAlertCandidates,
  formatAudit1024Report,
  formatDailySlateHeader,
  formatDailySummaryAlert,
  formatExpandableQuote,
  formatFormDots,
  formatFullDailySlateMessages,
  formatGroupWelcomeCard,
  formatLearningSummary,
  formatLiveEdgeAlert,
  formatLiveReadingAlert,
  formatPickResultAlert,
  formatPreLiveRadarDigest,
  formatPreLiveReadingCard,
  formatPreMatchDigest,
  formatSinglePickCard,
  formatValueBar,
  getCalibratedProbabilityBias,
  getLearnedMinEdgeBoost,
  getLearningScoreAdjustment,
  hasActiveTrackedPickForMatch,
  isValidPublicHttpUrl,
  parseBotCommand,
  recordChatSend,
  recordLearningOutcome,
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

test("filterAlertCandidates ranks preferred-band A+ above a higher-EV longshot", () => {
  const picks = filterAlertCandidates(
    [
      baseCandidate({
        matchId: "lottery",
        odds: 8.4,
        expectedValue: 0.16,
        edge: 0.05,
        grade: "B",
        historicalMatches: 32,
        probability: 0.14,
      }),
      baseCandidate({
        matchId: "sharp",
        odds: 1.92,
        expectedValue: 0.055,
        edge: 0.04,
        grade: "A+",
        historicalMatches: 96,
        probability: 0.55,
      }),
    ],
    { maxPicks: 2 }
  );
  assert.equal(picks[0].matchId, "sharp");
  assert.equal(picks[1].matchId, "lottery");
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
  assert.ok(digest.includes("Valor"));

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
  assert.deepEqual(parseBotCommand("/stats"), { command: "stats" });
  assert.deepEqual(parseBotCommand("/aprender@marb0ro_bot"), { command: "stats" });
  assert.deepEqual(parseBotCommand("/resultados"), { command: "stats" });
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
  assert.ok(radar.includes("PROGNÓSTICO PRÉ\\-LIVE"));
  assert.ok(radar.includes("DraftKings"));
  assert.ok(radar.includes("sem stake sugerido"));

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

test("formatFormDots, formatValueBar, and formatExpandableQuote render expected Telegram MarkdownV2", () => {
  assert.equal(formatFormDots(["W", "D", "L", "W", "W"]), "🟢🟡🔴🟢🟢");
  assert.equal(formatValueBar(0.063), "■■□□□");
  assert.equal(formatValueBar(0.15), "■■■■■");
  assert.equal(formatValueBar(0.01), "□□□□□");
  assert.equal(formatExpandableQuote(["Linha 1", "Linha 2"]), "**>Linha 1\n>Linha 2||");
});

test("formatSinglePickCard and formatPreLiveReadingCard render rich expandable cards under 4096 chars", () => {
  const richCtx = {
    book: "1xBet",
    homeTeam: {
      name: "US Lecce",
      rank: 15,
      points: 13,
      played: 14,
      goalsFor: 14,
      goalsAgainst: 28,
      form: ["D", "L", "L", "W", "L"] as Array<"W" | "D" | "L">,
      goalsForPerGame: 0.9,
      goalsAgainstPerGame: 2.1,
      venueLabel: "em casa" as const,
    },
    awayTeam: {
      name: "FC Internazionale Milano",
      rank: 2,
      points: 34,
      played: 14,
      goalsFor: 43,
      goalsAgainst: 24,
      form: ["W", "D", "W", "D", "D"] as Array<"W" | "D" | "L">,
      goalsForPerGame: 2.4,
      goalsAgainstPerGame: 2.0,
      venueLabel: "fora" as const,
    },
    h2h: [
      { dateLabel: "21/02/26", home: "US Lecce", score: "0-2", away: "FC Internazionale Milano" },
      { dateLabel: "14/01/26", home: "FC Internazionale Milano", score: "1-0", away: "US Lecce" },
    ],
    probs: {
      homePct: 19,
      drawPct: 21,
      awayPct: 61,
      over15Pct: 82,
      over25Pct: 60,
      over35Pct: 38,
      bttsPct: 57,
      homeXg: 1.05,
      awayXg: 2.06,
      leagueAvgGoals: 2.58,
      modalScore: "1-2",
      modalScorePct: 10,
    },
  };

  const card = formatSinglePickCard(
    baseCandidate({
      match: "US Lecce vs FC Internazionale Milano",
      league: "Serie A",
      market: "Under 3.5",
      selection: "Menos de 3.5 golos",
      odds: 1.83,
      probability: 0.62,
      expectedValue: 0.063,
      book: "1xBet",
      context: richCtx,
    }),
    { appUrl: "https://marb0ro-bets.vercel.app" }
  );
  assert.ok(card.length < 4096);
  assert.ok(card.includes("US Lecce vs FC Internazionale Milano"));
  assert.ok(card.includes("1xBet"));
  assert.ok(card.includes("Valor"));
  assert.ok(card.includes("■■□□□"));
  assert.ok(card.includes("Análise completa"));
  assert.ok(card.includes("**>"));
  assert.ok(card.endsWith("||") || card.includes("||"));
  assert.ok(card.includes("🟡🔴🔴🟢🔴"));
  assert.ok(card.includes("21/02/26"));
  assert.ok(card.includes("1\\.05"));

  const radarCard = formatPreLiveReadingCard({
    matchId: "m-rad",
    league: "Liga Portugal",
    match: "Braga vs Académico de Viseu",
    kickoff: "2026-12-22T20:15:00Z",
    pickLabel: "Braga (1)",
    safeLine: "Braga ou Empate (1X)",
    odd: 1.41,
    fairProbPct: 68.2,
    modelProbPct: 58.0,
    xgHome: 1.75,
    xgAway: 0.85,
    over25Pct: 52.0,
    bttsPct: 48.0,
    book: "DraftKings",
    historicalMatches: 12,
    context: richCtx,
  });
  assert.ok(radarCard.includes("PROGNÓSTICO PRÉ\\-LIVE"));
  assert.ok(radarCard.includes("sem stake sugerido"));
  assert.ok(radarCard.includes("**>"));
});

test("evaluateTrackedPickOutcome handles early live settlement and full-time markets honestly", () => {
  // Live early decisions
  assert.equal(evaluateTrackedPickOutcome({ market: "Over 1.5" }, 2, 0, "in"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "Over 2.5" }, 1, 1, "in"), null);
  assert.equal(evaluateTrackedPickOutcome({ market: "Under 2.5" }, 2, 1, "in"), "RED");
  assert.equal(evaluateTrackedPickOutcome({ market: "Under 3.5" }, 1, 1, "in"), null);
  assert.equal(evaluateTrackedPickOutcome({ market: "BTTS Yes" }, 1, 1, "in"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "BTTS No" }, 1, 1, "in"), "RED");
  assert.equal(evaluateTrackedPickOutcome({ market: "1" }, 2, 0, "in"), null);

  // Full-time decisions
  assert.equal(evaluateTrackedPickOutcome({ market: "1" }, 2, 1, "post"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "2" }, 2, 1, "post"), "RED");
  assert.equal(evaluateTrackedPickOutcome({ market: "X" }, 1, 1, "post"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "1X" }, 1, 1, "post"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "DNB Home" }, 1, 1, "post"), "VOID");
  assert.equal(evaluateTrackedPickOutcome({ market: "Under 3.5" }, 1, 2, "post"), "GREEN");
  assert.equal(evaluateTrackedPickOutcome({ market: "UnknownMarket" }, 1, 0, "post"), null);
});

test("formatPickResultAlert formats GREEN, RED, and VOID alerts clearly without fake stakes", () => {
  const green = formatPickResultAlert(
    {
      home: "Burnley",
      away: "Stoke City",
      selection: "Stoke City · mais de 1.5 golos",
      odds: 1.44,
      stakeUnits: 2,
      placedPhase: "in",
      placedMinute: 32,
      placedScore: "0-1",
    },
    "GREEN",
    { homeScore: 2, awayScore: 3, minute: 73, finished: false }
  );
  assert.ok(green.includes("🟢 *GREEN*"));
  assert.ok(green.includes("Burnley *2\\-3* Stoke City"));
  assert.ok(green.includes("tip aos 32', com 0\\-1"));
  assert.ok(green.includes("\\+0,88 u"));

  const red = formatPickResultAlert(
    {
      home: "Burnley",
      away: "Stoke City",
      selection: "Stoke City (2)",
      odds: 1.67,
      stakeUnits: 1.5,
      placedPhase: "pre",
      placedMinute: null,
      placedScore: null,
    },
    "RED",
    { homeScore: 3, awayScore: 2, finished: true }
  );
  assert.ok(red.includes("🔴 *RED*"));
  assert.ok(red.includes("FT"));
  assert.ok(red.includes("pré\\-live"));
  assert.ok(red.includes("\\-1,50 u"));

  const voidNoStake = formatPickResultAlert(
    {
      home: "Braga",
      away: "Vitória",
      selection: "Braga (1)",
      odds: 1.8,
      stakeUnits: null,
      placedPhase: "pre",
      placedMinute: null,
      placedScore: null,
    },
    "VOID",
    { homeScore: 1, awayScore: 1, finished: true }
  );
  assert.ok(voidNoStake.includes("⚪ *VOID*"));
  assert.ok(voidNoStake.includes("sem stake sugerido"));

  const liveGoalGreen = formatPickResultAlert(
    {
      home: "Benfica",
      away: "Porto",
      selection: "Benfica vs Porto · Mais de 2.5 golos",
      odds: 1.0,
      stakeUnits: null,
      placedPhase: "in",
      placedMinute: 38,
      placedScore: "1-0",
    },
    "GREEN",
    { homeScore: 2, awayScore: 1, minute: 71, finished: false }
  );
  assert.ok(liveGoalGreen.includes("🟢 *GREEN*"));
  assert.ok(!liveGoalGreen.includes("@ *1\\.00*"));
});

test("formatDailySlateHeader and reactive live goal/red-card cards format cleanly", () => {
  const header = formatDailySlateHeader({
    dateLabel: "21/12",
    totalMatches: 12,
    valueCount: 2,
    appUrl: "https://marb0ro-bets.vercel.app",
  });
  assert.ok(header.includes("CARTAZ DO DIA"));
  assert.ok(header.includes("12 jogos"));
  assert.ok(header.includes("2 com valor confirmado"));

  const goalCard = formatLiveReadingAlert({
    matchId: "m-benfica",
    league: "Liga Portugal",
    match: "Rio Ave vs Benfica",
    minute: 38,
    score: "0-1",
    detail: "38'",
    trendLabel: "Benfica em vantagem",
    confidenceLabel: "modelo + estado do jogo",
    over25Pct: 68,
    bttsPct: 54,
    liveOdds: null,
    historicalMatches: 28,
    eventBadge: "GOLO · BENFICA MARCOU",
    nextCallLabel: "Mais de 1.5 golos",
    nextCallReason: "Após o golo de Benfica (0-1), ainda há tempo e ritmo ofensivo para surgir pelo menos mais 1 golo.",
  });
  assert.ok(goalCard.includes("GOLO · BENFICA MARCOU · 38'"));
  assert.ok(goalCard.includes("A seguir: MAIS DE 1\\.5 GOLOS"));

  const redCard = formatLiveReadingAlert({
    matchId: "m-red",
    league: "Liga Portugal",
    match: "Sporting vs Braga",
    minute: 52,
    score: "1-1",
    detail: "52'",
    trendLabel: "Jogo equilibrado",
    confidenceLabel: "estado do jogo",
    over25Pct: 75,
    bttsPct: 100,
    liveOdds: null,
    historicalMatches: 20,
    eventBadge: "EXPULSÃO · BRAGA",
    nextCallLabel: "Mais de 2.5 golos",
    nextCallReason: "Braga ficou reduzida a 10 jogadores aos 52'.",
  });
  assert.ok(redCard.includes("🚨"));
  assert.ok(redCard.includes("EXPULSÃO · BRAGA"));
});

test("hasActiveTrackedPickForMatch blocks duplicate picks until settled and respects chatId/phase", () => {
  const picks = [
    { matchId: "m-1", chatId: "-1001", placedPhase: "in" as const, settledAt: null },
    { matchId: "m-2", chatId: "-1001", placedPhase: "in" as const, settledAt: "2026-12-20T20:00:00Z" },
  ];
  assert.equal(hasActiveTrackedPickForMatch(picks, "m-1", "-1001", "in"), true);
  assert.equal(hasActiveTrackedPickForMatch(picks, "m-1", "-1001", "pre"), false);
  assert.equal(hasActiveTrackedPickForMatch(picks, "m-1", "-1002", "in"), false);
  assert.equal(hasActiveTrackedPickForMatch(picks, "m-1", "-1001"), true);
  // Already settled -> unlocked for a new live call
  assert.equal(hasActiveTrackedPickForMatch(picks, "m-2", "-1001", "in"), false);
});

test("continuous learning tracks outcomes, pauses weak markets, boosts strong ones, and formats honestly", () => {
  const state = createEmptyLearningState("2026-12-20T12:00:00Z");

  // 7 straight RED on OVER 2.5 -> should tighten threshold and flag avoid: true
  for (let i = 0; i < 7; i++) {
    recordLearningOutcome(
      state,
      { market: "Over 2.5", league: "Serie A", placedPhase: "in", odds: 1.9, stakeUnits: 1 },
      "RED",
      `2026-12-20T1${i}:00:00Z`
    );
  }
  const overAdj = getLearningScoreAdjustment(state, "Serie A", "Over 3.5", "in");
  assert.equal(overAdj.avoid, true);
  assert.ok(overAdj.adjustment < 0);
  assert.ok(getLearnedMinEdgeBoost(state, "Serie A", "Over 2.5") > 0);

  // 6 straight GREEN on UNDER 3.5 -> should earn positive priority adjustment
  for (let i = 0; i < 6; i++) {
    recordLearningOutcome(
      state,
      { market: "Under 3.5", league: "Liga Portugal", placedPhase: "pre", odds: 1.8, stakeUnits: 1 },
      "GREEN",
      `2026-12-20T2${i % 4}:00:00Z`
    );
  }
  const underAdj = getLearningScoreAdjustment(state, "Liga Portugal", "Under 2.5", "pre");
  assert.equal(underAdj.avoid, false);
  assert.ok(underAdj.adjustment > 0);

  // VOID increments void count without wrecking hit rate
  recordLearningOutcome(
    state,
    { market: "DNB Home", league: "Liga Portugal", placedPhase: "pre", odds: 1.75, stakeUnits: 1 },
    "VOID"
  );
  assert.equal(state.totalGreen, 6);
  assert.equal(state.totalRed, 7);
  assert.equal(state.totalVoid, 1);

  const summary = formatLearningSummary(state, "https://marb0ro-bets.vercel.app");
  assert.ok(summary.length < 4096);
  assert.ok(summary.includes("APRENDIZAGEM CONTÍNUA"));
  assert.ok(summary.includes("⛔ travado"));
  assert.ok(summary.includes("⭐ prioridade"));
  assert.ok(summary.includes("nenhum modelo garante 100% GREEN"));
});

test("continuous learning computes Brier score, calibration bias, league throttling, and enhanced live card", () => {
  const state = createEmptyLearningState("2026-12-20T12:00:00Z");

  // 8 overconfident predictions on Serie A / Over 2.5 (predicted 0.80, hit only 2/8 = 0.25)
  for (let i = 0; i < 8; i++) {
    recordLearningOutcome(
      state,
      {
        market: "Over 2.5",
        league: "Serie A",
        placedPhase: "in",
        odds: 1.85,
        stakeUnits: 1,
        probability: 0.8,
      },
      i < 2 ? "GREEN" : "RED",
      `2026-12-20T1${i}:00:00Z`
    );
  }
  const bias = getCalibratedProbabilityBias(state, "Serie A", "Over 2.5", "in");
  assert.ok(bias > 0.04 && bias <= 0.12);

  const brier = state.byMarketBucket["OVER"]?.avgBrier ?? null;
  assert.ok(brier !== null && brier > 0.3);

  // League-level auto-throttle after 8 decided picks with poor EMA and negative units
  const leagueAdj = getLearningScoreAdjustment(state, "Serie A", "1", "pre");
  assert.equal(leagueAdj.avoid, true);
  assert.ok(leagueAdj.adjustment < 0);

  // Add a strong league to verify top/bottom leagues + Brier + units in summary
  for (let i = 0; i < 5; i++) {
    recordLearningOutcome(
      state,
      {
        market: "Under 3.5",
        league: "Liga Portugal",
        placedPhase: "pre",
        odds: 1.9,
        stakeUnits: 1,
        probability: 0.62,
      },
      i < 4 ? "GREEN" : "RED",
      `2026-12-20T2${i % 4}:00:00Z`
    );
  }
  const summary = formatLearningSummary(state, "https://marb0ro-bets.vercel.app");
  assert.ok(summary.includes("Brier"));
  assert.ok(summary.includes("viés"));
  assert.ok(summary.includes("Ligas"));
  assert.ok(summary.includes("Serie A"));
  assert.ok(summary.includes("Liga Portugal"));

  // Enriched live card renders Dixon-Coles remaining xG, live prob, momentum, and VAR freeze alert
  const liveCard = formatLiveReadingAlert({
    matchId: "m-var",
    league: "Premier League",
    match: "Arsenal vs Liverpool",
    minute: 63,
    score: "1-1",
    detail: "63'",
    trendLabel: "Pressão do Arsenal",
    confidenceLabel: "modelo live Dixon-Coles",
    over25Pct: 71,
    bttsPct: 100,
    liveOdds: { home: 2.1, draw: 3.3, away: 3.6 },
    historicalMatches: 35,
    nextCallLabel: "Mais de 2.5 golos",
    nextCallReason: "Ritmo elevado de remates enquadrados.",
    liveProbPct: { home: 44, draw: 29, away: 27 },
    remainingXg: { home: 0.85, away: 0.57 },
    momentumNote: "Arsenal dominou os últimos 15' (4 remates)",
    varFreezeAlert: true,
    trustGrade: "B",
  });
  assert.ok(liveCard.includes("44%"));
  assert.ok(liveCard.includes("1\\.42"));
  assert.ok(liveCard.includes("0\\.85"));
  assert.ok(liveCard.includes("VAR"));
  assert.ok(liveCard.includes("Arsenal dominou"));
});

test("parseBotCommand handles /hoje /resumo /estudo and 00:01 full slate + 23:59 summary format completely", () => {
  assert.deepEqual(parseBotCommand("/hoje"), { command: "hoje" });
  assert.deepEqual(parseBotCommand("/cartaz@marb0ro_bot"), { command: "hoje" });
  assert.deepEqual(parseBotCommand("/resumo"), { command: "resumo" });
  assert.deepEqual(parseBotCommand("/fecho"), { command: "resumo" });
  assert.deepEqual(parseBotCommand("/estudo"), { command: "estudo" });
  assert.deepEqual(parseBotCommand("/historico"), { command: "estudo" });

  // 30 matches must chunk across multiple <4096-char messages without dropping ANY match
  const thirtyReadings = Array.from({ length: 30 }, (_, i) => ({
    matchId: `m-${i + 1}`,
    league: "Liga Teste",
    match: `EquipaCasa${i + 1} vs EquipaFora${i + 1}`,
    kickoff: `2026-12-21T${String(10 + Math.floor(i / 3)).padStart(2, "0")}:00:00Z`,
    pickLabel: `EquipaCasa${i + 1} (1)`,
    safeLine: i % 2 === 0 ? `EquipaCasa${i + 1} ou Empate (1X)` : null,
    odd: 1.85,
    fairProbPct: 52,
    modelProbPct: 58,
    xgHome: 1.6,
    xgAway: 1.1,
    over25Pct: 52,
    bttsPct: 48,
    book: "1xBet",
    historicalMatches: 40,
    innovationScore: 68,
    innovationGrade: "A" as const,
  }));
  const slateMsgs = formatFullDailySlateMessages({
    dateLabel: "21/12",
    readings: thirtyReadings,
    valueMatchIds: ["m-1", "m-15"],
    studyMatchesCount: 1840,
    studyQualityScore: 82,
    appUrl: "https://marb0ro-bets.vercel.app",
  });
  assert.ok(slateMsgs.length >= 2);
  const joinedSlate = slateMsgs.join("\n");
  assert.ok(slateMsgs.every((m) => m.length < 4096));
  assert.ok(joinedSlate.includes("EquipaCasa1 vs EquipaFora1"));
  assert.ok(joinedSlate.includes("EquipaCasa30 vs EquipaFora30"));
  assert.ok(joinedSlate.includes("Total de jogos na lista: *30*"));
  assert.ok(joinedSlate.includes("1840j"));

  // 23:59 daily summary with GREEN, RED, VOID, and PENDING picks + study snapshot
  const summaryMsgs = formatDailySummaryAlert({
    dateLabel: "21/12",
    picks: [
      {
        id: "p1",
        chatId: "-1001",
        messageId: 1,
        matchId: "m1",
        leagueId: "por.1",
        league: "Liga Portugal",
        home: "Benfica",
        away: "Estoril",
        market: "1",
        selection: "Benfica (1)",
        odds: 1.5,
        stakeUnits: 2,
        placedAt: "2026-12-21T00:02:00Z",
        placedPhase: "pre",
        placedMinute: null,
        placedScore: null,
        settledAt: "2026-12-21T21:00:00Z",
        outcome: "GREEN",
        innovationScore: 76,
      },
      {
        id: "p2",
        chatId: "-1001",
        messageId: 2,
        matchId: "m2",
        leagueId: "eng.1",
        league: "Premier League",
        home: "Arsenal",
        away: "Chelsea",
        market: "Over 2.5",
        selection: "Mais de 2.5 golos",
        odds: 1.9,
        stakeUnits: 1,
        placedAt: "2026-12-21T18:35:00Z",
        placedPhase: "in",
        placedMinute: 35,
        placedScore: "0-0",
        settledAt: "2026-12-21T20:00:00Z",
        outcome: "RED",
        innovationScore: 60,
      },
      {
        id: "p3",
        chatId: "-1001",
        messageId: 3,
        matchId: "m3",
        leagueId: "esp.1",
        league: "La Liga",
        home: "Sevilla",
        away: "Betis",
        market: "DNB Home",
        selection: "Sevilla (DNB)",
        odds: 1.75,
        stakeUnits: 1,
        placedAt: "2026-12-21T20:00:00Z",
        placedPhase: "pre",
        placedMinute: null,
        placedScore: null,
        settledAt: "2026-12-21T22:00:00Z",
        outcome: "VOID",
        innovationScore: 62,
      },
      {
        id: "p4",
        chatId: "-1001",
        messageId: 4,
        matchId: "m4",
        leagueId: "usa.1",
        league: "MLS",
        home: "LAFC",
        away: "Seattle",
        market: "1",
        selection: "LAFC (1)",
        odds: 1.8,
        stakeUnits: null,
        placedAt: "2026-12-21T23:30:00Z",
        placedPhase: "in",
        placedMinute: 20,
        placedScore: "0-0",
        settledAt: null,
        outcome: null,
      },
    ],
    study: {
      totalMatches: 1852,
      dataQualityScore: 84,
      lastBackfillAdded: 12,
      leaguesReadyCount: 14,
      driftNote: "Estável (golos 2.68/j · empate 25%).",
      rollingBrier: 0.214,
    },
    appUrl: "https://marb0ro-bets.vercel.app",
  });
  const sumText = summaryMsgs.join("\n");
  assert.ok(summaryMsgs.every((m) => m.length < 4096));
  assert.ok(sumText.includes("RESUMO DO DIA · 21/12"));
  assert.ok(sumText.includes("GREEN: *1*"));
  assert.ok(sumText.includes("RED: *1*"));
  assert.ok(sumText.includes("VOID: *1*"));
  assert.ok(sumText.includes("Aberto: *1*"));
  assert.ok(sumText.includes("0,00 u"));
  assert.ok(sumText.includes("66\\.0/100"));
  assert.ok(sumText.includes("1852 jogos"));
  assert.ok(sumText.includes("\\+12"));
});

test("parseBotCommand handles /grupo and /auditoria and renders clean professional group/audit cards", () => {
  assert.deepEqual(parseBotCommand("/grupo"), { command: "grupo" });
  assert.deepEqual(parseBotCommand("/regras@marb0ro_bot"), { command: "grupo" });
  assert.deepEqual(parseBotCommand("/auditoria"), { command: "auditoria" });
  assert.deepEqual(parseBotCommand("/agentes"), { command: "auditoria" });

  const welcome = formatGroupWelcomeCard("https://marb0ro-bets.vercel.app");
  assert.ok(welcome.includes("GUIA DO CANAL"));
  assert.ok(welcome.includes("00:01"));
  assert.ok(welcome.includes("23:59"));
  assert.ok(welcome.includes("/auditoria"));
  assert.ok(welcome.length < 4096);

  const audit = formatAudit1024Report({
    totalChecks: 1024,
    passCount: 612,
    tuneCount: 210,
    addCount: 150,
    removeCount: 52,
    healthScore: 71,
    topRemovals: ["quarentena_curta · 1X2_Casa (2.20-3.50)"],
    topAdditions: ["Recolha de calibração para DC"],
    topTunes: ["Escalar 1X2 para linha protegida"],
    agentWeights: [
      { family: "mercado", weight: 0.24, emaBrier: 0.21 },
      { family: "forca_xg", weight: 0.19, emaBrier: 0.22 },
    ],
    appUrl: "https://marb0ro-bets.vercel.app",
  });
  assert.ok(audit.includes("1024 REGRAS"));
  assert.ok(audit.includes("71/100"));
  assert.ok(audit.includes("mercado"));
  assert.ok(audit.includes("RETIRAR: 52"));
  assert.ok(audit.length < 4096);
});





