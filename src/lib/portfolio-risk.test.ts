import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePortfolioRisk, DEFAULT_PORTFOLIO_RISK } from "./portfolio-risk.ts";

test("allows first tip in a league at full stake", () => {
  const g = evaluatePortfolioRisk({
    bankroll: 1000,
    desiredStakePct: 0.015,
    league: "Liga Portugal",
    kickoff: "2026-12-20T20:00:00Z",
    openBets: [],
  });
  assert.equal(g.allowed, true);
  assert.ok(Math.abs(g.adjustedStakePct - 0.015) < 1e-9);
});

test("blocks when max open per league is reached", () => {
  const open = [1, 2, 3].map((i) => ({
    id: `b${i}`,
    matchId: `m${i}`,
    league: "Premier League",
    stake: 10,
    kickoff: "2026-12-20T15:00:00Z",
    status: "open",
  }));
  const g = evaluatePortfolioRisk({
    bankroll: 1000,
    desiredStakePct: 0.01,
    league: "Premier League",
    kickoff: "2026-12-20T17:00:00Z",
    openBets: open,
    risk: { maxOpenPerLeague: 3 },
  });
  assert.equal(g.allowed, false);
  assert.equal(g.openInLeague, 3);
});

test("reduces stake when league exposure is near cap", () => {
  const g = evaluatePortfolioRisk({
    bankroll: 1000,
    desiredStakePct: 0.015,
    league: "Serie A",
    kickoff: "2026-12-20T19:00:00Z",
    openBets: [
      { id: "a", matchId: "1", league: "Serie A", stake: 25, status: "open" },
    ],
    risk: { maxLeagueExposurePct: 0.03, correlationDecay: 1 },
  });
  assert.equal(g.allowed, true);
  // 30€ cap - 25€ open = 5€ room → 0.5%
  assert.ok(g.adjustedStakePct <= 0.005 + 1e-9);
});

test("applies correlation decay with open cluster", () => {
  const g = evaluatePortfolioRisk({
    bankroll: 1000,
    desiredStakePct: 0.01,
    league: "Ligue 1",
    kickoff: "2026-12-20T20:00:00Z",
    openBets: [
      {
        id: "x",
        matchId: "m",
        league: "Ligue 1",
        stake: 5,
        kickoff: "2026-12-20T20:30:00Z",
        status: "open",
      },
    ],
    risk: { ...DEFAULT_PORTFOLIO_RISK, maxLeagueExposurePct: 0.1, correlationDecay: 0.7 },
  });
  assert.equal(g.allowed, true);
  assert.ok(Math.abs(g.adjustedStakePct - 0.007) < 1e-9);
});
