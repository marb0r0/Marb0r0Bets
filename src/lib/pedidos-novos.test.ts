import { reaches } from "./valor-aposta.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { absenceFactors, absenceLine, absenceSide, measureAbsences, samePlayer, withAbsences } from "./baixas.ts";
import { fairOf, mainLine, priceKey, pricesFor, readPrices } from "./casas.ts";
import { isQuiet, parseAlerts } from "./avisos-regras.ts";
import { similarBets } from "./parecidas.ts";
import { monthReport } from "./resumo-semanal.ts";
import { sportForecast, sportTiers } from "./sport-card.ts";
import { redCards, type MatchView } from "./football.ts";
import { readBank, roundStake, slipStake, stakeFor } from "./valor-aposta.ts";
import type { SavedPick } from "./day-picks.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import type { TeamProfile } from "./team-profile.ts";

const box = (start: Record<string, string> = {}) => { const m = new Map(Object.entries(start)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
test("o valor de cada aposta sai da banca e nunca passa do que cabe no dia", () => {
  assert.equal(readBank(box()), null, "sem banca definida não se inventa nenhuma");
  const bank = { banca: 500, hoje: 30, parar: null };
  assert.deepEqual([0.85, 0.7, 0.5].map((probability) => stakeFor({ probability, odds: 1 / probability, casa: false }, bank).valor), [7.5, 5, 2.5]);
  assert.deepEqual(stakeFor({ probability: 0.7, odds: 1.3, casa: true }, bank), { valor: 5, nao: "preco" });
  assert.equal(stakeFor({ probability: 0.85, odds: 1.3, casa: true }, { ...bank, hoje: 3.04 }).valor, 3);
  assert.equal(stakeFor({ probability: 0.7, odds: 1.6, casa: true }, { ...bank, hoje: 0 }).nao, "limite");
  assert.equal(stakeFor({ probability: 0.7, odds: 1.6, casa: true }, { ...bank, parar: "Pausa" }).nao, "limite");
  assert.equal(roundStake(7.49), 7);
  const legs = [{ matchId: "1", odds: 1.3, probability: 0.8, oddsSource: "book" as const }, { matchId: "2", odds: 1.4, probability: 0.75, oddsSource: "book" as const }];
  assert.equal(slipStake(legs, bank)?.valor, 2.5, "uma múltipla vale pela hipótese de acertar em tudo");
  assert.equal(slipStake([{ matchId: "1", odds: 2 }], bank), null);
});

const raw = [{ name: "1xBet", bets: [{ name: "3Way Result", values: [{ value: "Home", odd: "1.56" }, { value: "Draw", odd: "8.75" }, { value: "Away", odd: "2.95" }] }, { name: "Over/Under", values: [{ value: "Over 57.5", odd: "1.71" }, { value: "Under 57.5", odd: "2.00" }, { value: "Over 62.5", odd: "3.56" }, { value: "Under 62.5", odd: "1.24" }, { value: "Over 57.75", odd: "1.77" }] }, { name: "Asian Handicap", values: [{ value: "Home -4.5", odd: "3.10" }, { value: "Away +4.5", odd: "1.30" }] }] },
  { name: "Betano", bets: [{ name: "3Way Result", values: [{ value: "Home", odd: "1.60" }, { value: "Draw", odd: "9" }, { value: "Away", odd: "2.80" }] }] }];
test("compara as casas e encontra o preço de cada aposta", () => {
  const table = readPrices("handball", raw, "2026-12-26T10:00:00Z"), fair = fairOf(table, ["1", "X", "2"])!;
  assert.ok(Math.abs(fair[0] + fair[1] + fair[2] - 1) < 1e-9 && fair[0] > 0.56 && fair[0] < 0.64);
  assert.equal(mainLine(table), 57.5);
  assert.deepEqual(pricesFor(table, "1").map((p) => [p.casa, p.odd, p.licenca]), [["Betano", 1.6, true], ["1xBet", 1.56, false]]);
  const key = (market: string, title = market) => priceKey({ market, title }, "Savehof", "Alingsas");
  assert.deepEqual([key("Vencedor · Savehof"), key("Mais de 57,5"), key("Handicap Savehof", "Savehof vence por 5 ou mais golos"), key("Handicap Alingsas", "Alingsas não perde por 5 ou mais golos"), key("Over 2,5"), key("1X"), key("BTTS — Sim"), key("Cantos")],
    ["1", "over:57.5", "h1:-4.5", "h2:4.5", "over:2.5", "1X", "btts:sim", null]);
  assert.equal(readPrices("volleyball", [{ name: "Marathon", bets: [{ name: "Over/Under", values: [{ value: "Over 3.5", odd: "1.38" }] }] }], "").precos["over:3.5"], undefined, "no voleibol são sets, não pontos");
});
test("andebol: o empate tira hipótese a quem vence e dá apostas nos três níveis", () => {
  const event = { id: "as-handball-1", sport: "handball", competition: "Handbollsligan, Suécia", leagueKey: "andebol", home: "Savehof", away: "Alingsas", start: "2099-12-26T12:15:00.000Z", phase: "pre", detail: "", homeScore: null, awayScore: null, odds: { provider: "x", details: null, overUnder: 57.5, homeOdds: 1.58, awayOdds: 2.88, fairHome: 0.58, fairAway: 0.32, fairDraw: 0.1, overround: null } } as MultiSportEvent;
  const f = sportForecast(event)!, tiers = sportTiers(event)!;
  assert.ok(Math.abs(f.home - 0.58) < 1e-9 && Math.abs(f.away - 0.32) < 1e-9);
  const all = Object.values(tiers).flat(), winner = all.find((b) => b.kind === "vencedor")!;
  assert.ok(Math.abs(winner.probability - 0.58) < 1e-9);
  assert.ok(tiers.cautelosas.length >= 2 && tiers.normais.length >= 2, "há apostas de golos e de diferença");
  assert.ok(all.every((b) => !/^Mais de (1\d\d|2\d\d)/.test(b.market)), "não usa as contas do basquetebol");
});

const profile = (list: Array<[string, string, number]>): TeamProfile => ({ id: "1", jogos: 5, xgf: 1.5, xga: 1, dom: 0.5, onzes: 5, titulares: list.map(([name, pos, n], i) => [String(i), name, pos, n]) });
test("só pesa quem costuma jogar", () => {
  assert.ok(samePlayer("Á. Di María", "Angel Di Maria") && samePlayer("Otamendi", "Nicolás Otamendi"));
  assert.ok(!samePlayer("J. Silva", "Bernardo Silva") && !samePlayer("Pedro Silva", "Paulo Silva"));
  const p = profile([["Vangelis Pavlidis", "F", 5], ["Kerem Akturkoglu", "LW", 4], ["Nicolás Otamendi", "CD-L", 5], ["Anatoliy Trubin", "G", 5], ["Suplente Raro", "F", 1]]);
  const side = absenceSide(p, [{ nome: "V. Pavlidis", motivo: "lesão" }, { nome: "S. Raro", motivo: "lesão" }, { nome: "N. Otamendi", motivo: "castigo", duvida: true }])!;
  assert.deepEqual(side.lista.map((a) => a.nome), ["Vangelis Pavlidis", "Nicolás Otamendi"]);
  assert.ok(side.ataque > 0.5 && side.defesa === 0.25);
  assert.equal(absenceLine(side), "Falta Vangelis Pavlidis");
  const none = { lista: [], ataque: 0, defesa: 0 }, [home, away] = absenceFactors({ casa: side, fora: none });
  assert.ok(home < 1 && home > 0.87 && away > 1 && away < 1.05);
  assert.deepEqual(withAbsences([1.5, 1], null), [1.5, 1]);
  assert.equal(absenceSide({ ...p, onzes: 2 }, []), null);
  assert.equal(measureAbsences([]).ataque, 0.15, "sem provas fica o valor prudente");
});

const pick = (n: number, won: boolean, extra: Partial<SavedPick> = {}): SavedPick => ({ day: `2026-11-${String((n % 28) + 1).padStart(2, "0")}`, tier: "normais", matchId: String(n), match: "A – B", kickoff: "2026-11-10T20:00:00Z", market: "Over 2,5", title: "Mais de 2,5 golos", probability: 0.7, odds: 1.4, won, score: "2–1", ...extra });
test("apostas parecidas e resumo do mês", () => {
  const list = Array.from({ length: 20 }, (_, i) => pick(i, i % 4 > 0));
  assert.deepEqual(similarBets(list, { market: "Over 2,5", probability: 0.68 }), { won: 15, done: 20, tipo: "Mais de 2,5 golos" });
  assert.equal(similarBets(list, { market: "X", probability: 0.68 })?.tipo, null);
  assert.equal(similarBets(list, { market: "Over 2,5", probability: 0.4 }), null);
  assert.equal(similarBets(list, { market: "Over 2,5", probability: 0.68, sport: "handball" }), null);
  const month = monthReport([...list, pick(99, false, { day: "2026-12-01" })], "2026-11", "2026-12-26")!;
  assert.deepEqual([month.de, month.ate, month.total, month.antes], ["2026-11-01", "2026-11-30", 20, null]);
  assert.equal(monthReport([pick(99, false, { day: "2026-12-26" })], "2026-12", "2026-12-26"), null, "o dia de hoje ainda não conta");
});
test("não incomoda durante a noite", () => {
  const at = (hour: number) => Date.parse(`2026-12-26T${String(hour).padStart(2, "0")}:30:00Z`), prefs = parseAlerts({ silencio: [23, 8] });
  assert.deepEqual([22, 23, 3, 7, 8].map((h) => isQuiet(prefs, at(h))), [false, true, true, true, false]);
  assert.equal(parseAlerts({ silencio: [23, 99] }).silencio, null);
});
test("cartões vermelhos do quadro e dos lances", () => {
  const m = { phase: "in", vermelhos: [1, 0] } as unknown as MatchView, detail = { timeline: [{ type: "red-card", side: "away" }, { type: "goal", side: "home" }] } as never;
  assert.deepEqual(redCards(m, detail), [1, 1]);
  assert.deepEqual(redCards({ ...m, phase: "pre" }), [0, 0]);
});

test("odd igual à mínima mostrada conta como boa", () => {
  assert.ok(reaches(1.21, 1 / 0.824) && !reaches(1.2, 1 / 0.824));
});
