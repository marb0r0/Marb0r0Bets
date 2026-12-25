import assert from "node:assert/strict";
import test from "node:test";
import { learnCouncil } from "../../scripts/aprender.ts";
import { applyCouncil, combine, councilFor, CouncilState, type CouncilRow, decisions, EXPERTS, fitCouncil, gameLoss, groupOf, learnGroup, opinionsOf, setCouncil } from "./conselho.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "./football.ts";
import { resolveRandom, sample } from "./conselho-teste.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

const N = EXPERTS.length;
/** Jogos em que um especialista (cantos) sabe uma parte da força que o modelo base ignora. */
const world = (games: number, hidden: number): CouncilRow[] => {
  const random = resolveRandom(7);
  return Array.from({ length: games }, (_, i) => {
    const known = (random() - 0.5) * 2, secret = (random() - 0.5) * 2, gap = known + hidden * secret, raw: Array<number | null> = EXPERTS.map(() => (random() - 0.5) * 2);
    raw[5] = secret * 4; raw[6] = null;
    return { at: i * 3_600_000, gap: known, total: 2.7, raw, h: sample((2.7 + gap) / 2, random), a: sample((2.7 - gap) / 2, random) };
  });
};

test("conselho: descobre quem sabe algo novo, dá-lhe peso e entra em uso sozinho", () => {
  const lesson = learnGroup(world(4000, 0.8));
  assert.equal(lesson.ativa, true);
  assert.ok(lesson.teste!.depois < lesson.teste!.antes && lesson.teste!.a < 0);
  const weights = lesson.especialistas.map((x) => x.peso);
  assert.equal(weights.indexOf(Math.max(...weights)), 5, "o de cantos é o mais ouvido");
  assert.equal(weights[6], 0, "quem nunca teve dados não conta");
});

test("conselho: se ninguém acrescenta nada, não entra; com poucos jogos cala-se", () => {
  assert.equal(learnGroup(world(4000, 0)).ativa, false);
  assert.deepEqual([learnGroup(world(300, 0.8)).ativa, learnGroup([]).teste], [false, null]);
});

test("conselho: corrige o modelo sem o substituir", () => {
  const settings = EXPERTS.map((_, i) => ({ a: 0, b: 1, peso: i === 0 ? 0.5 : 0 })), silent = EXPERTS.map(() => null);
  assert.deepEqual(combine(0.4, 2.6, silent, settings), [0.4, 2.6]);
  const [g] = combine(0, 2.6, [100, ...silent.slice(1)], settings);
  assert.ok(Math.abs(g - 0.6) < 1e-9, "a correção tem um teto");
  const fitted = fitCouncil(world(1500, 0.8), 100);
  assert.ok(fitted.length === N && fitted.every((x) => Math.abs(x.peso) <= 0.5 && Number.isFinite(x.a + x.b)));
  assert.ok(gameLoss(1.5, 2.7, 2, 0) < gameLoss(-1.5, 2.7, 2, 0));
});

const DAY = 86_400_000, START = Date.parse("2026-08-01T15:00:00Z");
const league = (id: string): HistoricalMatchResult[] => {
  const random = resolveRandom(3), rows: HistoricalMatchResult[] = [];
  for (let round = 0; round < 22; round++) for (let k = 0; k < 5; k++) {
    const h = (round + k) % 10, a = (round + 9 - k) % 10;
    if (h === a) continue;
    const homeGoals = sample(1.9 - h * 0.1, random), awayGoals = sample(1.7 - a * 0.1, random);
    rows.push({ leagueId: id, league: id, kickoff: new Date(START + round * 6 * DAY).toISOString(), home: `E${h}`, away: `E${a}`, homeGoals, awayGoals, homeCorners: 6, awayCorners: 4, homeShotsOnTarget: 5, awayShotsOnTarget: 3, homeTotalShots: 13, awayTotalShots: 9 } as HistoricalMatchResult);
  }
  return rows;
};

test("conselho: as notas guardadas dão as mesmas opiniões que o histórico inteiro", () => {
  const rows = league("por.1"), state = new CouncilState(), at = START + 140 * DAY;
  rows.forEach((g) => state.add(g));
  const again = CouncilState.from(JSON.parse(JSON.stringify(state.save(at)))), a = state.read("E1", "E7", at, 0.4), b = again.read("E1", "E7", at, 0.4);
  a.forEach((v, i) => assert.ok(v === null ? b[i] === null : Math.abs(v - b[i]!) < 0.02, EXPERTS[i].id));
  assert.equal(new CouncilState().read("A", "B", at, null)[5], null, "sem cantos conhecidos o especialista cala-se");
});

test("conselho: chega ao jogo e só mexe na previsão quando está em uso", () => {
  const rows = league("por.1"), now = new Date(START + 135 * DAY).toISOString();
  const { file, states } = learnCouncil({ leagues: new Map([["por.1", rows]]), open: new Set(), eloBefore: () => null, before: null, now });
  assert.ok(!file.grupos.campeonatos.ativa && states["por.1"] && file.diario.length === 3);
  assert.equal(learnCouncil({ leagues: new Map([["por.1", rows]]), open: new Set(), eloBefore: () => null, before: file, now }).file.diario.length, 3, "uma linha por dia e grupo");
  const kickoff = new Date(START + 136 * DAY).toISOString(), lesson = file.grupos.campeonatos;
  lesson.especialistas = EXPERTS.map((_, i) => ({ a: i ? 0 : 1, b: 0.5, peso: i ? 0 : 0.4 }));
  const view = (ativa: boolean) => { lesson.ativa = ativa; setCouncil(null, null); setCouncil(file, states); return councilFor("por.1", "E0", "E8", kickoff, 1)!; };
  const match = { id: "1", league: "x", leagueId: "por.1", home: "E0", away: "E8", kickoff, phase: "pre", detail: "", homeScore: null, awayScore: null, formHome: "", formAway: "", model: {}, modelRaw: {}, markets: [], homeXg: 1.4, awayXg: 1.2, odds: null, book: null, modelSource: "recent-form", historicalMatches: 0 } as unknown as MatchView;
  const base = applyHistoricalStrengthToMatch(match, rows), idle = applyHistoricalStrengthToMatch({ ...match, council: view(false) }, rows), used = applyHistoricalStrengthToMatch({ ...match, council: view(true) }, rows);
  assert.equal(base.modelSource, "historical-strength");
  assert.deepEqual([idle.homeXg, idle.awayXg], [base.homeXg, base.awayXg]);
  assert.notEqual(used.homeXg, base.homeXg);
  assert.ok(opinionsOf(view(true)).some((x) => x.id === "elo"));
  assert.equal(councilFor("por.1", "E0", "Desconhecida", kickoff, 1), null);
  assert.equal(councilFor("eng.1", "E0", "E8", kickoff, 1), null);
  const [h, a] = applyCouncil(1.5, 1.2, { grupo: "campeonatos", ativa: true, o: [], aj: [0, 0, 0, 0] });
  assert.ok(Math.abs(h - 1.5) < 1e-9 && Math.abs(a - 1.2) < 1e-9);
  setCouncil(null, null);
  setCouncil({ v: 99 } as never, {});
  assert.equal(councilFor("por.1", "E0", "E8", kickoff, 1), null, "versão desconhecida é ignorada");
});

test("conselho: guarda os dias em que entrou e saiu", () => {
  const day = (dia: string, ativa: boolean) => ({ dia, grupo: "novos" as const, ativa, ganho: 0 });
  assert.deepEqual(decisions([day("2026-12-25", false), day("2026-12-26", true), day("2026-12-27", true), day("2026-12-28", false)]).map((d) => [d.dia, d.entrou]), [["2026-12-28", false], ["2026-12-26", true]]);
  assert.deepEqual([groupOf("por.1"), groupOf("uefa.champions"), groupOf("por.2")], ["campeonatos", "tacas", "novos"]);
});
