import assert from "node:assert/strict";
import test from "node:test";
import { addOpenGames } from "../../server/open-games.ts";
import { accepts } from "../../server/telegram-inscritos.ts";
import { advance, EMPTY_FEED, HIGH_MAX_P, HIGH_MIN_P, isTip, liveGroupOf, TIP_GAP, type Feed, type LiveTip } from "./conversa.ts";
import { advanceSports } from "./conversa-outras.ts";
import { totalFromDraw, type Board, type MatchView } from "./football.ts";
import { bookWeight } from "./experiencia.ts";
import { parseOdd, sendsOdd, showsOdd } from "./odd-vivo.ts";
import type { LiveMeasure } from "./vivo-medida.ts";
import { parseAlerts } from "./avisos-regras.ts";
import { toggleAlert } from "./telegram-escolhas.ts";
import type { TelegramSubscriberPrefs } from "./telegram-alerts.ts";

const T0 = Date.parse("2026-12-27T20:30:00Z"), MIN = 60_000, good = { n: 900, previsto: 0.55, certo: 0.56 };
const game = (part: Partial<MatchView> = {}): MatchView => ({
  id: "1", leagueId: "por.1", league: "Liga Portugal", home: "Benfica", away: "Braga", kickoff: "2026-12-27T20:00:00Z", phase: "in", detail: "30'", homeScore: 0, awayScore: 0,
  homeXg: 1.8, awayXg: 1, homeTeam: null, awayTeam: null, odds: null, marketTotal: null, priorSource: "odds", modelSource: "historical-strength", historicalMatches: 30, formHome: "", formAway: "", markets: [], ...part,
}) as unknown as MatchView;
const measure: LiveMeasure = { em: "", jogos: {}, desportos: { football: Object.fromEntries(["golos+", "equipa+", "poucos+", "ambas+", "vence+"].map((g) => [`tudo|1|${g}`, good])) } };
const run = (feed: Feed, minutes: number, extra = {}) => advance(feed, { matches: [game({ detail: `${30 + minutes}'` })], now: T0 + minutes * MIN, ...extra });

test("odds altas: saem à parte das normais, só com tipos medidos e uma por jogo", () => {
  const none = run(run(EMPTY_FEED, 0), 1);
  assert.equal(none.apostas.some((t) => t.alta), false, "sem medição não há odds altas");
  let feed = run(EMPTY_FEED, 0, { measure });
  for (let minute = 1; minute < 35; minute++) feed = advance(feed, { matches: [game({ detail: `${Math.min(39, 30 + minute)}'` })], now: T0 + minute * MIN, measure });
  const high = feed.apostas.filter((t) => t.alta);
  assert.equal(high.length, 1);
  assert.ok(isTip(high[0]) && high[0].probability >= HIGH_MIN_P && high[0].probability <= HIGH_MAX_P && high[0].odds >= 1.65, String(high[0].odds));
  assert.match(liveGroupOf(high[0]), /\+$/);
  assert.ok(feed.apostas.some((t) => !t.alta));
});

const tip = (odds: number, alta = false) => ({ odds, matchId: "1", match: "Benfica – Braga", ligaId: "por.1", ...(alta ? { alta: true } : {}) }) as unknown as LiveTip;
test("cada pessoa escolhe a partir de que odd recebe", () => {
  assert.deepEqual([parseOdd("1.65"), parseOdd("1.5"), parseOdd("7"), parseOdd(undefined), parseAlerts({ oddVivo: 2 }).oddVivo, parseAlerts({}).oddVivo], [1.65, 1.65, 0, 0, 2, 0]);
  assert.deepEqual([showsOdd(0, tip(1.9, true)), showsOdd(1.5, tip(1.34)), showsOdd(1.5, tip(1.5, true))], [true, false, true]);
  assert.deepEqual([sendsOdd(0, tip(1.34)), sendsOdd(0, tip(1.9, true)), sendsOdd(1.75, tip(1.9, true)), sendsOdd(1.75, tip(1.6, true))], [true, false, true, false]);
  assert.deepEqual([accepts({ chatId: "1" }, tip(1.9, true)), accepts({ chatId: "1", odd: 1.5 }, tip(1.9, true)), accepts({ chatId: "1", odd: 1.5 }, tip(1.34))], [false, true, false]);
  const prefs = { chatId: "1", active: true, preMatch: true, live: true, minEv: 0, leagues: [], updatedAt: "" } as TelegramSubscriberPrefs;
  assert.equal(toggleAlert(prefs, "a:o:1.65", "x")?.odd, 1.65);
  assert.equal(toggleAlert(prefs, "a:o:0", "x")?.odd, 0);
});

test("um campeonato aberto mantém, durante o jogo, a previsão e as odds de golos de antes dele", () => {
  const open = { id: "om-gha-1-x", liga: "gha.1", inicio: "2026-12-27T15:00:00.000Z", casa: "Bechem", fora: "Medeama", formaCasa: "W", formaFora: "L", odds: [2, 2.9, 3.75], golos: [2.63, 1.44], casas: 5, xg: [1.2, 0.9], base: [100, 11, 11] } as unknown as Parameters<typeof addOpenGames>[1][number];
  const empty = { feedStatus: "empty", matches: [] } as unknown as Board, live = new Map([["om-gha-1-x", { fonte: "x", fase: "in" as const, detalhe: "HT", golos: [0, 1] as [number, number], inicio: open.inicio }]]);
  const [match] = addOpenGames(empty, [open], "20261227", Date.parse("2026-12-27T15:50:00Z"), live).matches;
  assert.equal(match.phase, "in");
  assert.equal(match.priorSource, "odds");
  assert.ok(match.homeXg + match.awayXg < 2.3, String(match.homeXg + match.awayXg));
  const [alone] = addOpenGames(empty, [{ ...open, odds: undefined, golos: undefined } as typeof open], "20261227", Date.parse("2026-12-27T15:50:00Z"), live).matches;
  assert.ok(Math.abs(alone.homeXg + alone.awayXg - 2.1) < 0.35, String(alone.homeXg + alone.awayXg));
});

test("quanto mais provável o empate, menos golos se esperam", () => {
  assert.ok(totalFromDraw({ home: 0.36, draw: 0.33, away: 0.31 }) < 2);
  assert.ok(totalFromDraw({ home: 0.4, draw: 0.22, away: 0.38 }) > 3);
  assert.equal(totalFromDraw({ home: 0.5, draw: 0.27, away: 0.23 }), totalFromDraw({ home: 0.23, draw: 0.27, away: 0.5 }));
});

test("o futebol passa à frente: na volta em que envia, as outras modalidades esperam", () => {
  const before = EMPTY_FEED, after = { ...EMPTY_FEED, apostas: [tip(1.34)] };
  const feed = advanceSports(after, { events: [], before, measure: null, now: T0 });
  assert.equal(feed.apostas.length, 1);
});

test("as apostas de futebol saem uma a uma, com intervalo entre elas", () => {
  const many = (minute: number) => Array.from({ length: 6 }, (_, i) => game({ id: String(i), home: `Casa ${i}`, detail: `${30 + minute}'` }));
  let feed: Feed = EMPTY_FEED;
  for (let minute = 0; minute <= 14; minute++) feed = advance(feed, { matches: many(minute), now: T0 + minute * MIN });
  const at = feed.apostas.map((t) => Date.parse(t.em));
  assert.equal(at.length, 3);
  assert.ok(at.slice(1).every((t, i) => t - at[i] >= TIP_GAP));
});

test("a casa só entra nas contas ao vivo depois de provar que acerta mais", () => {
  const rows = (n: number, house: number) => Array.from({ length: n }, (_, i) => ({ market: "Over 1,5", probability: 0.78, mercado: house, won: i % 20 < 13 }));
  assert.equal(bookWeight(rows(40, 0.65)), 0, "poucas apostas");
  assert.equal(bookWeight(rows(400, 0.65)), 0.5);
  assert.equal(bookWeight(rows(400, 0.85)), 0);
});

test("ao vivo saem apostas com odd de 1,65 para cima, alternadas com as habituais", () => {
  const all: LiveMeasure = { em: "", jogos: {}, desportos: { football: Object.fromEntries(["1", "2", "3"].flatMap((at) => ["golos+", "equipa+", "poucos+", "ambas+", "vence+"].map((g) => [`tudo|${at}|${g}`, good]))) } };
  const many = (minute: number) => Array.from({ length: 10 }, (_, i) => game({ id: String(i), home: `Casa ${i}`, detail: `${18 + minute}'` }));
  let feed: Feed = EMPTY_FEED;
  for (let minute = 0; minute <= 44; minute++) feed = advance(feed, { matches: many(minute), now: T0 + minute * MIN, measure: all });
  const high = feed.apostas.filter((t) => t.alta), usual = feed.apostas.filter((t) => !t.alta);
  assert.ok(high.length >= 2 && usual.length >= 2, `${high.length} altas, ${usual.length} habituais`);
  assert.ok(high.every((t) => t.odds >= 1.65 && t.odds * t.probability >= 0.99));
  assert.ok(high.every((t) => showsOdd(1.65, t)) && usual.every((t) => !showsOdd(1.65, t)));
});

test("um tipo em pausa não se envia, mas continua a ser testado sem limites por hora", () => {
  const many = (minute: number) => Array.from({ length: 12 }, (_, i) => game({ id: String(i), home: `Casa ${i}`, detail: `${30 + minute}'` }));
  let real: Feed = EMPTY_FEED, test: Feed = EMPTY_FEED;
  for (let minute = 0; minute <= 6; minute++) {
    const turn = { matches: many(minute), now: T0 + minute * MIN };
    real = advance(real, { ...turn, tipos: (g) => g !== "golos" });
    test = advance(test, { ...turn, tipos: (g) => g === "golos", teste: true });
  }
  assert.ok(real.apostas.length > 0 && real.apostas.every((t) => liveGroupOf(t) !== "golos"));
  assert.ok(test.apostas.length > 5 && test.apostas.every((t) => liveGroupOf(t) === "golos"));
});
test("os campeonatos pequenos em pausa não se enviam, mas são testados mesmo durante a prova", () => {
  const small = (minute: number) => ({ matches: [game({ id: "om-gha-1-x", leagueId: "gha.1", detail: `${minute}'` })], experience: { cut: () => 0, casa: 0, trial: true } as never });
  const off = new Set(["pequenos"]), sent = (group: string, little = false) => !off.has(group) && !(little && off.has("pequenos")), secret = (group: string, little = false) => off.has(group) || (little && off.has("pequenos"));
  assert.equal(run(run(EMPTY_FEED, 0, { ...small(30), tipos: sent }), 1, { ...small(31), tipos: sent }).apostas.length, 0);
  assert.ok(run(run(EMPTY_FEED, 0, { ...small(30), tipos: secret, teste: true }), 1, { ...small(31), tipos: secret, teste: true }).apostas.length > 0);
  const known = { matches: [game()], tipos: secret, teste: true };
  assert.equal(run(run(EMPTY_FEED, 0, known), 1, known).apostas.length, 0, "os outros campeonatos não entram neste teste");
});
