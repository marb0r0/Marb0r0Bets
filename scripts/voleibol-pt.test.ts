import assert from "node:assert/strict";
import test from "node:test";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { setPoints, type PointsFile } from "../src/lib/pontos.ts";
import { leagueKeyOf, sportForecast } from "../src/lib/sport-card.ts";
import { buildVolleyPt, onlyReal, updateVolleyPt, volleyGames } from "./voleibol-pt.ts";
import type { SportRow } from "./recolher-modalidades.ts";

test("voleibol português: lê os jogos acabados da página da federação", () => {
  const list = ["1ª Jornada", "11/10/2026 - 15:00", "Pav. Eduardo Soares", "AAS Mamede", "0 - 3", "FC Porto", "BARBOSA (#1373) José", "11/10/2026 - 16:00", "15:00", "Pav. CD Laranjeiras", "Clube Kairós", "3 - 2", "SL Benfica", "03/01/2027 - 15:00", "Pav.", "SC Braga", "-", "SL Benfica"];
  const rows = volleyGames([...list, ...list], "voleibol-f");
  assert.deepEqual(rows.map(([, at, ...r]) => [new Date(at).toISOString().slice(0, 16), ...r]), [["2026-10-11T15:00", "AAS Mamede", "FC Porto", 0, 3, "2026", 0], ["2026-10-11T16:00", "Clube Kairós", "SL Benfica", 3, 2, "2026", 0]]);
});

test("voleibol português: só entra em uso depois de provado, e com os nomes da app", () => {
  // Oito equipas por ordem de força: a mais forte ganha quase sempre.
  const teams = ["A um", "B dois", "C três", "D quatro", "E cinco", "F seis", "G sete", "FC Porto"], rows: SportRow[] = [];
  let at = Date.parse("2026-10-01T15:00:00Z");
  for (let round = 0; round < 3; round++) for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (i !== j && (i + j + round) % 2) { at += 6 * 3_600_000; const home = i > j; rows.push([`r${rows.length}`, at, teams[i], teams[j], home ? 3 : Math.abs(i - j) > 3 ? 0 : 1, home ? (Math.abs(i - j) > 3 ? 0 : 1) : 3, "2026", 0]); }
  const { prova } = buildVolleyPt(rows, "voleibol-pt", { todos: { nivel: 46, dia: 0.3 } as never });
  assert.ok(prova.n > 20 && prova.certos / prova.n > 0.85 && prova.perda < 0.5, JSON.stringify(prova));
  const event = { id: "as-volleyball-1", sport: "volleyball", leagueKey: "voleibol", competition: "1ª Divisão, Portugal", home: "FC Porto", away: "A um", start: new Date(at + 86_400_000).toISOString(), phase: "pre", detail: "", homeScore: null, awayScore: null, odds: null, analysis: null, linescores: null } as unknown as MultiSportEvent;
  assert.equal(leagueKeyOf(event), "voleibol");
  const sets = { todos: { nivel: 46, dia: 0.3 } } as never, files = new Map<string, unknown>([["pontos.json", { em: "", ligas: { "mens-college-volleyball": { sets, equipas: {}, ligas: {}, desvio: {}, medido: {} } } } as unknown as PointsFile]]);
  updateVolleyPt({ read: <T,>(name: string, fallback: T) => (files.get(name) as T) ?? fallback, write: (name, value) => void files.set(name, value), log: () => undefined, events: [event] }, { voleibol: rows });
  setPoints(files.get("pontos.json") as PointsFile);
  try {
    assert.equal(leagueKeyOf(event), "voleibol-pt");
    assert.ok(sportForecast(event)!.home > 0.85, String(sportForecast(event)?.home));
  } finally { setPoints(null); }
});

test("voleibol português: o resultado repetido para telemóvel não conta como outro jogo", () => {
  const page = ["17/10/2026 - 15:00", "Pav. X", "SC Espinho", "3 - 1", "AA Espinho", "MEIRELES (#402) Luis", "BARBOSA (#1373) José", "SC Espinho", "3 - 1", "AA Espinho", "18/10/2026 - 15:00", "Pav. Y", "Sporting CP", "3 - 0", "SL Benfica", "Sporting CP", "3", "-", "0"];
  assert.deepEqual(volleyGames(page, "voleibol").map((r) => r.slice(2, 6)), [["SC Espinho", "AA Espinho", 3, 1], ["Sporting CP", "SL Benfica", 3, 0]]);
  const at = 1, row = (id: string, home: string, away: string, hs: number, as: number): SportRow => [id, at, home, away, hs, as, "2026", 0];
  assert.deepEqual(onlyReal([row("a", "A um", "B dois", 0, 3), row("b", "B dois", "A um", 0, 3), row("c", "REIS (# 12) Rui", "A um", 0, 3)]).map((r) => r[0]), ["a"]);
  // Ao limpar o ficheiro guardado, a proteção recebe os jogos verdadeiros que lá estavam.
  const seen: unknown[][] = [];
  updateVolleyPt({ read: <T,>(name: string, fallback: T) => (name === "modalidades/voleibol-pt.json" ? [row("a", "A um", "B dois", 0, 3), row("c", "REIS (# 12) Rui", "A um", 0, 3)] : fallback) as T, write: (...args) => void seen.push(args), log: () => undefined, events: [] }, {});
  assert.deepEqual(seen.map(([name, value, kept]) => [name, (value as SportRow[]).length, (kept as SportRow[]).length]), [["modalidades/voleibol-pt.json", 1, 1]]);
});
