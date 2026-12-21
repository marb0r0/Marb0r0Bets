import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateParlaySlip, formatSlipAuditText } from "./parlay-engine.ts";
import type { MatchView } from "./football.ts";
import type { SlipPick } from "../types.ts";

function fakeMatch(overrides: Partial<MatchView> & { id: string }): MatchView {
  return {
    leagueId: "por.1",
    league: "Primeira Liga",
    kickoff: "2026-11-28T19:00:00Z",
    phase: "pre",
    detail: "",
    home: "Benfica",
    away: "Braga",
    homeScore: null,
    awayScore: null,
    homeXg: 1.9,
    awayXg: 0.9,
    modelRaw: { home: 0.64, draw: 0.22, away: 0.14 },
    modelSource: "historical-strength",
    historicalMatches: 80,
    odds: { home: 1.72, draw: 3.7, away: 4.9 },
    book: "ESPN",
    consensus: null,
    markets: [],
    ...overrides,
  } as unknown as MatchView;
}

describe("evaluateParlaySlip", () => {
  it("computes single-leg probability, EV and conservative ¼-Kelly euro stake", () => {
    const m = fakeMatch({ id: "m1" });
    const picks: SlipPick[] = [
      {
        id: "m1:1",
        matchId: "m1",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "1 · Benfica",
        selection: "Benfica",
        odds: 1.72,
        probability: 0.64,
      },
    ];
    const blocked = evaluateParlaySlip(picks, [m], { bankroll: 1000, dailyRemaining: 120, modelEdgeValidated: false });
    assert.equal(blocked.suggestedEuro, 0);
    const res = evaluateParlaySlip(picks, [m], { bankroll: 1000, dailyRemaining: 120, modelEdgeValidated: true });
    assert.equal(res.allProbabilitiesKnown, true);
    assert.equal(res.kellyModeLabel, "¼-Kelly");
    assert.ok(res.parlayEv !== null && res.parlayEv > 0.09);
    assert.ok(res.suggestedEuro > 0 && res.suggestedEuro <= 120);
    assert.equal(res.warnings.length, 0);
  });

  it("applies correlation shrinkage & flags same-match and same-league dependencies", () => {
    const m1 = fakeMatch({ id: "m1", league: "Primeira Liga" });
    const m2 = fakeMatch({
      id: "m2",
      home: "Porto",
      away: "Vitória",
      league: "Primeira Liga",
      modelRaw: { home: 0.68, draw: 0.2, away: 0.12 },
      odds: { home: 1.62, draw: 3.9, away: 5.2 },
    });
    const picks: SlipPick[] = [
      {
        id: "m1:1",
        matchId: "m1",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "1 · Benfica",
        selection: "Benfica",
        odds: 1.72,
      },
      {
        id: "m2:1",
        matchId: "m2",
        match: "Porto vs Vitória",
        league: "Primeira Liga",
        market: "1 · Porto",
        selection: "Porto",
        odds: 1.62,
      },
    ];

    const res = evaluateParlaySlip(picks, [m1, m2], { bankroll: 1000 });
    assert.equal(res.kellyModeLabel, "⅛-Kelly (Múltipla)");
    assert.ok(res.correlationScale < 1);
    assert.ok(res.warnings.some((w) => w.type === "same-league"));
    assert.ok(res.adjustedJointProb !== null && res.rawJointProb !== null);
    assert.ok(res.adjustedJointProb! < res.rawJointProb!);
    const audit = formatSlipAuditText(res, 15);
    assert.match(audit, /Odd combinada:/);
    assert.match(audit, /Prob\. conjunta:/);
  });

  it("handles picks without resolved probability cleanly without fabricating odds", () => {
    const picks: SlipPick[] = [
      {
        id: "unknown:1",
        matchId: "unknown",
        match: "Team A vs Team B",
        league: "NBA",
        market: "Moneyline",
        selection: "Team A",
        odds: 1.95,
      },
    ];
    const res = evaluateParlaySlip(picks, [], { bankroll: 500 });
    assert.equal(res.allProbabilitiesKnown, false);
    assert.equal(res.adjustedJointProb, null);
    assert.equal(res.parlayEv, null);
    assert.equal(res.suggestedEuro, 0);
  });

  it("resolves multi-market selections (1X, Over 1,5) from MatchView.markets without requiring explicit probability", () => {
    const m = fakeMatch({
      id: "m-multi",
      consensus: {
        home: 0.64,
        draw: 0.22,
        away: 0.14,
        fairMarket: { home: 0.6, draw: 0.23, away: 0.17 },
        overround: 1.04,
        modelWeight: 0.45,
        marketAgreement: 0.9,
        topOutcome: "1",
        topSelection: "Benfica",
        topProbability: 0.64,
        sameFavorite: true,
        highConfluence: true,
      },
      markets: [
        { name: "1X", probability: 0.86, group: "Dupla hipótese" },
        { name: "Over 1,5", probability: 0.82, group: "Total de golos" },
      ],
    });

    const picks: SlipPick[] = [
      {
        id: "m-multi:1X",
        matchId: "m-multi",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "1X · Benfica ou Empate",
        selection: "Benfica ou Empate",
        odds: 1.25,
      },
      {
        id: "m-multi:o15",
        matchId: "m-multi",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "Over 1,5",
        selection: "Mais de 1,5 golos",
        odds: 1.32,
      },
    ];

    const res = evaluateParlaySlip(picks, [m], { bankroll: 1000 });
    assert.equal(res.allProbabilitiesKnown, true);
    assert.equal(res.legs[0].probability, 0.86);
    assert.ok(res.legs[0].fairOdds !== null && Math.abs(res.legs[0].fairOdds - 1 / 0.83) < 0.05);
    assert.equal(res.legs[1].probability, 0.82);
    assert.ok(res.parlayEv !== null);
  });

  it("strips trailing (ESPN) metadata when matching MatchView.markets", () => {
    const m = fakeMatch({
      id: "m-espn",
      markets: [{ name: "Over 2,5", probability: 0.68, group: "Total de golos" }],
    });
    const picks: SlipPick[] = [
      {
        id: "m-espn:o25",
        matchId: "m-espn",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "Over 2,5 (ESPN)",
        selection: "Mais de 2,5 golos",
        odds: 1.85,
      },
    ];
    const res = evaluateParlaySlip(picks, [m], { bankroll: 1000 });
    assert.equal(res.allProbabilitiesKnown, true);
    assert.equal(res.legs[0].probability, 0.68);
  });

  it("blocks mutually exclusive same-match combinations (1 + 2) with zero joint probability", () => {
    const m = fakeMatch({ id: "m-mutex", homeXg: 1.6, awayXg: 1.2 });
    const picks: SlipPick[] = [
      {
        id: "m-mutex:1",
        matchId: "m-mutex",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "1 · Benfica",
        selection: "Benfica",
        odds: 1.85,
      },
      {
        id: "m-mutex:2",
        matchId: "m-mutex",
        match: "Benfica vs Braga",
        league: "Primeira Liga",
        market: "2 · Braga",
        selection: "Braga",
        odds: 4.2,
      },
    ];
    const res = evaluateParlaySlip(picks, [m], { bankroll: 1000 });
    assert.equal(res.adjustedJointProb, 0);
    assert.equal(res.fairParlayOdds, null);
    assert.equal(res.parlayEv, -1);
    assert.equal(res.suggestedEuro, 0);
    assert.ok(res.warnings.some((w) => w.label.includes("exclusiva")));
  });
});

