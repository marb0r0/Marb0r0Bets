import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { learnWorld } from "../scripts/pontos-modalidades.ts";
import { readSportRows } from "../scripts/recolher-modalidades.ts";
import { resetLiveForTests, type SourceMatch } from "./ao-vivo.ts";
import { readWorldGame, worldDay, worldForm, worldLeague } from "./basquete-mundo.ts";
import { leagueForm } from "./handlers/modalidades.ts";

const row = (extra: Partial<SourceMatch> = {}): SourceMatch => ({
  home: "Lisboa e Benfica", away: "CD Povoa", home_slug: "lisboa-e-benfica", away_slug: "cd-povoa", home_score: "89", away_score: "71", status: "finished", status_text: "Finished",
  time: "2026-12-19T15:00:00+00:00", competition: "Liga Portuguesa de Basquetebol", competition_slug: "liga-portuguesa-de-basquetebol", country_slug: "portugal", ...extra,
});
beforeEach(() => resetLiveForTests());

test("reconhece os campeonatos seguidos e deixa de fora femininos, jovens e segundas divisões", () => {
  assert.equal(worldLeague(row())?.name, "Liga Betclic Masculina");
  assert.equal(worldLeague(row({ competition_slug: "x", competition: "Betclic Elite", country_slug: "france" }))?.id, "franca-elite");
  assert.equal(worldLeague(row({ competition_slug: "x", competition: "Pro A Women", country_slug: "france" })), null);
  assert.equal(worldLeague(row({ competition_slug: "nba", competition: "National Basketball Association" })), null);
});

test("lê o resultado, o período e os jogos sem resultado", () => {
  const read = (extra: Partial<SourceMatch>) => { const g = readWorldGame(row(extra))!; return [g.fase, g.detalhe, g.pontos]; };
  assert.deepEqual([readWorldGame(row())!.casa, ...read({})], ["Benfica", "post", "FT", [89, 71]]);
  assert.deepEqual(read({ status: "live", status_text: "3rd quarter", home_score: "48", away_score: "44" }), ["in", "Q3", [48, 44]]);
  assert.deepEqual(read({ status: "live", status_text: "Halftime" }), ["in", "Halftime", [89, 71]]);
  assert.deepEqual(read({ home_score: "0", away_score: "0" }), ["post", "Sem resultado", null]);
  assert.deepEqual(read({ status: "upcoming", status_text: "Postponed", home_score: null, away_score: null }), ["post", "Adiado", null]);
  assert.deepEqual(read({ status: "upcoming", status_text: "Not started", home_score: null, away_score: null }), ["pre", "", null]);
});

test("num dia cheio pergunta campeonato a campeonato e não repete jogos", async () => {
  const seen: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); seen.push(url);
    if (url.includes("competition=liga-portuguesa")) return Response.json({ matches: [row(), row()] });
    return Response.json({ matches: url.includes("competition=") ? [] : Array.from({ length: 200 }, (_, i) => row({ competition_slug: "outra", competition: `Liga ${i}` })) });
  }) as typeof fetch;
  assert.deepEqual((await worldDay("2026-12-19", fetcher))!.map((g) => g.casa), ["Benfica"]);
  assert.ok(seen.length > 10 && seen.every((u) => u.includes("sport=basketball")));
});

test("durante o dia só pergunta pelos jogos a decorrer e pelo campeonato dos que acabaram", async () => {
  const seen: string[] = [], at = Date.parse("2026-12-19T17:10:00Z");
  const waiting = row({ status: "upcoming", status_text: "Not started", home_score: null, away_score: null });
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input); seen.push(url);
    return Response.json({ matches: url.includes("status=live") ? [] : url.includes("competition=") ? [row()] : [waiting] });
  }) as typeof fetch;
  assert.deepEqual((await worldDay("2026-12-19", fetcher, at))!.map((g) => [g.fase, g.pontos]), [["post", [89, 71]]]);
  assert.equal(seen.length, 3);
  await worldDay("2026-12-19", fetcher, at);
  assert.equal(seen.length, 3, "tudo em cópia");
});

test("últimos jogos e confrontos, só com o que aconteceu antes", async () => {
  const fetcher = (async (input: RequestInfo | URL) => Response.json({ matches: String(input).includes("slug=lisboa") ? [row(), row({ time: "2027-01-05T15:00:00Z" })] : [row()] })) as typeof fetch;
  const form = await worldForm("lisboa-e-benfica", "cd-povoa", Date.parse("2026-12-26"), fetcher);
  assert.deepEqual([form.casa.length, form.casa[0].contra, form.fora[0].marcou, form.confrontos.length], [1, "Póvoa", 71, 1]);
  const rows = [["1", 1, "Knicks", "Celtics", 100, 90], ["2", 2, "Celtics", "Heat", 80, 99], ["3", 9, "Knicks", "Celtics", 1, 2]] as const;
  const league = leagueForm(rows, "Knicks", "Celtics", 5);
  assert.deepEqual([league.casa.map((g) => g.marcou), league.fora.map((g) => [g.marcou, g.sofreu]), league.confrontos.length], [[100], [[80, 99], [90, 100]], 1]);
});

test("a recolha aprende dia a dia, para quando a fonte falha e nunca guarda os jogos", async () => {
  const files: Record<string, unknown> = {}, asked: string[] = [];
  let broken = false;
  const fetcher = (async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return broken ? new Response("", { status: 502 }) : Response.json({ jogos: [readWorldGame(row())] });
  }) as typeof fetch;
  const tools = { read: <T,>(name: string, fallback: T) => (files[name] as T) ?? fallback, write: (name: string, value: unknown) => { files[name] = value; }, log: () => undefined, fetcher, now: new Date("2026-12-25T10:00:00Z") };
  const state = await learnWorld(tools);
  assert.equal(asked.length, 12);
  assert.equal(state.modelos[0].jogos, 12);
  assert.ok(!JSON.stringify(files).includes("2026-12-19T15:00"));
  broken = true;
  const stopped = await learnWorld(tools);
  assert.deepEqual([asked.length, stopped.dia], [13, state.dia]);
});

test("no ténis guarda os sets, menos quando há desistência", () => {
  const match = (id: string, name: string, h: boolean[], a: boolean[]) => ({ id, date: "2026-11-02T10:00Z", status: { type: { completed: true, name } }, competitors: [
    { homeAway: "home", winner: true, athlete: { displayName: "Sinner" }, linescores: h.map((winner) => ({ winner })) }, { homeAway: "away", winner: false, athlete: { displayName: "Alcaraz" }, linescores: a.map((winner) => ({ winner })) }] });
  const rows = readSportRows("atp", { events: [{ name: "Paris", groupings: [{ grouping: { slug: "mens-singles" }, competitions: [match("1", "STATUS_FINAL", [true, false, true], [false, true, false]), match("2", "STATUS_RETIRED", [true], [false])] }] }] });
  assert.deepEqual(rows.map((r) => r[8]), [[2, 1], undefined]);
});
