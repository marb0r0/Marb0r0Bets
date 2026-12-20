import assert from "node:assert/strict";
import test from "node:test";
import {
  computeAutonomousStudySnapshot,
  formatAutonomousStudyReport,
  sanitizeHistoricalLedger,
} from "./autonomous-study.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import type { TelegramTrackedPick } from "../src/lib/telegram-alerts.ts";

function makeMatch(idx: number, leagueId: string, hg: number, ag: number): HistoricalMatchResult {
  const d = new Date(Date.UTC(2026, 8, 1 + Math.floor(idx / 4), 15 + (idx % 4), 0, 0));
  return {
    leagueId,
    kickoff: d.toISOString(),
    home: `TeamH${idx}`,
    away: `TeamA${idx}`,
    homeGoals: hg,
    awayGoals: ag,
  };
}

test("sanitizeHistoricalLedger deduplicates, drops invalid rows, and sorts chronologically", () => {
  const m1 = makeMatch(10, "por.1", 2, 1);
  const m2 = makeMatch(2, "por.1", 1, 1);
  const dup = { ...m1 };
  const bad = { leagueId: "por.1", kickoff: "2026-10-01T15:00:00Z", home: "A", away: "B", homeGoals: -1, awayGoals: 2 };
  const sameTeam = { leagueId: "por.1", kickoff: "2026-10-02T15:00:00Z", home: "Benfica", away: "benfica", homeGoals: 1, awayGoals: 0 };

  const out = sanitizeHistoricalLedger([m1, dup, bad, sameTeam, m2]);
  assert.equal(out.results.length, 2);
  assert.equal(out.duplicatesRemoved, 1);
  assert.equal(out.invalidDropped, 2);
  assert.ok(Date.parse(out.results[0].kickoff) < Date.parse(out.results[1].kickoff));
});

test("computeAutonomousStudySnapshot tiers leagues, computes drift, and evaluates Brier/Log-Loss on settled picks", () => {
  const rows: HistoricalMatchResult[] = [];
  // 85 matches in por.1 (Tier A)
  for (let i = 0; i < 85; i++) rows.push(makeMatch(i, "por.1", i % 3 === 0 ? 1 : 2, i % 4 === 0 ? 1 : 0));
  // 35 matches in eng.1 (Tier B)
  for (let i = 85; i < 120; i++) rows.push(makeMatch(i, "eng.1", 2, 1));
  // Recent surge in goals to trigger drift score > 0
  for (let i = 120; i < 155; i++) rows.push(makeMatch(i, "esp.1", 3, 2));

  const picks: TelegramTrackedPick[] = Array.from({ length: 6 }, (_, i) => ({
    id: `p-${i}`,
    chatId: "-1001",
    messageId: null,
    matchId: `m-${i}`,
    leagueId: "por.1",
    league: "Liga Portugal",
    home: `H${i}`,
    away: `A${i}`,
    market: "1",
    selection: `H${i}`,
    odds: 1.9,
    probability: 0.65,
    stakeUnits: 1,
    placedAt: "2026-12-20T12:00:00Z",
    placedPhase: "pre",
    placedMinute: null,
    placedScore: null,
    settledAt: "2026-12-20T15:00:00Z",
    outcome: i < 4 ? "GREEN" : "RED",
  }));

  const study = computeAutonomousStudySnapshot(rows, picks, { lastBackfillAdded: 12, lastBackfillDates: ["20261219"] });
  assert.equal(study.totalMatches, 155);
  assert.equal(study.leagueProfiles["por.1"]?.tier, "A");
  assert.equal(study.leagueProfiles["eng.1"]?.tier, "B");
  assert.equal(study.leagueProfiles["esp.1"]?.tier, "B");
  assert.equal(study.leaguesReadyCount, 3);
  assert.ok(study.driftScore > 0.3);
  assert.ok(study.rollingBrier !== null && study.rollingBrier > 0);
  assert.ok(study.rollingLogLoss !== null && study.rollingLogLoss > 0);
  assert.ok(study.dataQualityScore > 10);

  const report = formatAutonomousStudyReport(study, "https://marb0ro-bets.vercel.app");
  assert.ok(report.includes("ESTUDO AUTÓNOMO"));
  assert.ok(report.includes("155 jogos arquivados"));
  assert.ok(report.includes("por\\.1"));
});
