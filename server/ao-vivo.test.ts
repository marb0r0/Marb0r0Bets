import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { collectFinals } from "../scripts/finais.ts";
import { applyLive, keepFresher, needsLive, needsLiveCover, WAITING, type FinalsFile } from "../src/lib/ao-vivo.ts";
import { boardFromEvents, type Board } from "../src/lib/football.ts";
import type { OpenGame } from "../src/lib/open-leagues.ts";
import { findMatch, liveDetail, liveStates, nameLikeness, readDetail, readState, resetLiveForTests, type SourceMatch } from "./ao-vivo.ts";
import { addOpenGames, coverGaps, openEvent, withFinals } from "./open-games.ts";

const NOW = Date.parse("2026-12-25T17:30:00Z");
const row = (home: string, away: string, extra: Partial<SourceMatch> = {}): SourceMatch => ({
  home, away, home_score: "0", away_score: "0", status: "live", status_text: "2nd half", live_minute: "66", coverage_mlive: true,
  time: "2026-12-25T16:00:00+00:00", url: "/football/match/x-vs-y/vjxm8gheyjx9r6o/", competition_slug: "the-botola-pro", country_slug: "morocco", ...extra,
});
const game = (extra: Partial<OpenGame> = {}): OpenGame => ({ id: "ab-1", liga: "mar.1", inicio: "2026-12-25T20:00:00.000Z", casa: "Kawkab Marrakech", fora: "FUS Rabat", formaCasa: "WD", formaFora: "LW", odds: [2.1, 3, 3.6], casas: 4, golos: [2, 1.8], ...extra });
const wanted = (g: OpenGame) => ({ id: g.id, liga: g.liga, inicio: g.inicio, casa: g.casa, fora: g.fora });
const serve = (answers: Record<string, SourceMatch[]>, seen: string[] = []) => (async (input: RequestInfo | URL) => {
  const url = String(input); seen.push(url);
  const key = Object.keys(answers).find((k) => url.includes(k));
  return Response.json({ matches: key ? answers[key] : [] });
}) as typeof fetch;
beforeEach(() => resetLiveForTests());

test("reconhece a mesma equipa com nomes diferentes e não confunde escalões", () => {
  assert.equal(nameLikeness("Al Wahda", "Al-Wahda"), 1);
  assert.ok(nameLikeness("Braga", "Sporting Braga") > 0.55);
  assert.ok(nameLikeness("Buriram Utd", "Buriram United") > 0.9);
  assert.ok(nameLikeness("TNS", "The New Saints") > 0.8);
  assert.ok(nameLikeness("Dag & Red", "Dagenham Redbridge") > 0.8);
  assert.equal(nameLikeness("Benfica", "Benfica U23"), 0);
  assert.equal(nameLikeness("Benfica", "Benfica Women"), 0);
  assert.ok(nameLikeness("Oxford City", "Bath City") < 0.4);
});

test("encontra o jogo mesmo com a hora errada, mas nunca no país errado", () => {
  const rows = [row("Oman Club", "Rabat Ajax", { country_slug: "oman" }), row("KACM Marrakech", "FUS Rabat")];
  assert.equal(findMatch(wanted(game()), rows)?.home, "KACM Marrakech");
  assert.equal(findMatch(wanted(game()), [row("KACM Marrakech", "FUS Rabat", { country_slug: "algeria" })]), null);
  assert.equal(findMatch(wanted(game()), [row("KACM Marrakech", "FUS Rabat", { time: "2026-12-24T01:00:00Z" })]), null);
  // Cópias paradas em 0-0 perdem para a que é acompanhada.
  const copies = [row("Kawkab Marrakech", "FUS Rabat", { coverage_mlive: false, url: "/m/aaaaaaaaaa/" }), row("Kawkab Marrakech", "FUS Rabat", { home_score: "1" })];
  assert.equal(findMatch(wanted(game()), copies)?.home_score, "1");
});

test("reconhece as equipas que a fonte escreve de outra maneira", () => {
  const real: Array<[liga: string, pais: string, casa: string, fora: string, home: string, away: string]> = [
    ["mar.1", "morocco", "Widad Temara", "Raja Casablanca", "Wydad Temara", "Raja Club Athletic"], ["mar.1", "morocco", "Widad Temara", "IR Tanger", "Wydad Temara", "Ittihad Tanger"],
    ["mar.1", "morocco", "Union Touarga", "Renaissance Zemamra", "UTS Union Touarga Sport Rabat", "Renaissance Zmamra"], ["egy.1", "egypt", "Arab Contractors", "Abu Qir Semad", "El Mokawloon El Arab", "Abou Qir Fertilizers SC"],
    ["uae.1", "united-arab-emirates", "United FC", "Khorfakkan", "Dubai United", "Khor Fakkan SSC"], ["jor.1", "jordan", "Al Arabi Irbid", "Al Hussein", "Al-Arabi(JOR)", "Al-Hussein SC (Irbid)"],
  ];
  const at = "2026-12-30T16:00:00Z", other = row("Wydad Casablanca", "AS FAR Rabat", { country_slug: "morocco", time: "2026-12-30T18:00:00Z" });
  for (const [liga, pais, casa, fora, home, away] of real) {
    const own = { id: "x", liga, inicio: at, casa, fora };
    assert.equal(findMatch(own, [other, row(home, away, { country_slug: pais, time: at })])?.home, home, casa);
    assert.equal(findMatch(own, [other]), null, casa);
  }
});

test("lê minuto, intervalo, fim, adiamento e jogos por começar", () => {
  const read = (extra: Partial<SourceMatch>) => { const s = readState(row("A", "B", extra)); return s && [s.fase, s.detalhe, s.golos]; };
  assert.deepEqual(read({}), ["in", "66'", [0, 0]]);
  assert.deepEqual(read({ live_minute: "45+2" }), ["in", "45+2'", [0, 0]]);
  assert.deepEqual(read({ live_minute: "HT", status_text: "Half time" }), ["in", "HT", [0, 0]]);
  assert.deepEqual(read({ status: "finished", status_text: "Finished", live_minute: null, home_score: "2" }), ["post", "FT", [2, 0]]);
  assert.equal(read({ status: "finished", home_score: null }), null, "acabado sem resultado continua à procura");
  assert.deepEqual(read({ status: "upcoming", status_text: "Postponed" }), ["post", "Adiado", null]);
  assert.deepEqual(read({ status: "upcoming", status_text: "Not started", home_score: null, away_score: null }), ["pre", "", null]);
});

test("um pedido serve todos os jogos e o resultado final não volta a ser pedido", async () => {
  const seen: string[] = [], done = row("KACM Marrakech", "FUS Rabat", { status: "finished", home_score: "2", away_score: "1" });
  const fetcher = serve({ "status=live": [], "status=finished": [done] }, seen);
  const g = game({ inicio: "2026-12-25T15:00:00Z" });
  assert.deepEqual((await liveStates([wanted(g)], { now: NOW, fetcher })).get("ab-1")?.golos, [2, 1]);
  assert.equal(seen.length, 2);
  assert.deepEqual((await liveStates([wanted(g)], { now: NOW + 3_600_000, fetcher })).get("ab-1")?.golos, [2, 1]);
  assert.equal(seen.length, 2);
  assert.ok(seen.every((url) => url.startsWith("https://sportscore.com/api/v1/fixtures/")));
});

test("num dia cheio, em que a lista vem cortada, pergunta só pelo campeonato", async () => {
  const seen: string[] = [], filler = Array.from({ length: 200 }, (_, i) => row(`Equipa ${i}`, `Outra ${i}`, { country_slug: "china", status: "finished" }));
  const fetcher = serve({ "competition=the-botola-pro": [row("KACM Marrakech", "FUS Rabat", { status: "finished", home_score: "3" })], "status=finished": filler }, seen);
  const states = await liveStates([wanted(game({ inicio: "2026-12-25T15:00:00Z" }))], { now: NOW, fetcher, leagues: { "mar.1": "the-botola-pro" } });
  assert.deepEqual(states.get("ab-1")?.golos, [3, 0]);
  assert.equal(seen.length, 3);
});

test("quando a fonte trava os pedidos, espera em vez de insistir", async () => {
  let asked = 0;
  const fetcher = (async () => { asked++; return new Response("", { status: 429 }); }) as typeof fetch;
  const g = wanted(game({ inicio: "2026-12-25T15:00:00Z" }));
  assert.equal((await liveStates([g], { now: NOW, fetcher })).size, 0);
  await liveStates([g], { now: NOW, fetcher });
  assert.equal(asked, 1);
});

test("o quadro mostra o jogo ao vivo com o ponto de partida da previsão", async () => {
  const empty = { matches: [], feedStatus: "empty", failedLeagues: [], generatedAt: "", source: "", fromCache: false } as Board;
  const live = await liveStates([wanted(game())], { now: NOW, fetcher: serve({ "status=live": [row("KACM Marrakech", "FUS Rabat", { home_score: "1" })] }) });
  const [m] = addOpenGames(empty, [game()], "20261225", NOW, live).matches;
  assert.deepEqual([m.phase, m.detail, m.homeScore, m.awayScore, m.kickoff], ["in", "66'", 1, 0, "2026-12-25T16:00:00.000Z"]);
  assert.equal(m.odds, null);
  assert.ok(Math.abs((m.preMatch?.odds?.home ?? 0) - 2.1) < 0.02);
  assert.equal(m.aoVivo, "vjxm8gheyjx9r6o");
});

test("sem confirmação da fonte, um jogo começado fica à espera e nunca aparece como terminado", () => {
  const at = (minutes: number) => openEvent(game(), Date.parse("2026-12-25T20:00:00Z") + minutes * 60_000).event.status?.type;
  assert.deepEqual([at(5)?.state, at(5)?.detail], ["pre", "A começar"]);
  assert.deepEqual([at(40)?.state, at(40)?.detail, at(40)?.completed], ["post", WAITING, undefined]);
  const adiado = boardFromEvents([openEvent(game(), NOW, { fonte: "x", fase: "post", detalhe: "Adiado", golos: null, inicio: game().inicio })], "").matches[0];
  assert.deepEqual([adiado.phase, adiado.detail, adiado.homeScore], ["post", "Adiado", null]);
});

test("a ESPN continua a mandar e só as falhas dela são cobertas", async () => {
  const base = boardFromEvents([{ league: "por.1", event: { id: "1", date: "2026-12-25T15:00:00Z", status: { type: { state: "in", shortDetail: "80'" } }, competitions: [{ competitors: [{ homeAway: "home", score: "1", team: { displayName: "Benfica" } }, { homeAway: "away", score: "0", team: { displayName: "FC Porto" } }] }] } }], "");
  assert.equal(needsLiveCover(base.matches[0], NOW, false), false);
  assert.equal(needsLiveCover(base.matches[0], NOW, true), true);
  assert.equal(needsLiveCover(base.matches[0], NOW + 3_600_000, false), true, "parado há mais de três horas");
  assert.equal(await coverGaps(base, NOW), base);
  assert.deepEqual([needsLive({ ...base.matches[0], phase: "pre" }, NOW), needsLive({ ...base.matches[0], phase: "post" }, NOW)], [true, false]);
  const newer = { ...base.matches[0], homeScore: 2 };
  assert.equal(keepFresher(base.matches, [newer], { 1: NOW }, NOW - 60_000)[0].homeScore, 2, "um quadro atrasado não faz o resultado andar para trás");
  assert.equal(keepFresher(base.matches, [newer], { 1: NOW }, NOW + 1)[0].homeScore, 1);
  const ended = applyLive(base.matches[0], { fonte: "abcdefgh", fase: "post", detalhe: "FT", golos: [2, 0], inicio: "" });
  assert.deepEqual([ended.phase, ended.homeScore, ended.awayScore], ["post", 2, 0]);
});

test("o detalhe traz golos, cartões, substituições e remates em português", async () => {
  const detail = readDetail({ match: { ...row("Rio Ave", "Benfica"),
    incidents: [{ time: 19, type: "Goal", side: "away", player: "Alexander Bah", home_score: 1, away_score: 1 }, { time: 32, type: "Penalty goal", side: "away", player: "Pavlidis", home_score: 1, away_score: 2 },
      { time: 16, type: "Yellow card", side: "home", player: "Ntoi" }, { time: 68, type: "Substitution", side: "home", player: "", player_in: "Sellouki", player_out: "Ntoi" }, { time: 70, type: "Coisa nova", side: "home" }],
    stats: [{ label: "Ball Possession", home: 44, away: 56, suffix: "%" }, { label: "Shots on Target", home: 3, away: 9 }, { label: "Shots off Target", home: 2, away: 4 }, { label: "Dangerous Attacks", home: 35, away: 52 }, { label: "Mystery Index", home: 1, away: 2 }],
    lineups: { home_formation: "4-3-3", home_xi: [{ name: "Ntoi", number: 5, position: "D" }], away_xi: [{ name: "Pavlidis", number: 14, position: "F" }] } } })!;
  assert.deepEqual(detail.timeline.map((e) => e.text), ["Cartão amarelo para Ntoi", "Golo de Alexander Bah (1-1)", "Golo de Pavlidis, de penálti (1-2)", "Entra Sellouki, sai Ntoi"]);
  const stat = (name: string) => { const s = detail.statistics.find((x) => x.name === name); return s && [s.home, s.away]; };
  assert.deepEqual([stat("Posse de bola"), stat("Remates totais"), stat("Ataques perigosos"), stat("Cartões amarelos")], [["44%", "56%"], ["5", "13"], ["35", "52"], ["1", "0"]]);
  assert.ok(!detail.statistics.some((s) => /Mystery/.test(s.name)));
  assert.deepEqual([detail.lineups.home?.starters[0].yellowCard, detail.lineups.home?.starters[0].subbedOut, detail.lineups.away?.starters[0].goals], [true, true, 1]);
  assert.equal(await liveDetail("../segredo", (async () => assert.fail("não pode pedir")) as unknown as typeof fetch), null);
});

test("a recolha guarda o resultado final, menos nas taças, e o resultado oficial tem prioridade", async () => {
  const files: Record<string, unknown> = {}, now = new Date("2026-12-25T18:00:00Z");
  const list = [game({ inicio: "2026-12-25T15:00:00Z" }), game({ id: "taca", liga: "sui.cup", casa: "Basel", fora: "Sion", inicio: "2026-12-25T15:00:00Z" }), game({ id: "feito", resultado: [0, 0] })];
  const done = (golos: [number, number], extra = {}) => ({ fonte: "vjxm8gheyjx9r6o", fase: "post", detalhe: "FT", golos, inicio: "2026-12-25T15:00:00Z", ...extra });
  const fetcher = (async (input: RequestInfo | URL) => {
    assert.match(String(input), /^https:\/\/marb0r0-bets\.vercel\.app\/api\/ao-vivo\?dia=\d{8}$/);
    return Response.json({ jogos: { "ab-1": done([2, 0]), taca: done([4, 0]), espera: done([0, 0], { golos: null, detalhe: WAITING }) }, ligas: { "mar.1": "the-botola-pro" } });
  }) as typeof fetch;
  const options = { read: <T,>(name: string, fallback: T) => (files[name] as T) ?? fallback, write: (name: string, value: unknown) => { files[name] = value; }, games: list, log: () => undefined, fetcher };
  const out = await collectFinals({ ...options, now });
  assert.deepEqual(out.map((g) => g.resultado), [[2, 0], undefined, [0, 0]]);
  const saved = files["abertos/finais.json"] as FinalsFile;
  assert.deepEqual([Object.keys(saved.jogos), saved.ligas["mar.1"], saved.credito], [["ab-1"], "the-botola-pro", "https://sportscore.com/"]);
  assert.deepEqual(withFinals(list, saved).map((g) => g.resultado), [[2, 0], undefined, [0, 0]]);
  await collectFinals({ ...options, games: [], now: new Date("2027-01-10T18:00:00Z") });
  assert.deepEqual((files["abertos/finais.json"] as FinalsFile).jogos, {}, "os antigos saem");
});
