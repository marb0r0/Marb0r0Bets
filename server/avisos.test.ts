import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import * as webpush from "web-push";
import { pushDayBet, pushKeys, pushLate, pushMultis, readDevice, register, runAlerts, unregister, type Device, type Message, type Sender, type Store } from "./avisos.ts";
import { DEFAULT_ALERTS, gameNews, newsFor, type WatchGame } from "../src/lib/avisos-regras.ts";
import { favoriteFrom } from "../src/lib/favoritos.ts";
import { resetDadosForTests } from "./dados.ts";

const memory = (): Store & { data: Map<string, string> } => { const data = new Map<string, string>(); return { data, get: async <T>(k: string) => (data.has(k) ? (JSON.parse(data.get(k)!) as T) : null), set: async (k, v) => { data.set(k, JSON.stringify(v)); } }; };
const client = () => { const ecdh = createECDH("prime256v1"); ecdh.generateKeys(); return { p256dh: ecdh.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") }; };
const body = (extra: object = {}) => ({ sub: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: client() }, favoritos: [favoriteFrom("Benfica", "por.1", { id: "1929", logo: null })], jogos: [], prefs: {}, ...extra });

test("só aceita os serviços de avisos dos navegadores", () => {
  assert.ok(readDevice(body(), 1));
  for (const endpoint of ["https://exemplo.pt/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.exemplo.pt/x", "https://fcm.googleapis.com:8443/x", "nada"]) assert.equal(readDevice(body({ sub: { endpoint, keys: client() } }), 1), null, endpoint);
  assert.equal(readDevice(body({ sub: { endpoint: "https://web.push.apple.com/x", keys: { p256dh: "curta", auth: "x" } } }), 1), null);
  assert.equal(readDevice(null, 1), null);
});
test("as chaves são sempre as mesmas e o aviso cifrado aceita-as", () => {
  const secret = "s".repeat(40), keys = pushKeys(secret)!;
  assert.deepEqual(pushKeys(secret), keys);
  assert.notDeepEqual(pushKeys("t".repeat(40)), keys);
  assert.equal(pushKeys("curto"), null);
  const details = webpush.generateRequestDetails({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: client() }, "olá", { vapidDetails: { subject: "https://marb0r0-bets.vercel.app", ...keys }, topic: "a".repeat(32) });
  assert.match(String(details.headers.Authorization), /^vapid t=/);
});

const game = (part: Partial<WatchGame> & { h?: number | null; a?: number | null } = {}): WatchGame => ({ id: "1", sport: "football", leagueId: "por.1", league: "Liga", start: "2026-12-27T20:00:00Z", phase: "in", when: "10'", home: { name: "Benfica", id: "1929", logo: null, score: part.h ?? 0 }, away: { name: "Braga", id: "2994", logo: null, score: part.a ?? 0 }, ...part });
const at = Date.parse("2026-12-27T20:30:00Z");
test("início uma vez, golo, golo anulado calado e fim", () => {
  const before = Date.parse("2026-12-27T19:50:00Z");
  const start = gameNews(undefined, game({ phase: "pre" }), before);
  assert.deepEqual(start.news.map((n) => n.kind), ["inicio"]);
  assert.equal(gameNews(start.seen, game({ phase: "pre" }), before + 60_000).news.length, 0);
  const goal = gameNews({ h: 0, a: 0, f: "in" }, game({ h: 1 }), at);
  assert.equal(goal.news[0].alert?.title, "Golo");
  assert.equal(gameNews(goal.seen, game({ h: 0 }), at).news.length, 0);
  assert.deepEqual(gameNews({ h: 1, a: 0, f: "in" }, game({ h: 2, phase: "post" }), at).news.map((n) => n.kind), ["fim", "marcador"]);
  assert.equal(gameNews(undefined, game({ h: 3 }), at).news.length, 0, "sem leitura anterior não se inventa um golo");
});
test("cada pessoa recebe só o que escolheu", () => {
  const news = gameNews({ h: 0, a: 0, f: "in" }, game({ h: 1 }), at).news, fav = favoriteFrom("Benfica", "por.1", { id: "1929", logo: null }), none = new Set<string>();
  const who = (prefs: object, favoritos = [fav], jogos: string[] = []) => newsFor({ prefs: { ...DEFAULT_ALERTS, ...prefs }, favoritos, jogos }, news, none).length;
  assert.equal(who({}), 1);
  assert.equal(who({ marcador: false }), 0);
  assert.equal(who({ semDesportos: ["football"] }), 0);
  assert.equal(who({ semEquipas: ["por:benfica"] }), 0);
  assert.equal(who({}, []), 0);
  assert.equal(who({}, [], ["1"]), 1);
  const nba = favoriteFrom("New York Knicks", "m-nba");
  const lead = gameNews({ h: 50, a: 51, f: "in" }, game({ sport: "basketball", leagueId: "m-nba", h: 53, a: 51, home: { name: "New York Knicks", logo: null, score: 53 } }), at).news, plain = gameNews({ h: 53, a: 51, f: "in" }, game({ sport: "basketball", leagueId: "m-nba", home: { name: "New York Knicks", logo: null, score: 55 }, away: { name: "Braga", logo: null, score: 51 } }), at).news;
  assert.equal(newsFor({ prefs: DEFAULT_ALERTS, favoritos: [nba], jogos: [] }, lead, none).length, 1);
  assert.equal(newsFor({ prefs: DEFAULT_ALERTS, favoritos: [nba], jogos: [] }, plain, none).length, 0);
});

test("uma tarde inteira: início, golo e fim chegam uma vez, sem jogos não se pergunta nada", async () => {
  resetDadosForTests();
  const saved = globalThis.fetch, kickoff = new Date(Date.now() + 10 * 60_000).toISOString();
  let phase = "pre", score = ["0", "0"], asked = 0;
  const fake = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("leagues/dropdown")) return Response.json({ leagues: [{ id: "715", slug: "por.1" }] });
    if (url.includes("/soccer/")) {
      asked += 1;
      return Response.json({ events: [{ id: "77", uid: "s:600~l:715~e:77", date: kickoff, status: { type: { state: phase, shortDetail: phase === "in" ? "23'" : "FT" } }, competitions: [{ competitors: [["home", "Benfica", "1929", score[0]], ["away", "Rio Ave", "3822", score[1]]].map(([homeAway, displayName, id, s]) => ({ homeAway, score: s, team: { id, displayName } })) }] }] });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  globalThis.fetch = fake;
  try {
    const store = memory(), sent: Array<Message & { to: string }> = [];
    const send: Sender = async (device, payload) => { sent.push({ ...(JSON.parse(payload) as Message), to: device.s.endpoint }); return device.s.endpoint.endsWith("morto") ? 410 : 201; };
    let now = Date.now();
    const turn = async (minutes: number) => { now += minutes * 60_000; sent.length = 0; return runAlerts({ now, store, fetcher: fake, send }); };
    assert.equal((await turn(1)).motivo, "ninguém registado");
    assert.equal(asked, 0);
    await register(readDevice(body(), now)!, store);
    await register(readDevice(body({ sub: { endpoint: "https://fcm.googleapis.com/fcm/send/fim", keys: client() }, prefs: { fim: true, marcador: false } }), now)!, store);
    await register({ ...(readDevice(body(), now) as Device), s: { endpoint: "https://fcm.googleapis.com/fcm/send/morto", keys: client() } }, store);
    const first = await turn(1);
    assert.equal(first.jogos, 1);
    assert.equal(sent.length, 3);
    assert.match(sent[0].body, /^Começa daqui a \d+ minutos?\. /);
    assert.match(sent[0].url, /^\/\?jogo=77&dia=/);
    assert.equal(Object.keys(JSON.parse(store.data.get("aparelhos")!)).length, 2, "um aparelho que já não existe sai da lista");
    await turn(1);
    assert.equal(sent.length, 0);
    phase = "in"; await turn(10);
    assert.equal(sent.length, 0);
    score = ["1", "0"]; await turn(1);
    assert.deepEqual(sent.map((m) => [m.title, m.body]), [["Benfica 1–0 Rio Ave", "Golo, Benfica (23')"]]);
    assert.equal((await runAlerts({ now: now + 5000, store, fetcher: fake, send })).motivo, "cedo");
    await turn(1);
    assert.equal(sent.length, 0);
    // Relógio parado: os golos do intervalo não chegam atrasados.
    score = ["3", "0"]; await turn(50);
    assert.equal(sent.length, 0);
    phase = "post"; await turn(1);
    assert.deepEqual(sent.map((m) => [m.to.split("/").pop(), m.title]), [["fim", "Benfica 3–0 Rio Ave"]]);
    asked = 0; await turn(1);
    assert.equal(asked, 0, "acabado o jogo, não se volta a perguntar");
    await unregister("https://fcm.googleapis.com/fcm/send/fim", store);
    assert.equal(Object.keys(JSON.parse(store.data.get("aparelhos")!)).length, 1);
  } finally { globalThis.fetch = saved; }
});

test("a aposta do dia avisa uma vez por aparelho e só até ao jogo começar", async () => {
  const store = memory(), sent: string[] = [], send: Sender = async (device, payload) => { sent.push(`${device.s.endpoint.slice(-3)} ${(JSON.parse(payload) as Message).title}`); return 201; };
  const now = Date.parse("2026-12-28T12:00:00Z"), bet = { day: "2026-12-28", matchId: "1", match: "Benfica – Braga", kickoff: "2026-12-28T20:00:00Z", market: "1", title: "Benfica vence", probability: 0.7, odds: 1.45, tier: "normais", casa: true, liga: "Liga Portugal", livro: "Betano" } as Parameters<typeof pushDayBet>[0];
  await register(readDevice(body(), now)!, store);
  await register(readDevice(body({ sub: { endpoint: "https://fcm.googleapis.com/fcm/send/nao", keys: client() }, prefs: { dia: false } }), now)!, store);
  assert.equal(await pushDayBet(bet, { now, store, send }), 1);
  assert.deepEqual(sent, ["abc ⭐ Aposta do dia: Benfica vence"]);
  assert.equal(await pushDayBet(bet, { now: now + 60_000, store, send }), 0);
  assert.equal(await pushDayBet({ ...bet!, day: "2026-12-29" }, { now: now + 9 * 3_600_000, store, send }), 0);
  assert.equal(await pushDayBet(null, { now, store, send }), 0);
});
test("o aviso de que só falta um jogo sai uma vez por aparelho e espera pelo fim do silêncio", async () => {
  const store = memory(), now = Date.parse("2026-12-28T07:00:00Z"), sent: string[] = [], send: Sender = async (_device, text) => { sent.push(text); return 201; };
  const leg = (n: number, more: object = {}) => ({ matchId: `${n}`, match: `Casa${n} – Fora${n}`, kickoff: "2026-12-28T20:00:00Z", market: "1X", title: `Casa${n} ou empate`, probability: 0.85, ...more });
  const multi = { id: "2026-12-28|1", day: "2026-12-28", em: "", pernas: [leg(1, { won: true, score: "1–0" }), leg(2)] };
  await register(readDevice(body({ prefs: { ...DEFAULT_ALERTS, silencio: [23, 8] } }), now)!, store);
  assert.equal(await pushMultis([multi], { now, store, send }), 0);
  assert.equal(await pushMultis([multi], { now: now + 2 * 3_600_000, store, send }), 1);
  assert.equal(await pushMultis([multi], { now: now + 3 * 3_600_000, store, send }), 0);
  assert.match(sent[0], /Múltipla 1: só falta um jogo/);
});

test("um resultado em falta avisa só o administrador, uma vez por jogo", async () => {
  const store = memory(), now = Date.parse("2026-12-30T18:30:00Z"), sent: string[] = [], send: Sender = async (device, text) => { sent.push(`${device.s.endpoint.slice(-3)} ${(JSON.parse(text) as Message).title}`); return 201; };
  const games = [{ matchId: "om-1", match: "Widad Temara – Raja Casablanca" }];
  await register(readDevice(body(), now)!, store);
  assert.equal(await pushLate(games, { now, store, send }), 0, "sem aparelho do administrador não se marca nada");
  const own = readDevice(body({ sub: { endpoint: "https://fcm.googleapis.com/fcm/send/dono", keys: client() } }), now)!;
  own.dono = true;
  await register(own, store);
  assert.equal(await pushLate(games, { now, store, send }), 1);
  assert.deepEqual(sent, ["ono Falta um resultado"]);
  assert.equal(await pushLate(games, { now: now + 60_000, store, send }), 0);
});
