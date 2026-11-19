import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_TIPSTER_RULES,
  evaluateCandidateRules,
  isPaused,
  loadDiscipline,
  registerActionableTip,
  registerTipResult,
  saveDiscipline,
  defaultDiscipline,
  applyTipsterRulesToCandidates,
  type CandidateLike,
} from "./tipster-rules.ts";

function mem(initial: Record<string, string> = {}) {
  const store = { ...initial };
  return {
    getItem: (k: string) => (k in store ? store[k] : null),
    setItem: (k: string, v: string) => {
      store[k] = v;
    },
  };
}

const baseCandidate = (over: Partial<CandidateLike> = {}): CandidateLike => ({
  matchId: "m1",
  league: "Liga Teste",
  market: "1",
  odds: 1.85,
  kickoff: new Date(Date.now() + 6 * 3600_000).toISOString(),
  grade: "A",
  edge: 0.08,
  expectedValue: 0.06,
  probability: 0.62,
  consensusPct: 0.75,
  historicalMatches: 30,
  recommendedStakePct: 0.012,
  ...over,
});

test("loadDiscipline recovers from corrupt storage", () => {
  const s = mem({ "marb0ro-bets:tipster-discipline:v1": "broken" });
  const d = loadDiscipline(s);
  assert.equal(d.consecutiveLosses, 0);
  assert.equal(d.pausedUntil, null);
});

test("registerActionableTip increments daily counter", () => {
  const s = mem();
  registerActionableTip(s);
  registerActionableTip(s);
  const d = loadDiscipline(s);
  const day = Object.keys(d.dailyTips)[0];
  assert.ok(day);
  assert.equal(d.dailyTips[day], 2);
});

test("registerTipResult pauses after losing streak", () => {
  const s = mem();
  const cfg = { ...DEFAULT_TIPSTER_RULES, losingStreakPause: 3, pauseHours: 24 };
  registerTipResult(s, false, cfg);
  registerTipResult(s, false, cfg);
  const mid = loadDiscipline(s);
  assert.equal(isPaused(mid), false);
  registerTipResult(s, false, cfg);
  const end = loadDiscipline(s);
  assert.equal(isPaused(end), true);
  assert.ok(end.pauseReason);
});

test("registerTipResult win clears streak and pause", () => {
  const s = mem();
  saveDiscipline(s, {
    ...defaultDiscipline(),
    consecutiveLosses: 4,
    pausedUntil: new Date(Date.now() + 3600_000).toISOString(),
    pauseReason: "test",
  });
  const next = registerTipResult(s, true);
  assert.equal(next.consecutiveLosses, 0);
  assert.equal(next.pausedUntil, null);
});

test("evaluateCandidateRules rejects paused state", () => {
  const discipline = {
    ...defaultDiscipline(),
    pausedUntil: new Date(Date.now() + 3600_000).toISOString(),
    pauseReason: "teste pausa",
  };
  const d = evaluateCandidateRules(baseCandidate(), {
    discipline,
    selectedLeaguesToday: [],
  });
  assert.equal(d.accept, false);
  assert.ok(d.checklist.some((c) => c.id === "pause" && !c.ok));
});

test("evaluateCandidateRules rejects odds outside sweet spot with reduced stake if only caution", () => {
  // odds outside sweet → still may accept with stake factor, but odds check fails
  const d = evaluateCandidateRules(baseCandidate({ odds: 3.5 }), {
    discipline: defaultDiscipline(),
    selectedLeaguesToday: [],
  });
  // Accept is still true unless hard rejects; stake factor reduced
  assert.ok(d.stakeFactor < 1);
  assert.ok(d.cautions.some((c) => /sweet/i.test(c) || /Odd/i.test(c)));
});

test("evaluateCandidateRules rejects kickoff too soon", () => {
  const d = evaluateCandidateRules(
    baseCandidate({ kickoff: new Date(Date.now() + 30 * 60_000).toISOString() }),
    { discipline: defaultDiscipline(), selectedLeaguesToday: [] }
  );
  assert.equal(d.accept, false);
});

test("evaluateCandidateRules rejects banned league ROI", () => {
  const d = evaluateCandidateRules(baseCandidate(), {
    discipline: defaultDiscipline(),
    selectedLeaguesToday: [],
    leagueRoi: { roi: -0.12, sample: 40 },
  });
  assert.equal(d.accept, false);
});

test("onlyAPlus mode rejects grade A", () => {
  const d = evaluateCandidateRules(baseCandidate({ grade: "A" }), {
    discipline: defaultDiscipline(),
    selectedLeaguesToday: [],
    onlyAPlus: true,
  });
  assert.equal(d.accept, false);
});

test("applyTipsterRulesToCandidates filters and adjusts stakes", () => {
  const list = applyTipsterRulesToCandidates(
    [
      baseCandidate({ matchId: "ok", grade: "A+", odds: 1.8 }),
      baseCandidate({
        matchId: "soon",
        kickoff: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    ],
    { discipline: defaultDiscipline() }
  );
  assert.ok(list.every((c) => c.ruleDecision.accept));
  assert.ok(list.some((c) => c.matchId === "ok"));
  assert.ok(!list.some((c) => c.matchId === "soon"));
});

test("daily tip limit blocks further A tips", () => {
  const day = new Date();
  const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  const discipline = {
    ...defaultDiscipline(),
    dailyTips: { [key]: DEFAULT_TIPSTER_RULES.maxActionableTipsPerDay },
  };
  const d = evaluateCandidateRules(baseCandidate({ grade: "A" }), {
    discipline,
    selectedLeaguesToday: [],
  });
  assert.equal(d.accept, false);
});
