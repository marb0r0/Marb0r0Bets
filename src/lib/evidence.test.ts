import assert from "node:assert/strict";
import test from "node:test";
import { buildSnapshot, fairFromOdds, recordForecast, summariseEvidence, type EvidenceFile, type ForecastSnapshot, type Triple } from "./evidence.ts";
import { buildProfiles, describeProfile, lineupSurprise, type GameSheet, type PlayerRef } from "./team-profile.ts";

const snapshot = (em: string, votos: string, p: Triple = [0.5, 0.27, 0.23]): ForecastSnapshot =>
  ({ em, v: "t", p, m: p, odds: [1.9, 3.6, 4.3], x: [1.6, 1.0], mk: { "Over 1,5": 0.75 }, votos });
const at = (i: number) => new Date(Date.UTC(2026, 9, 1) + i * 3_600_000).toISOString();

test("depois do início o prognóstico fica fechado e o primeiro nunca muda", () => {
  const file: EvidenceFile = { agentes: ["a"], jogos: {} };
  const game = { liga: "por.1", casa: "A", fora: "B", inicio: "2026-10-10T18:00:00.000Z" };
  assert.equal(recordForecast(file, "1", game, snapshot("2026-10-10T10:00:00.000Z", "1")), true);
  assert.equal(recordForecast(file, "1", game, snapshot("2026-10-10T17:00:00.000Z", "2")), true);
  assert.equal(recordForecast(file, "1", game, snapshot("2026-10-10T18:00:01.000Z", "X")), false);
  assert.equal(file.jogos["1"].primeira.votos, "1");
  assert.equal(file.jogos["1"].ultima.votos, "2");
  file.jogos["1"].anulado = true;
  assert.equal(recordForecast(file, "1", game, snapshot("2026-10-10T17:30:00.000Z", "1")), false);
  assert.equal(recordForecast(file, "1", { ...game, inicio: "2026-11-01T18:00:00.000Z" }, snapshot("2026-10-31T17:30:00.000Z", "1")), true, "remarcado volta a contar");
});

test("a medição distingue quem ajuda, quem repete o favorito e quem não serve", () => {
  const file: EvidenceFile = { agentes: ["adivinho", "favorito", "acaso", "novo"], jogos: {} };
  const fair = fairFromOdds([1.9, 3.6, 4.3])!;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 700; i++) {
    const r = random(), won = r < fair[0] ? 0 : r < fair[0] + fair[1] ? 1 : 2;
    const code = "1X2";
    file.jogos[String(i)] = {
      liga: "por.1", casa: "A", fora: "B", inicio: at(i), primeira: snapshot(at(i - 5), ""), 
      ultima: snapshot(at(i - 5), `${random() < 0.6 ? code[won] : "2"}1${code[Math.floor(random() * 3)]}${i < 40 ? "1" : "."}`),
      resultado: { g: won === 0 ? [2, 0] : won === 1 ? [1, 1] : [0, 1], fecho: [1.9, 3.6, 4.3], golos: [], vermelhos: [] },
    };
  }
  const summary = summariseEvidence([file], at(701));
  const by = Object.fromEntries(summary.agentes.map((a) => [a.id, a]));
  assert.equal(by.adivinho.veredito, "ajuda");
  assert.equal(by.favorito.veredito, "repete o favorito");
  assert.equal(by.acaso.veredito, "retirado");
  assert.equal(by.novo.veredito, "ensaio");
  assert.equal(by.novo.votos, 40);
  assert.ok(Math.abs(by.favorito.ganho) < by.favorito.margem * 1.6);
  assert.equal(summary.terminados, 700);
  assert.ok(summary.previsao && summary.previsao.perdaFecho! > 0);
  assert.equal(summary.calibracao[0].n, 700);
  assert.ok(summary.semana && summary.semana.n < 700);
});

test("sem jogos terminados o resumo fica vazio, sem inventar", () => {
  const summary = summariseEvidence([{ agentes: [], jogos: {} }], at(0));
  assert.equal(summary.previsao, null);
  assert.deepEqual(summary.agentes, []);
});

test("um agente que entra a meio não baralha os votos dos outros", () => {
  const agents: string[] = [];
  const base = { now: at(0), version: "t", forecast: { home: 0.5, draw: 0.3, away: 0.2 }, modelRaw: { home: 0.5, draw: 0.3, away: 0.2 }, odds: null, homeXg: 1.4, awayXg: 1, markets: [] };
  assert.equal(buildSnapshot({ ...base, votes: [{ id: "b", vote: "1" }, { id: "c", vote: "neutro" }] }, agents).votos, "1");
  assert.equal(buildSnapshot({ ...base, votes: [{ id: "a", vote: "X" }, { id: "b", vote: "2" }] }, agents).votos, "2X");
  assert.deepEqual(agents, ["b", "a"]);
});

test("o onze oficial é comparado com o habitual", () => {
  const eleven = (skip: number[] = []): PlayerRef[] =>
    Array.from({ length: 16 }, (_, i): PlayerRef => [`p${i}`, `Jogador ${i}`, i === 0 || i === 15 ? "G" : "M"]).filter((_, i) => !skip.includes(i)).slice(0, 11);
  const sheets = Array.from({ length: 5 }, (_, i): GameSheet => ({
    inicio: at(i), liga: "por.1", casa: "1", fora: "2",
    lados: [{ xgf: 1.5, xga: 0.8, dom: 0.6, onze: eleven() }, { xgf: 0.8, xga: 1.5, dom: 0.4, onze: [] }],
  }));
  const profiles = buildProfiles(sheets);
  const starters = (list: PlayerRef[]) => list.map(([id, name]) => ({ id, name }));
  assert.equal(lineupSurprise(profiles["1"], starters(eleven())), null);
  assert.equal(lineupSurprise(profiles["1"], starters(eleven([3, 4]))), null, "duas trocas são normais");
  const many = lineupSurprise(profiles["1"], starters(eleven([3, 4, 5])))!;
  assert.deepEqual(many.fora, ["Jogador 3", "Jogador 4", "Jogador 5"]);
  assert.equal(many.guardaRedes, null);
  assert.equal(lineupSurprise(profiles["1"], starters(eleven([0])))!.guardaRedes, "Jogador 0");
  assert.equal(lineupSurprise(profiles["2"], starters(eleven())), null, "sem onzes conhecidos não há surpresa");
  assert.match(describeProfile(profiles["1"])!, /cria 1,5 e permite 0,8 golos esperados por jogo\. Faz 60%/);
  assert.equal(describeProfile(undefined), null);
});
