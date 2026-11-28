import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { selectOverviewSpotlight } from "./overview-spotlight.ts";
import type { MatchView } from "./football.ts";
import type { MatchAgentReport } from "./agent-engine.ts";
import type { SupervisorResult } from "./supervisor.ts";

describe("selectOverviewSpotlight", () => {
  it("returns null when no candidates exist", () => {
    const res = selectOverviewSpotlight({
      topLive: [],
      actionableVerdicts: [],
      consensus75: [],
      topPreMultiMarket: [],
    });
    assert.equal(res, null);
  });

  it("prioritizes actionable +EV verdict when present and builds slipCandidate", () => {
    const match = {
      id: "m10",
      leagueId: "eng.1",
      league: "Premier League",
      kickoff: "2026-11-28T17:30:00Z",
      home: "Arsenal",
      away: "Chelsea",
    } as MatchView;
    const report = {
      matchId: "m10",
      match: "Arsenal vs Chelsea",
      league: "Premier League",
      kickoff: "2026-11-28T17:30:00Z",
      reliabilityScore: 84,
      recommendation: {
        action: "apostar",
        headline: "Arsenal (1) com +EV 7.4%",
        reasons: ["Força ofensiva casa superior ao preço de mercado."],
        targetOutcome: "1",
        targetPick: "1 · Arsenal",
        targetSelection: "Arsenal",
        targetOdds: 1.95,
        modelProbability: 0.55,
        expectedValue: 0.0725,
      },
      agentConsensus: {
        summary: "Maioria converge em Arsenal",
      },
    } as unknown as MatchAgentReport;
    const supervisor = { decision: "apostar" } as unknown as SupervisorResult;

    const res = selectOverviewSpotlight({
      topLive: [],
      actionableVerdicts: [{ report, supervisor, match }],
      consensus75: [],
      topPreMultiMarket: [],
    });
    assert.ok(res);
    assert.equal(res.kind, "verdict");
    assert.equal(res.odds, 1.95);
    assert.ok(res.slipCandidate && res.slipCandidate.id === "m10:1");
  });
});
