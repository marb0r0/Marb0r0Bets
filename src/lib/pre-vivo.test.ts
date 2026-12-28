import assert from "node:assert/strict";
import test from "node:test";
import type { FeedEvent } from "./conversa.ts";
import type { MatchView } from "./football.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { followPre, onlyPre, preCards, preKey, prePicks, preSlipId, type PrePick } from "./pre-vivo.ts";

const T0 = Date.parse("2026-12-28T19:00:00Z"), MIN = 60_000, at = (m: number) => new Date(T0 + m * MIN).toISOString();
const pick = (matchId: string, title: string, more: Partial<PrePick> = {}): PrePick => ({ day: "2026-12-28", tier: "normais", matchId, match: "Benfica – Braga", kickoff: at(40), market: "Over 1,5", title, probability: 0.7, odds: 1.43, ...more });
const none = { matches: new Map<string, MatchView>(), events: [] as MultiSportEvent[] };

test("entram na conversa na hora anterior ao jogo, uma só vez e sem partir um jogo em dois cartões", () => {
  const picks = [...Array.from({ length: 6 }, (_, i) => pick("1", `A${i}`)), ...Array.from({ length: 5 }, (_, i) => pick("2", `B${i}`, { kickoff: at(50) })), pick("3", "Longe", { kickoff: at(90) }), pick("4", "Já começou", { kickoff: at(-1) })];
  const cards = preCards([], picks, T0);
  assert.deepEqual(cards.map((c) => c.escolhas.length), [6, 5]);
  assert.notEqual(cards[0].id, cards[1].id);
  assert.ok(cards.every((c) => c.pre));
  assert.equal(preCards(cards, picks, T0 + 5 * MIN).length, 0, "espera 25 minutos");
  assert.deepEqual(preCards(cards, picks, T0 + 31 * MIN).flatMap((c) => c.escolhas.map((p) => p.title)), ["Longe"]);
});

test("junta futebol, outras modalidades e jogadores, sem repetir a mesma aposta", () => {
  const nhl = { ...pick("8", "Ana faz 2 ou mais remates"), fonte: "nhl", estat: "remates", meta: 2, lado: "mais", quem: "7", liga: "NHL", porque: "" } as never;
  const all = prePicks({ futebol: [pick("1", "Mais de 1,5 golos"), pick("1", "Mais de 1,5 golos", { tier: "cautelosas" }), pick("1", "Certa", { won: true })], outras: [{ ...pick("5", "Lakers vence"), sport: "basketball", selection: "Lakers" } as never], especiais: [nhl, { ...(nhl as object), title: "Outra", fora: true } as never] }, none);
  assert.deepEqual(all.map((p) => [p.title, p.sport ?? "football"]), [["Mais de 1,5 golos", "football"], ["Lakers vence", "basketball"], ["Ana faz 2 ou mais remates", "hockey"]]);
  assert.deepEqual(all.map(preSlipId), ["1:pre:Over 1,5", "ms:5:Lakers", "8:esp:Over 1,5"]);
});

test("o cartão diz como acabou e o resultado só se anuncia uma vez", () => {
  const [card] = preCards([], [pick("1", "Mais de 1,5 golos"), pick("2", "Menos", { market: "Under 1,5" }), pick("3", "Jogador", { esp: true }), pick("4", "Vólei", { sport: "volleyball" })], T0);
  const end = { id: "1", phase: "post", homeScore: 2, awayScore: 1, detail: "FT" } as MatchView, now = T0 + 180 * MIN, world = { ...none, matches: new Map([["1", end], ["2", { ...end, id: "2" }]]) };
  const whistle: FeedEvent = { id: "z:2", em: at(170), tipo: "fim", jogo: "2", equipa: "", texto: "Fim do jogo", minuto: "Fim", ao: [2, 1] };
  const next = followPre([card, whistle], { ...world, saved: [pick("4", "Vólei", { won: true, score: "3–0" }), { ...pick("3", "Jogador"), nula: true }], now });
  const own = next[0].tipo === "antes" ? next[0].escolhas : [];
  assert.deepEqual(own.map((p) => p.won ?? null), [true, false, null, true]);
  assert.equal(own[2].nula, true);
  const told = next.filter((e) => e.tipo === "feitos");
  assert.equal(told.length, 1);
  assert.deepEqual(told[0].escolhas.map(preKey), ["1|Mais de 1,5 golos", "4|Vólei"], "o jogo 2 já teve o cartão do fim");
  assert.equal(followPre(next, { ...world, saved: [], now }).filter((e) => e.tipo === "feitos").length, 1);
  // Os cartões de antes desta mudança não anunciam nada.
  const { pre: _pre, ...old } = card;
  assert.equal(followPre([old], { ...world, saved: [], now }).length, 1);
  assert.equal(onlyPre(next, (p) => p.won === true)[0].tipo, "antes");
  assert.equal(onlyPre(next, () => false).length, 0);
});

test("um jogo já começado ou adiado não entra, um substituto de última hora não espera e o registo corrige o que não contava", () => {
  const game = (more: Partial<MatchView>) => ({ ...none, matches: new Map([["1", { id: "1", phase: "pre", detail: "20:00", homeScore: null, awayScore: null, home: "Benfica", away: "Braga", ...more } as MatchView]]) });
  const list = (more: Partial<MatchView>) => prePicks({ futebol: [pick("1", "Mais de 1,5 golos")], outras: [], especiais: [] }, game(more)).length;
  assert.deepEqual([list({}), list({ phase: "in" }), list({ detail: "Postponed" })], [1, 0, 0]);
  const cards = preCards([], [pick("1", "A")], T0), late = pick("1", "Substituto", { kickoff: at(30) });
  assert.deepEqual(preCards(cards, [late, pick("2", "Com tempo", { kickoff: at(60) })], T0 + 10 * MIN).flatMap((c) => c.escolhas.map((p) => p.title)), ["Substituto"]);
  const extra = followPre(cards, { ...game({ phase: "post", detail: "AET", homeScore: 2, awayScore: 1 }), saved: [], now: T0 }), first = extra[0].tipo === "antes" ? extra[0].escolhas[0] : null;
  assert.equal(first?.nula, true);
  const fixed = followPre(extra, { ...none, saved: [pick("1", "A", { won: false, score: "1–1" })], now: T0 })[0], last = fixed.tipo === "antes" ? fixed.escolhas[0] : null;
  assert.deepEqual([last?.won, last?.nula], [false, undefined]);
});
