import assert from "node:assert/strict";
import test from "node:test";
import { setPoints, type PointsFile } from "./pontos.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { expectedScore, elapsedShare, handicapTitle, leaderLines, liveWinProbability, sportForecast, sportTiers, startLabel, topSportPicks, winnerPick, withClosingOdds } from "./sport-card.ts";

const game = (extra: Record<string, unknown> = {}): MultiSportEvent => ({
  id: "1", sport: "basketball", competition: "NBA", espnSport: "basketball", espnSlug: "nba", home: "Knicks", away: "Celtics", start: "2026-12-23T00:30Z",
  phase: "pre", detail: "", homeScore: null, awayScore: null, odds: { fairHome: 0.7, fairAway: 0.3, homeOdds: 1.36, awayOdds: 3.1, overUnder: 221.5, details: "NY -6.5", provider: null, overround: 1.05 },
  analysis: { modelProbHome: 0.55, modelProbAway: 0.45, basis: "Elo com margem", preMatchStudy: { topOpportunities: [
    { id: "ms-ml", market: "Vencedor Casa", selection: "Vitória Knicks", probability: 0.55 },
    { id: "ms-spread", market: "Handicap Celtics", selection: "Celtics cobre +6.5", probability: 0.58 },
    { id: "ms-ou", market: "Mais de 221.5", selection: "Mais de 221.5 pontos/golos", probability: 0.99 },
  ] } }, ...extra,
}) as unknown as MultiSportEvent;

test("antes do jogo a percentagem vem do mercado; sem odds vem do modelo", () => {
  assert.deepEqual(sportForecast(game()), { home: 0.7, away: 1 - 0.7, source: "mercado" });
  assert.equal(sportForecast(game({ odds: null }))?.source, "elo");
  assert.equal(sportForecast(game({ phase: "post" })), null);
});

const team = (o: number, d: number) => ({ o, d, n: 30, epoca: "2027", ultimo: Date.parse("2026-12-21T00:00Z"), forma: "VDVVV" });
const pointsFile = (medido = {}): PointsFile => ({ em: "", ligas: { nba: { k: 0.05, carry: 0.5, casa: 2, desvio: { total: 18, margem: 14, equipa: 11.5 }, medido, ligas: { nba: { media: 112, n: 900 } }, equipas: { knicks: team(4, -2), celtics: team(1, 1) } } } });

test("três níveis de apostas que não se contradizem, com a odd da casa quando existe", () => {
  setPoints(pointsFile());
  const tiers = sportTiers(game())!, all = [...tiers.cautelosas, ...tiers.normais, ...tiers.arriscadas];
  assert.deepEqual([tiers.cautelosas.length, tiers.normais.length, tiers.arriscadas.length], [4, 4, 4]);
  assert.equal(new Set(all.map((b) => b.title)).size, 12);
  assert.ok(tiers.cautelosas.every((b) => b.fairOdds <= 1.25) && tiers.arriscadas.every((b) => b.fairOdds > 1.6));
  assert.equal(all.find((b) => b.kind === "vencedor")?.bookOdds, 1.36);
  assert.ok(all.every((b) => b.title.startsWith("Knicks") || b.kind === "marca" || b.kind === "limite" || b.kind === "mais" || b.kind === "menos"));
  assert.equal(new Set(all.filter((b) => b.kind === "mais" || b.kind === "menos").map((b) => b.kind)).size, 1);
  const score = expectedScore(game())!;
  assert.ok(score.home > score.away, "o resultado esperado dá razão ao favorito");
  assert.equal(winnerPick(game(), "away")?.bookOdds, 3.1);
  assert.equal(handicapTitle("Knicks", -4.5, "pontos"), "Knicks vence por 5 ou mais pontos");
  assert.equal(handicapTitle("Knicks", -4, "pontos"), "Knicks vence por 5 ou mais pontos (por 4, devolvem)");
  assert.equal(handicapTitle("Knicks", 0.5, "pontos"), "Knicks não perde");
  setPoints(null);
  assert.deepEqual(Object.values(sportTiers(game({ odds: { ...game().odds!, overUnder: null } }))!).flat().map((b) => b.kind), ["vencedor"], "sem histórico nem linha fica só o vencedor");
  assert.deepEqual(Object.values(sportTiers(game({ odds: { ...game().odds!, overUnder: 221.5 } }))!).map((list) => list.length), [4, 4, 4], "a linha da casa chega para o resto");
});

test("um tipo de aposta que falhou no teste deixa de aparecer", () => {
  setPoints(pointsFile({ "mais cautelosas": { n: 1800, previsto: 0.86, certo: 0.79 }, "menos cautelosas": { n: 1800, previsto: 0.86, certo: 0.79 }, "handicap cautelosas": { n: 40, previsto: 0.86, certo: 0.8 }, "marca cautelosas": { n: 900, previsto: 0.86, certo: 0.93 } }));
  const kinds = sportTiers(game())!.cautelosas.map((b) => b.kind);
  assert.ok(!kinds.includes("mais") && !kinds.includes("menos") && kinds.includes("handicap") && kinds.includes("marca") && kinds.length === 4, "uma diferença que o acaso explica não esconde nada");
  setPoints(pointsFile({ "handicap cautelosas": { n: 40, previsto: 0.86, certo: 0.6 } }));
  assert.ok(!sportTiers(game())!.cautelosas.some((b) => b.kind === "handicap"), "poucos casos, mas longe demais do previsto");
  setPoints(null);
});

test("os sets do ténis só aparecem depois de medidos", () => {
  const match = game({ sport: "tennis", espnSlug: "atp", competition: "ATP · Brisbane International" });
  assert.deepEqual(Object.values(sportTiers(match)!).flat().map((b) => b.kind), ["vencedor"]);
  const medido = Object.fromEntries(["cautelosas", "normais", "arriscadas"].flatMap((t) => ["sets", "sets-menos", "j-handicap", "j-mais", "j-marca"].map((k) => [`${k} ${t}`, { n: 500, previsto: 0.6, certo: 0.61 }])));
  setPoints({ em: "", ligas: { atp: { ...pointsFile().ligas.nba, medido, sets: { todos: { nivel: 0.8, dia: 0.4 } } } } });
  const titles = Object.values(sportTiers(match)!).flat().map((b) => b.title);
  assert.ok(titles.includes("Knicks ganha pelo menos um set") && titles.includes("Menos de 2,5 sets") && titles.some((t) => /^Knicks faz \d+ ou mais jogos$/.test(t)));
  setPoints(null);
});

test("lê o relógio da ESPN", () => {
  assert.equal(elapsedShare(game({ detail: "6:00 - 2nd" })), 0.375);
  assert.equal(elapsedShare(game({ detail: "Halftime" })), 0.5);
  assert.equal(elapsedShare(game({ detail: "End of 3rd" })), 0.75);
  assert.equal(elapsedShare(game({ espnSlug: "mens-college-basketball", detail: "10:00 - 1st Half" })), 0.25);
  assert.equal(elapsedShare(game({ sport: "hockey", espnSlug: "nhl", detail: "10:00 - 3rd" }))?.toFixed(3), "0.833");
  assert.equal(elapsedShare(game({ sport: "tennis", detail: "2nd Set" })), null);
});

test("ao vivo a vantagem pesa mais quanto menos tempo falta", () => {
  const at = (detail: string, homeScore: string, awayScore: string) => liveWinProbability(game({ phase: "in", detail, homeScore, awayScore }), 0.5)!;
  assert.ok(Math.abs(at("12:00 - 1st", "0", "0") - 0.5) < 0.01);
  assert.ok(at("6:00 - 2nd", "50", "40") < at("2:00 - 4th", "100", "90"));
  assert.ok(at("2:00 - 4th", "100", "90") > 0.95);
  assert.ok(Math.abs(at("6:00 - 2nd", "50", "40") + at("6:00 - 2nd", "40", "50") - 1) < 1e-6);
});

test("os destaques deixam de fora favoritos que não pagam e modelos por provar", () => {
  const sure = game({ id: "2", odds: { fairHome: 0.98, fairAway: 0.02, homeOdds: 1.01, awayOdds: 30, details: null } });
  const untested = game({ id: "3", odds: null, analysis: { modelProbHome: 0.8, basis: "Modelo exploratório Log5" } });
  assert.deepEqual(topSportPicks([sure, untested, game()]).map(({ event }) => event.id), ["1"]);
});

test("a hora é a de Portugal e a madrugada diz o dia", () => {
  assert.equal(startLabel("2026-12-22T20:45Z", "20261222"), "20:45");
  assert.match(startLabel("2026-12-23T00:30Z", "20261222"), /^quarta?, 00:30$|^qua, 00:30$/);
});

test("só mostra estatísticas de jogadores que sabe dizer em português", () => {
  assert.deepEqual(leaderLines(game({ leaders: [{ side: "home", category: "Points", player: "Brunson", value: "28.4" }, { side: "home", category: "WAR", player: "X", value: "2" }] })), ["Brunson, 28.4 pontos"]);
});

test("com odd só de um lado ou só handicap, o mercado continua a mandar", () => {
  const only = (odds: Record<string, unknown>) => sportForecast(game({ espnSlug: "mens-college-basketball", analysis: { modelProbHome: 0.69, basis: "Modelo" }, odds: { fairHome: null, fairAway: null, homeOdds: null, awayOdds: null, overUnder: null, details: null, provider: null, overround: null, ...odds } }))!;
  const oneSided = only({ awayOdds: 64 });
  assert.equal(oneSided.source, "mercado");
  assert.ok(oneSided.away < 1 / 64);
  assert.ok(only({ details: "KU -32.5" }).home > 0.98);
  assert.equal(only({ details: "KU -2.5" }).source, "modelo");
  assert.equal(only({ details: "TB -238" }).source, "modelo");
});

test("ao vivo parte das odds de fecho guardadas no resumo", () => {
  const live = game({ phase: "in", detail: "14:40 - 1st Half", espnSlug: "mens-college-basketball", homeScore: "10", awayScore: "6", odds: null, analysis: { modelProbHome: 0.69, basis: "Modelo" } });
  const summary = { lineMovement: { provider: "DK", mlHomeClose: "-10000", mlAwayClose: "+3000", spreadClose: null } } as unknown as Parameters<typeof withClosingOdds>[1];
  assert.ok(sportForecast(withClosingOdds(live, summary))!.home > 0.95);
  const spread = { lineMovement: { provider: "DK", mlHomeClose: null, mlAwayClose: null, spreadClose: "-28.5" } } as unknown as Parameters<typeof withClosingOdds>[1];
  assert.ok(sportForecast(withClosingOdds(live, spread))!.home > 0.95);
  assert.ok(sportForecast(withClosingOdds(live, null))!.home < 0.9);
});
