import assert from "node:assert/strict";
import test from "node:test";
import { recordBet, settleBet } from "./bet-ledger.ts";
import { getExposureStatus } from "./bankroll.ts";
import { favoriteFrom, isFavoriteMatch, isSameTeam, isSavedMatch, crestTeam, crestUrl, parseFavorites } from "./favoritos.ts";
import { limitBlock, lossesOf, streakStop, loadLimits, requestLimits, startPause, LIMITS_KEY } from "./limites.ts";
import { matchCautions } from "./cuidados.ts";
import { isLiveStale } from "./feed-idade.ts";
import { addUsage, durationText, usage } from "./tempo-uso.ts";
import { forgetSeenOdds, oddsMove, rememberOdds } from "./odds-vistas.ts";
import { calendarFile, gameFromUrl, gameUrl, shareText } from "./partilha.ts";
import { matchesTerms, parseSearch } from "./pesquisa.ts";
import { parsePrefs } from "./preferencias.ts";
import { swipeStep } from "./touch-gestures.ts";

const store = () => { const map = new Map<string, string>(); return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); } }; };
const TODAY = "20261224"; // quinta-feira
const H = 3_600_000;

test("percebe frases com dia, equipa e campeonato", () => {
  const cases: Array<[string, string, number | null, string | null]> = [
    ["jogo do Benfica amanhã", "benfica", 1, null],
    ["Porto depois de amanhã", "porto", 2, null],
    ["Benfica x Sporting sábado", "benfica sporting", 2, null],
    ["quinta-feira Braga", "braga", 0, null],
    ["Segunda Liga", "segunda liga", null, null],
    ["segunda feira", "", 4, null],
    ["Vitória dia 27", "vitoria", 3, null],
    ["dia 2", "", 9, null],
    ["Farense 3/1", "farense", 10, null],
    ["Tondela 23 de dezembro", "tondela", -1, null],
    ["jogos ao vivo", "", 0, "in"],
    ["resultados de ontem", "", -1, "post"],
    ["Liga Portugal 2", "liga portugal 2", null, null],
    ["31/2", "31 2", null, null],
  ];
  for (const [text, terms, day, phase] of cases) assert.deepEqual(parseSearch(text, TODAY), { terms, day, phase }, text);
});

test("a pesquisa ignora acentos, ordem e palavras de ligação", () => {
  const game = { home: "Vitória de Guimarães", away: "Estrela da Amadora", league: "Liga Portugal" };
  assert.ok(matchesTerms(game, "guimaraes vitoria"));
  assert.ok(matchesTerms(game, "Estrela da Amadora"));
  assert.ok(matchesTerms(game, ""));
  assert.ok(!matchesTerms(game, "guimaraes benfica"));
});

test("reconhece a equipa seguida entre fontes e não a confunde com homónimas", () => {
  const benfica = favoriteFrom("Benfica", "por.1", { id: "1929", logo: null });
  assert.ok(isSameTeam(benfica, "SL Benfica", "por.1", { id: "1929", logo: null }));
  assert.ok(isSameTeam(benfica, "Benfica", "uefa.champions", null));
  assert.ok(!isSameTeam(benfica, "Benfica B", "por.2", { id: "", logo: "/x.webp" }));
  const nacional = favoriteFrom("Nacional", "por.1");
  assert.ok(!isSameTeam(nacional, "Nacional", "uru.1"));
  assert.ok(isSameTeam(favoriteFrom("Porto", "por.1"), "FC Porto", "por.taca.portugal"));
  assert.ok(isFavoriteMatch([nacional], { home: "Tondela", away: "CD Nacional", id: "1", leagueId: "por.1", homeTeam: null, awayTeam: null }));
  assert.deepEqual(parseFavorites("{mau"), []);
  assert.deepEqual(parseFavorites('[null,{"name":"A"}]'), []);
});

test("apertar um limite é imediato e aliviar espera 24 horas", () => {
  const s = store(), now = Date.parse("2026-12-24T12:00:00Z");
  assert.deepEqual(requestLimits(s, { dia: 20 }, now).limits, { dia: 20 });
  assert.deepEqual(requestLimits(s, { dia: 10, mes: 100 }, now), { limits: { dia: 10, mes: 100 } });
  const looser = requestLimits(s, { dia: 50 }, now);
  assert.deepEqual(looser.limits, { dia: 10, mes: 100 });
  assert.deepEqual(loadLimits(s, now + 23 * H).limits, { dia: 10, mes: 100 });
  assert.deepEqual(loadLimits(s, now + 25 * H), { limits: { dia: 50 } });
  s.setItem(LIMITS_KEY, "null");
  assert.deepEqual(loadLimits(s, now), { limits: {} });
});

test("uma pausa não se encurta e bloqueia novos registos", () => {
  const s = store(), now = Date.now();
  const first = startPause(s, 7, now).pauseUntil;
  assert.equal(startPause(s, 1, now).pauseUntil, first);
  assert.equal(requestLimits(s, { dia: 5 }, now).pauseUntil, first);
  assert.equal(getExposureStatus(s).canBet, false);
  assert.match(getExposureStatus(s).message, /pausa/);
  assert.equal(limitBlock(s, now + 8 * 24 * H), null);
});

test("as perdas contam por dia, semana e mês de Lisboa e descontam ganhos", () => {
  const bet = (settledAt: string, status: "won" | "lost", stake: number, odds = 2) => ({ settledAt, status, stake, odds, kickoff: settledAt }) as never;
  const now = Date.parse("2026-12-24T12:00:00Z");
  assert.deepEqual(lossesOf([
    bet("2026-12-24T01:00:00Z", "lost", 10), bet("2026-12-24T02:00:00Z", "won", 4), bet("2026-12-21T10:00:00Z", "lost", 5),
    bet("2026-12-20T23:00:00Z", "lost", 7), bet("2026-11-30T10:00:00Z", "lost", 100), bet("2026-12-26T10:00:00Z", "lost", 100),
  ], now), { dia: 6, semana: 11, mes: 18 });
});

test("ao chegar ao limite de perda a banca deixa de aceitar apostas", () => {
  const s = store(), at = new Date().toISOString();
  recordBet(s, { id: "a", matchId: "m", match: "A vs B", league: "L", market: "1X2", selection: "A", capturedAt: at, kickoff: at, probability: 0.5, odds: 2, stake: 10 });
  requestLimits(s, { dia: 10 });
  assert.equal(getExposureStatus(s).canBet, true);
  settleBet(s, "a", "lost");
  assert.equal(getExposureStatus(s).canBet, false);
  assert.match(getExposureStatus(s).message, /limite de perda de hoje \(10,00 €\)/);
});

const GAME = { id: "om-por-2-2026-12-27-tondela-chaves", home: "Tondela", away: "Chaves", league: "Liga Portugal 2", kickoff: "2026-12-27T18:00:00.000Z" };
test("a ligação de um jogo abre esse jogo no dia certo", () => {
  const url = new URL(gameUrl(GAME, "https://x.pt"));
  assert.deepEqual(gameFromUrl(url.search, TODAY), { id: GAME.id, offset: 3 });
  for (const bad of ["", "?jogo=a", "?jogo=<b>&dia=20261224", "?jogo=1&dia=20991224", "?jogo=1&dia=99999999"]) assert.equal(gameFromUrl(bad, TODAY), null, bad);
  assert.match(shareText(GAME, { title: "Menos de 3,5 golos", probability: 0.82, fairOdds: 1.215 }), /27\/12 às 18:00\nMenos de 3,5 golos: 82%/);
});

test("o ficheiro de calendário é válido", () => {
  const file = calendarFile({ ...GAME, home: "Vitória; de Guimarães, Associação Desportiva muito comprida mesmo" }, "https://x.pt/?jogo=1", Date.parse("2026-12-24T12:00:00Z"));
  assert.match(file, /DTSTART:20261227T180000Z\r\n/);
  assert.match(file.replace(/\r\n /g, ""), /SUMMARY:Vitória\\; de Guimarães\\, Associação/);
  for (const line of file.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
});

test("mostra a subida ou descida da odd só com a mesma fonte", () => {
  forgetSeenOdds();
  const s = store(), now = Date.parse("2026-12-24T12:00:00Z");
  const m = (home: number, book = "Mediana de 9 casas") => ({ id: "1", phase: "pre" as const, kickoff: GAME.kickoff, odds: { home, draw: 3, away: 4 }, book });
  rememberOdds(s, [m(2)], now);
  rememberOdds(s, [m(2.2, "Mediana de 11 casas")], now);
  assert.deepEqual(oddsMove(s, m(2.2, "Mediana de 11 casas"), 0), { from: 2, up: true });
  assert.equal(oddsMove(s, m(2.02), 0), null);
  assert.equal(oddsMove(s, m(1.5, "Outra"), 0), null);
  forgetSeenOdds();
  assert.deepEqual(oddsMove(s, m(1.8), 0), { from: 2, up: false });
  forgetSeenOdds();
});

test("preferências estragadas voltam aos valores de origem e o deslize exige gesto lateral", () => {
  assert.deepEqual([parsePrefs('{"vivo":"tabela"}').vivo, parsePrefs('{"vivo":"x"}').vivo], ["tabela", ""]);
  assert.deepEqual(parsePrefs("{x"), { tier: "cautelosas", reminder: 60, guideSeen: false, contrast: false, leagues: "todas", order: "best", crest: "", vivo: "" });
  assert.deepEqual(parsePrefs('{"tier":"arriscadas","reminder":7,"guideSeen":true}'), { tier: "arriscadas", reminder: 60, guideSeen: true, contrast: false, leagues: "todas", order: "best", crest: "", vivo: "" });
  assert.deepEqual([swipeStep(-90, 10, 200), swipeStep(90, 10, 200), swipeStep(-90, 80, 200), swipeStep(-30, 0, 100)], [1, -1, 0, 0]);
});

test("três perdas seguidas param 24 horas e uma vitória limpa a conta", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const bet = (hoursAgo: number, status: "won" | "lost" | "void") => ({ settledAt: new Date(now - hoursAgo * H).toISOString(), status, stake: 1, odds: 2, kickoff: "" }) as never;
  assert.equal(streakStop([bet(5, "lost"), bet(1, "lost"), bet(3, "lost")], 3, now), now + 23 * H);
  assert.equal(streakStop([bet(1, "lost"), bet(2, "won"), bet(3, "lost"), bet(4, "lost")], 3, now), null);
  assert.equal(streakStop([bet(1, "lost"), bet(2, "void"), bet(3, "lost"), bet(4, "lost")], 3, now), now + 23 * H);
  assert.equal(streakStop([bet(25, "lost"), bet(26, "lost"), bet(27, "lost")], 3, now), null);
  const s = store();
  requestLimits(s, { seguidas: 3 }, now);
  assert.equal(requestLimits(s, {}, now).limits.seguidas, 3);
});

test("os cuidados dizem só o que se aplica ao jogo", () => {
  const m = { phase: "pre", home: "A", away: "B", leagueId: "por.1", modelSource: "historical-strength", odds: { home: 1.9, draw: 3.6, away: 4.6 }, model: { home: 0.5, draw: 0.27, away: 0.23 }, modelRaw: { home: 0.5, draw: 0.27, away: 0.23 } } as never as Parameters<typeof matchCautions>[0];
  assert.deepEqual(matchCautions(m), []);
  assert.equal(matchCautions({ ...m, phase: "in" }).length, 0);
  assert.match(matchCautions({ ...m, odds: null })[0], /não há odds/);
  assert.match(matchCautions({ ...m, modelRaw: { home: 0.75, draw: 0.15, away: 0.1 } })[0], /dá 75% a A e o mercado 5\d%/);
  assert.match(matchCautions({ ...m, odds: { home: 1.8, draw: 3.2, away: 4 } })[0], /margem/);
  assert.match(matchCautions({ ...m, leagueId: "por.taca.portugal" })[0], /taça/);
});

test("um jogo guardado conta como teu e não vira equipa", () => {
  const saved = parseFavorites('[{"name":"A – B","slug":"jogo:7","country":"","match":{"id":"7","kickoff":"2026-12-24T18:00:00Z"}}]');
  const game = { id: "7", home: "A", away: "B", leagueId: "por.1", homeTeam: null, awayTeam: null };
  assert.ok(isSavedMatch(saved, "7") && isFavoriteMatch(saved, game) && !isFavoriteMatch(saved, { ...game, id: "8" }));
});

test("o tempo de uso soma sete dias e os dados parados contam a partir de três minutos", () => {
  const s = store(), now = Date.parse("2026-12-24T12:00:00Z");
  addUsage(s, 600, now - 7 * 24 * H); addUsage(s, 600, now - 6 * 24 * H); addUsage(s, 3000, now); addUsage(s, 900, now);
  assert.deepEqual(usage(s, now), { today: 3900, week: 4500 });
  assert.deepEqual([durationText(3900), durationText(7200), durationText(90)], ["1 h 5 min", "2 h", "2 min"]);
  assert.deepEqual([isLiveStale(0, now), isLiveStale(now - 100_000, now), isLiveStale(now - 200_000, now)], [false, false, true]);
});
test("o escudo de fundo é o da equipa escolhida e só usa endereços conhecidos", () => {
  const benfica = favoriteFrom("Benfica", "por.1", { id: "1929", logo: null }), leixoes = favoriteFrom("Leixões", "por.2", { id: "", logo: "/emblemas/por/leixoes.webp" });
  const saved = { name: "A – B", slug: "jogo:1", country: "", match: { id: "1", kickoff: "2026-12-25T18:00:00Z" } };
  assert.equal(crestTeam([saved], ""), null);
  assert.equal(crestTeam([saved, benfica, leixoes], "")?.name, "Benfica");
  assert.equal(crestTeam([benfica, leixoes], "por:leixoes")?.name, "Leixões");
  assert.equal(crestTeam([benfica], "nenhum"), null);
  assert.equal(crestUrl(benfica, []), "https://a.espncdn.com/i/teamlogos/soccer/500/1929.png");
  assert.equal(crestUrl(leixoes, []), "/emblemas/por/leixoes.webp");
  assert.equal(crestUrl({ ...leixoes, logo: "https://exemplo.pt/x.png" }, []), null);
});
