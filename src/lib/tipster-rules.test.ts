import { describe, expect, it } from "vitest";
import {
  DEFAULT_TIPSTER_RULES,
  evaluateCandidateRules,
  defaultDiscipline,
  transparencyScore,
  applyTipsterRulesToCandidates,
  type DisciplineState,
} from "./tipster-rules.ts";

const baseCandidate = {
  matchId: "m1",
  league: "Liga Teste",
  market: "1" as const,
  odds: 1.85,
  kickoff: new Date(Date.now() + 5 * 3600_000).toISOString(),
  grade: "A" as const,
  edge: 0.08,
  expectedValue: 0.07,
  probability: 0.62,
  consensusPct: 0.8,
  historicalMatches: 30,
  recommendedStakePct: 0.01,
};

describe("tipster-rules", () => {
  it("accepts a clean A tip inside sweet spot",
    () => {
      const d = evaluateCandidateRules(baseCandidate, {
        discipline: defaultDiscipline(),
        selectedLeaguesToday: [],
      });
      expect(d.accept).toBe(true);
      expect(d.stakeFactor).toBe(1);
      expect(d.transparencyScore).toBeGreaterThan(50);
    });

  it("rejects when daily limit reached",
    () => {
      const discipline: DisciplineState = {
        ...defaultDiscipline(),
        dailyTips: { [new Date().toISOString().slice(0, 10)]: 3 },
      };
      const d = evaluateCandidateRules(baseCandidate, {
        discipline,
        selectedLeaguesToday: [],
      });
      expect(d.accept).toBe(false);
    });

  it("rejects banned league by ROI",
    () => {
      const d = evaluateCandidateRules(baseCandidate, {
        discipline: defaultDiscipline(),
        selectedLeaguesToday: [],
        leagueRoi: { roi: -0.12, sample: 40 },
      });
      expect(d.accept).toBe(false);
    });

  it("reduces stake for same league correlation",
    () => {
      const d = evaluateCandidateRules(baseCandidate, {
        discipline: defaultDiscipline(),
        selectedLeaguesToday: ["Liga Teste"],
      });
      expect(d.accept).toBe(true);
      expect(d.stakeFactor).toBeLessThan(1);
    });

  it("onlyAPlus filters non A+",
    () => {
      const list = applyTipsterRulesToCandidates(
        [baseCandidate, { ...baseCandidate, matchId: "m2", grade: "A+" }],
        { discipline: defaultDiscipline(), onlyAPlus: true }
      );
      expect(list.every((x) => x.grade === "A+")).toBe(true);
    });

  it("transparencyScore increases with history and consensus",
    () => {
      const low = transparencyScore({ ...baseCandidate, historicalMatches: 2, consensusPct: 0.4 }, 0.4);
      const high = transparencyScore(baseCandidate, 0.85);
      expect(high).toBeGreaterThan(low);
    });

  it("default config has sensible limits",
    () => {
      expect(DEFAULT_TIPSTER_RULES.maxActionableTipsPerDay).toBe(3);
      expect(DEFAULT_TIPSTER_RULES.minHoursToKickoff).toBe(3);
    });
});
