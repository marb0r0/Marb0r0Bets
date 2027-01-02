import assert from "node:assert/strict";
import test from "node:test";
import { calledOffGames, updateSavedPicks, type SavedPick } from "./day-picks.ts";
import type { MatchView } from "./football.ts";

const NOW = Date.parse("2027-01-02T12:00:00Z");
const pick = (matchId: string, kickoff: string): SavedPick => ({ day: kickoff.slice(0, 10), tier: "normais", matchId, match: "A – B", kickoff, market: "BTTS — Sim", title: "Ambas as equipas marcam", probability: 0.5, odds: 2 });
const game = (id: string, phase: string, detail: string, score: number | null = null) => ({ id, phase, detail, homeScore: score, awayScore: score, kickoff: "2027-01-02T15:00Z" }) as MatchView;

test("a aposta de um jogo adiado sai do registo, e as outras ficam", () => {
  const saved = [pick("adiado", "2027-01-02T15:00Z"), pick("marcado", "2027-01-02T15:00Z"), pick("antigo", "2026-12-30T15:00Z"), pick("recente", "2027-01-02T09:00Z"), { ...pick("fechado", "2026-12-30T15:00Z"), won: true }];
  const day = [game("adiado", "post", "Adiado"), game("marcado", "pre", "15:00"), game("x", "post", "FT", 1), game("y", "post", "Interrompido")];
  // "recente" pode estar só à espera do resultado: não se mexe no próprio dia.
  const off = calledOffGames(day, new Set(["antigo", "recente", "fechado"]), saved, NOW);
  assert.deepEqual(off.map((m) => m.id), ["adiado", "antigo"]);
  assert.deepEqual(updateSavedPicks(saved, [], [day[1], ...off], NOW).map((p) => p.matchId), ["marcado", "recente", "fechado"]);
});
