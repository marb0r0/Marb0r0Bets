import assert from "node:assert/strict";
import test from "node:test";
import { councilLearn, councilOpinions, councilValues, learnCouncil, MEASURE_COUNT, newCouncil, publishCouncil, sportExperts, type CouncilRow } from "./conselho-modalidades.ts";
import { learnChances, logit, newTennis, publishTennis, TENNIS_EXPERTS, tennisLearn, tennisValues, tennisView, type ChanceRow } from "./conselho-tenis.ts";
import { groupOfLeague, leaguesOnDay, SPORT_LEAGUES, seasonOf, sportLeague } from "./ligas-modalidades.ts";
import { flattenFights, loadMultiSportEventsForDateStr, type RawEvent } from "./multi-sport.ts";

const DAY = 86_400_000;
const base = { home: 110, away: 105, mean: 220, edge: 3, sd: { margem: 13, total: 18 }, elo: { k: 10, home: 65 } };
/** Números repetíveis, sem depender do acaso. */
function noise(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const bell = (next: () => number) => { let sum = 0; for (let i = 0; i < 12; i++) sum += next(); return sum - 6; };

test("um especialista com razão entra em uso e um que só dá palpites fica calado", () => {
  const at = sportExperts("basketball").findIndex((e) => e.id === "vespera"), next = noise(7);
  const make = (effect: number): CouncilRow[] => Array.from({ length: 3000 }, () => { const x = Array.from({ length: MEASURE_COUNT }, () => bell(next)); return { x, m: effect * x[at] + 12 * bell(next), t: 18 * bell(next) }; });
  const good = learnCouncil(make(3), "basketball").conselho, bad = learnCouncil(make(0), "basketball").conselho;
  assert.equal(good.margem.ativo, true);
  assert.ok(Math.abs(good.margem.pesos[at] - 3) < 1);
  assert.equal(bad.margem.ativo, false);
  const x = new Array<number>(MEASURE_COUNT).fill(0); x[at] = 1;
  const said = councilOpinions(good, "basketball", x).find((o) => o.id === "vespera")!;
  assert.equal(said.nome, "Segunda noite seguida");
  assert.ok(said.pontos > 2);
  assert.deepEqual(councilOpinions(bad, "basketball", x).filter((o) => o.tipo === "margem"), []);
});

test("quem jogou na véspera pesa contra a própria equipa e o futuro nunca entra nas contas", () => {
  const state = newCouncil(), index = (id: string) => sportExperts("hockey").findIndex((e) => e.id === id);
  councilLearn(state, { league: "nhl", at: 10 * DAY, home: "Boston Bruins", away: "New Jersey Devils", hs: 4, as: 1 }, base);
  const game = { league: "nhl", at: 11 * DAY, home: "Boston Bruins", away: "Utah Mammoth" }, copy = JSON.stringify(state);
  const values = councilValues(state, game, base);
  assert.equal(JSON.stringify(state), copy);
  assert.equal(values.length, MEASURE_COUNT);
  assert.equal(values[index("vespera")], -1);
  assert.ok(values.every(Number.isFinite));
  const quiet = learnCouncil([], "hockey").conselho;
  assert.equal(publishCouncil("hockey", quiet, state, base, 0).estado, undefined);
});

test("no ténis a correção só vale com prova e com os dois jogadores conhecidos", () => {
  const next = noise(11), at = TENNIS_EXPERTS.findIndex((e) => e.id === "paragem"), rows: ChanceRow[] = Array.from({ length: 6000 }, () => {
    const x = TENNIS_EXPERTS.map(() => bell(next)), z = bell(next); return { x, base: z, y: next() < 1 / (1 + Math.exp(-(z + 0.4 * x[at]))) ? 1 : 0 };
  });
  const { conselho } = learnChances(rows, TENNIS_EXPERTS.length);
  assert.ok(conselho.ativo && Math.abs(conselho.pesos[at] - 0.4) < 0.12);
  const state = newTennis();
  for (let i = 0; i < 20; i++) tennisLearn(state, { at: i * DAY, home: "Nuno Borges", away: "Jaime Faria", tournament: "Estoril Open", won: i % 3 > 0, sets: [2, 1] }, 0.6);
  const data = publishTennis(conselho, state, 0), match = { at: 90 * DAY, home: "Nuno Borges", away: "Jaime Faria", tournament: "Estoril Open" };
  assert.equal(tennisValues(state, match, 0.6, true).length, TENNIS_EXPERTS.length);
  const view = tennisView(data, match, 0.6, true)!;
  assert.ok(Math.abs(logit(view.p) - logit(0.6) - view.opinioes.reduce((s, o) => s + o.empurra, 0)) < 1e-9);
  assert.equal(tennisView(data, { ...match, away: "Desconhecido" }, 0.6, true), null);
  assert.equal(tennisView(publishTennis({ ...conselho, ativo: false }, state, 0), match, 0.6, true), null);
});

test("cada prova só se pede na sua época e as do râguebi partilham as equipas", () => {
  assert.equal(new Set(SPORT_LEAGUES.map((l) => l.slug)).size, SPORT_LEAGUES.length);
  const day = (d: string) => new Set(leaguesOnDay(d).map((l) => l.slug));
  assert.ok(day("2026-12-26").has("270559") && !day("2026-12-26").has("mlb") && !day("2026-07-10").has("270559") && day("2026-07-10").has("mlb"));
  assert.ok(day("2026-12-29").has("atp") && !day("2026-12-10").has("atp"));
  assert.deepEqual([groupOfLeague("270559"), groupOfLeague("271937"), groupOfLeague("euroleague")], ["rugbi-clubes", "rugbi-clubes", "euroleague"]);
  assert.equal(seasonOf(sportLeague("270559")!, Date.parse("2026-11-01"), "2026"), "2027");
  assert.equal(seasonOf(sportLeague("180659")!, Date.parse("2027-02-01"), "x"), "2027");
  assert.equal(seasonOf(sportLeague("nba")!, 0, "2027"), "2027");
});

test("uma gala de MMA mostra todos os combates e quem venceu", () => {
  const fighter = (displayName: string, winner?: boolean) => ({ athlete: { displayName }, ...(winner === undefined ? {} : { winner }) });
  const fight = (id: string, state: string, a: object, b: object) => ({ id, date: "2026-12-20T03:00Z", status: { type: { state } }, competitors: [a, b] });
  const events = flattenFights([{ id: "9", name: "UFC 330", competitions: [fight("1", "post", fighter("A", true), fighter("B", false)), fight("2", "pre", fighter("C"), fighter("D")), fight("3", "pre", fighter("E"), fighter("TBD"))] }] as unknown as RawEvent[]);
  assert.deepEqual(events.map((e) => [e.id, e.tournament, e.competitions![0].competitors!.map((c) => c.score)]), [["2", "UFC 330", [undefined, undefined]], ["1", "UFC 330", ["1", "0"]]]);
});

test("no râguebi a série de resultados e as partes a zero não passam por registo nem por parciais", async () => {
  const original = globalThis.fetch, side = (homeAway: string, displayName: string) => ({ homeAway, score: "0", team: { displayName }, linescores: [{ displayValue: "0" }, { displayValue: "0" }], records: [{ name: "overall", type: "total", summary: "LWLWL" }] });
  globalThis.fetch = (async (input: RequestInfo | URL) => Response.json({ events: String(input).includes("270557") ? [{ id: "1", date: "2026-12-26T15:00Z", status: { type: { state: "pre" } }, competitions: [{ competitors: [side("home", "Dragons"), side("away", "Cardiff Blues")] }] }] : [] })) as typeof fetch;
  try {
    const [game] = await loadMultiSportEventsForDateStr("2026-12-26", true, new Set(["United Rugby Championship"]));
    assert.deepEqual([game.sport, game.home, game.homeRecord, game.linescores], ["rugby", "Dragons", null, null]);
  } finally { globalThis.fetch = original; }
});
