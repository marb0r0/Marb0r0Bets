import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildOpenLeague, collectOpen, readCsv } from "../scripts/recolher-abertos.ts";
import { EMBLEMAS } from "../src/lib/emblemas-lista.ts";
import { crestPath } from "../src/lib/emblemas.ts";
import { boardFromEvents, COMPETITIONS, type Board } from "../src/lib/football.ts";
import { OPEN_COMPETITIONS, type OpenFile, type OpenGame } from "../src/lib/open-leagues.ts";
import { unpackHistory } from "../src/lib/espn-month.ts";
import { lastGamesFromHistory } from "../src/lib/open-form.ts";
import { addCrests, addOpenGames, openEvent } from "./open-games.ts";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const RESULTS = "gw,date,time,home,away,ft_home,ft_away,home_shots,away_shots,home_target,away_target,home_corners,away_corners,goal_minutes\r\n1,2026-12-14,19:00,Tondela,Leixoes,2,1,,,,,,,\"12,45,90\"\r\n1,2026-12-20,19:00,Leixoes,Vizela,0,0,9,8,3,2,4,5,\r\n";
const FIXTURES = "gw,date,time,home,away\n2,2026-12-23,19:00,Tondela,Vizela\n2,2026-12-23,00:30,Leixoes,Chaves\n2,2027-03-01,19:00,Vizela,Tondela\n2,mau,19:00,A,B\n";
const ODDS_FIXTURES = "gw,date,time,home,away,match_id\n2,2026-12-23,19:00,Tondela,Vizela,x1\n2,2026-12-23,00:30,Leixoes,Chaves,x2\n";
const ODDS = "match_id,event_id,bookmaker,home,draw,away\nx1,e,A,1.9,3.4,4\nx1,e,B,2,3.5,3.9\nx1,e,C,1.95,3.3,4.1\nx2,e,A,2,3,4\n";
const tables = () => ({ results: readCsv(RESULTS), fixtures: readCsv(FIXTURES), oddsFixtures: readCsv(ODDS_FIXTURES), odds: readCsv(ODDS) });

test("lê jogos, forma e a odd mediana de pelo menos três casas", () => {
  const { games, history } = buildOpenLeague("por.2", tables(), NOW);
  assert.equal(history.length, 2);
  const next = games.find((g) => g.casa === "Tondela" && g.fora === "Vizela")!;
  assert.equal(next.inicio, "2026-12-23T18:00:00.000Z", "a fonte escreve em UTC+1");
  assert.deepEqual([next.odds, next.casas, next.formaCasa, next.formaFora], [[1.95, 3.4, 4], 3, "W", "D"]);
  const night = games.find((g) => g.fora === "Chaves")!;
  assert.equal(night.odds, undefined, "uma só casa não chega");
  assert.equal(night.casa, "Leixões");
  assert.equal(games.length, 3, "fora da janela ou com data ilegível não entra");
});

test("junta-se ao dia certo em Portugal e nunca esconde uma falha da ESPN", () => {
  const { games } = buildOpenLeague("por.2", tables(), NOW);
  const board = (feedStatus: Board["feedStatus"]) => ({ matches: [], feedStatus, failedLeagues: [], generatedAt: "", source: "", fromCache: false }) as Board;
  const night = addOpenGames(board("empty"), games, "20261222", NOW);
  assert.deepEqual(night.matches.map((m) => [m.league, m.home, m.phase]), [["Liga Portugal 2", "Leixões", "pre"]]);
  const day = addOpenGames(board("empty"), games, "20261223", NOW);
  assert.equal(day.feedStatus, "available");
  assert.ok(Math.abs((day.matches[0].odds?.home ?? 0) - 1.95) < 0.02);
  const later = addOpenGames(board("empty"), games, "20261223", NOW + 2 * 86_400_000).matches[0];
  assert.deepEqual([later.phase, later.homeScore, later.detail], ["post", null, "Resultado por publicar"]);
  const past = addOpenGames(board("available"), games, "20261220", NOW).matches[0];
  assert.deepEqual([past.phase, past.homeScore, past.awayScore], ["post", 0, 0]);
  assert.equal(addOpenGames(board("unavailable"), games, "20261223", NOW).matches.length, 0);
});

test("a recolha só trabalha quando há novidades e uma falha mantém os jogos anteriores", async () => {
  const files: Record<string, unknown> = {};
  let requests = 0, broken = false, generated = "2026-12-22T06:00:00Z";
  const fetcher = (async (input: RequestInfo | URL) => {
    requests++;
    const url = String(input);
    if (url.endsWith("build_summary.json")) return Response.json({ season: "2627", generated_utc: generated });
    if (!url.includes("POR_2")) return new Response("", { status: 404 });
    if (broken) return new Response("", { status: 500 });
    return new Response(url.includes("odds_fixtures") ? ODDS_FIXTURES : url.includes("odds_1x2") ? ODDS : url.includes("results") ? RESULTS : FIXTURES);
  }) as typeof fetch;
  const run = () => collectOpen({ read: (k, f) => (files[k] as typeof f) ?? f, write: (k, v) => { files[k] = v; }, now: new Date(NOW), log: () => undefined, fetcher });
  await run();
  const first = files["abertos/jogos.json"] as OpenFile;
  assert.equal(first.jogos.length, 3);
  assert.ok(files["historico/por.2.json"]);
  requests = 0;
  await run();
  assert.equal(requests, 1);
  generated = "2026-12-23T06:00:00Z"; broken = true;
  await run();
  assert.equal((files["abertos/jogos.json"] as OpenFile).jogos.length, 3);
});

test("os campeonatos abertos não repetem os da ESPN", () => {
  const ids = OPEN_COMPETITIONS.map((c) => c.id), names = new Set(COMPETITIONS.map((c) => c.name));
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.filter((id) => COMPETITIONS.some((c) => c.id === id)), []);
  assert.deepEqual(OPEN_COMPETITIONS.filter((c) => names.has(c.name)), []);
});

test("os últimos jogos saem do histórico recolhido", () => {
  const rows = unpackHistory("por.2", buildOpenLeague("por.2", tables(), NOW).history);
  assert.deepEqual(lastGamesFromHistory(rows, "por.2", "Leixões", "2026-12-23T00:00:00Z").map((g) => [g.opponent, g.atHome, g.result, g.goalsFor]), [["Vizela", true, "D", 0], ["Tondela", false, "L", 1]]);
});

test("cada equipa recebe o emblema do seu país e nunca o de outro clube parecido", () => {
  assert.equal(crestPath("por.2", "Académica"), "/emblemas/por/academica.webp");
  assert.equal(crestPath("por.2", "Benfica B"), crestPath("por.1", "Benfica"));
  assert.notEqual(crestPath("esp.3a", "UD Logrones"), crestPath("esp.4b", "SD Logrones"));
  assert.notEqual(crestPath("esp.3a", "UD Ourense"), crestPath("esp.4a", "Ourense CF"));
  assert.notEqual(crestPath("cyp.1", "Omonia"), crestPath("cyp.1", "Omonia 29th May"));
  assert.equal(crestPath("por.2", "Clube Inventado"), null);
  assert.equal(crestPath("uefa.champions", "Benfica"), null);
  assert.equal(crestPath("constructor", "Benfica"), null);
});

test("todos os emblemas da lista existem e são imagens", () => {
  for (const [country, list] of Object.entries(EMBLEMAS)) for (const entry of list.split(" ")) {
    const head = readFileSync(new URL(`../public/emblemas/${country}/${entry.split("=").at(-1)}.webp`, import.meta.url)).subarray(0, 12).toString("latin1");
    assert.ok(head.startsWith("RIFF") && head.endsWith("WEBP"), `${country}/${entry}`);
  }
});

test("o emblema da ESPN fica quando existe e o número da equipa não se perde", () => {
  const game: OpenGame = { id: "om-1", liga: "por.2", inicio: "2026-12-23T18:00:00Z", casa: "Tondela", fora: "Clube Inventado", formaCasa: "", formaFora: "" };
  const { league, event } = openEvent(game, NOW);
  const board = boardFromEvents([{ league, event }], "");
  const [open] = addCrests(board).matches;
  assert.deepEqual(open.homeTeam, { id: "", logo: "/emblemas/por/tondela.webp" });
  assert.equal(open.awayTeam, null);
  const espn = { id: "9", logo: "https://a.espncdn.com/x.png" };
  const [kept] = addCrests({ ...board, matches: [{ ...board.matches[0], homeTeam: espn, awayTeam: { id: "7", logo: null }, away: "Penafiel" }] }).matches;
  assert.deepEqual([kept.homeTeam, kept.awayTeam], [espn, { id: "7", logo: "/emblemas/por/penafiel.webp" }]);
});
