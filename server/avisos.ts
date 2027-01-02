/**
 * Avisos com a app fechada (Web Push), sem base de dados e sem custos.
 *
 * Os aparelhos registados ficam na cache do Vercel e voltam a registar-se sempre que a app abre: se a cache os perder,
 * basta abrir a app. Um relógio de fora chama `runAlerts` de minuto a minuto; quando não há jogos seguidos não se
 * pergunta nada a ninguém.
 */
import type { DayBet } from "../src/lib/aposta-dia.ts";
import { stoppedAgents, type AgentFile } from "../src/lib/agentes-aprender.ts";
import { lisbonTime } from "../src/lib/hora.ts";
import { isOpenLeg, multiName, type Multi } from "../src/lib/multiplas.ts";
import { outText, SPECIAL_SPORT, type SpecialPick } from "../src/lib/especiais.ts";
import { sendsOdd } from "../src/lib/odd-vivo.ts";
import { apiSportsDay, type ApiSport } from "./api-sports.ts";
import { apiFootballKey } from "./env.ts";
import { createECDH, createHash, hkdfSync } from "node:crypto";
import * as webpush from "web-push";
import { worldEvent } from "../src/lib/basquete-mundo.ts";
import { isExtraTime, type OwnBet } from "../src/lib/aposta-agora.ts";
import { betNews, isQuiet, follows, gameNews, newsFor, parseAlerts, watchEvent, type AlertPrefs, type GameNews, type Seen, type WatchGame } from "../src/lib/avisos-regras.ts";
import type { LiveTip } from "../src/lib/conversa.ts";
import { parseFavorites, type Favorite } from "../src/lib/favoritos.ts";
import { COMPETITIONS, espnLeagueSlugs, footballDateKey, type EspnEvent } from "../src/lib/football.ts";
import { groupOfLeague, leaguesOnDay } from "../src/lib/ligas-modalidades.ts";
import { scoreText, scoreUrl } from "../src/lib/marcador.ts";
import { loadMultiSportEventsForDateStr } from "../src/lib/multi-sport.ts";
import { OPEN_COMPETITIONS } from "../src/lib/open-leagues.ts";
import { pt } from "../src/pt/texto.ts";
import { worldDay } from "./basquete-mundo.ts";
import { loadSportPicks } from "./dados.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";
import { openDay, openEvent } from "./open-games.ts";

export type { Store };
export type Device = { s: { endpoint: string; keys: { p256dh: string; auth: string } }; prefs: AlertPrefs; favoritos: Favorite[]; jogos: string[]; apostas?: OwnBet[]; em: number; /** Aparelho do administrador: recebe também os avisos sobre a própria app. */ dono?: true };
type Row = WatchGame & { /** Onde se lê o marcador: `f|liga|dia`, `m|prova|dia`, `b|dia` ou `a|dia`. */ fonte: string };
type Agenda = { em: number; versao: string; jogos: Row[]; escolhas: string[] };
type State = { em: number; jogos: Record<string, Seen> };

const MAX_DEVICES = 200, STALE_AGENDA = 3 * 3_600_000, GAP = 40 * 60_000, MIN_INTERVAL = 40_000;
export const defaultStore = (): Store => sharedStore("avisos-v1");

/** As chaves saem do segredo das sessões: não há mais nada para configurar nem para guardar. */
export function pushKeys(secret = process.env.APP_SESSION_SECRET ?? ""): { publicKey: string; privateKey: string } | null {
  if (secret.length < 32) return null;
  for (let turn = 0; turn < 8; turn++) {
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(Buffer.from(hkdfSync("sha256", secret, "marb0r0bets", `avisos-vapid-${turn}`, 32)));
      return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey: ecdh.getPrivateKey().toString("base64url").padStart(43, "A") };
    } catch { /* fora do intervalo da curva: tenta o seguinte */ }
  }
  return null;
}

/** Só os serviços de avisos dos navegadores: um endereço qualquer punha o servidor a chamar quem não deve. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;
export function readDevice(body: Record<string, unknown> | null, now: number): Device | null {
  const sub = body?.sub as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined, endpoint = sub?.endpoint, p256dh = sub?.keys?.p256dh, auth = sub?.keys?.auth;
  if (typeof endpoint !== "string" || endpoint.length > 1000 || typeof p256dh !== "string" || !/^[\w-]{80,100}=*$/.test(p256dh) || typeof auth !== "string" || !/^[\w-]{20,30}=*$/.test(auth)) return null;
  try { const url = new URL(endpoint); if (url.protocol !== "https:" || url.port || !PUSH_HOSTS.test(url.hostname)) return null; } catch { return null; }
  const favoritos = parseFavorites(JSON.stringify(Array.isArray(body?.favoritos) ? body.favoritos : [])).map(({ name, slug, country, id, match }): Favorite =>
    ({ name: name.slice(0, 80), slug: slug.slice(0, 80), country: country.slice(0, 40), ...(typeof id === "string" ? { id: id.slice(0, 20) } : {}), ...(match && typeof match.id === "string" ? { match: { id: match.id.slice(0, 80), kickoff: String(match.kickoff).slice(0, 30) } } : {}) }));
  const jogos = Array.isArray(body?.jogos) ? body.jogos.filter((j): j is string => typeof j === "string" && j.length <= 80).slice(0, 60) : [];
  const apostas = (Array.isArray(body?.apostas) ? body.apostas : []).flatMap((raw): OwnBet[] => {
    const b = raw as Partial<Record<keyof OwnBet, unknown>> | null, ok = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
    return b && ok(b.jogo, 80) && ok(b.mercado, 160) && typeof b.selecao === "string" && b.selecao.length <= 200 && ok(b.titulo, 200) && ok(b.desporto, 30) ? [{ jogo: b.jogo, mercado: b.mercado, selecao: b.selecao, titulo: b.titulo, desporto: b.desporto as OwnBet["desporto"] }] : [];
  }).slice(0, 60);
  return { s: { endpoint, keys: { p256dh, auth } }, prefs: parseAlerts(body?.prefs), favoritos, jogos, apostas, em: now };
}
export const deviceId = (endpoint: string): string => createHash("sha256").update(endpoint).digest("hex").slice(0, 24);

type Registry = Record<string, Device>;
const readRegistry = async (store: Store): Promise<Registry> => (await store.get<Registry>("aparelhos")) ?? {};
const saveRegistry = (store: Store, registry: Registry) => store.set("aparelhos", registry, 60 * DAY);
export async function register(device: Device, store = defaultStore()): Promise<number> {
  const registry = await readRegistry(store);
  registry[deviceId(device.s.endpoint)] = device;
  const kept = Object.entries(registry).filter(([, d]) => device.em - d.em < 45 * DAY * 1000).sort((a, b) => b[1].em - a[1].em).slice(0, MAX_DEVICES);
  await saveRegistry(store, Object.fromEntries(kept));
  return kept.length;
}
export async function unregister(endpoint: string, store = defaultStore()): Promise<void> {
  const registry = await readRegistry(store), id = deviceId(endpoint);
  if (!registry[id]) return;
  delete registry[id];
  await saveRegistry(store, registry);
}
/** Quando passou o relógio pela última vez. */
export const lastPass = async (store = defaultStore()): Promise<number> => (await store.get<State>("estado"))?.em ?? 0;

const dash = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
const NAMES = new Map([...COMPETITIONS.map((c) => [c.id, c.name] as const), ...OPEN_COMPETITIONS.map((c) => [c.id, c.name] as const)]);
/** Jogo de futebol da ESPN, sem as contas dos prognósticos. */
export function footballRow(event: EspnEvent, leagueId: string, fonte: string): Row | null {
  const comp = event.competitions?.[0], type = event.status?.type ?? comp?.status?.type, home = comp?.competitors?.find((c) => c.homeAway === "home"), away = comp?.competitors?.find((c) => c.homeAway === "away");
  if (!event.id || !event.date || !home?.team?.displayName || !away?.team?.displayName) return null;
  if (/postpon|cancel|abandon|suspend/i.test(type?.name ?? "")) return null;
  const phase = type?.state === "in" ? "in" : type?.state === "post" ? "post" : "pre";
  const side = (c: typeof home) => ({ name: c.team!.displayName!, ...(c.team!.id ? { id: String(c.team!.id) } : {}), logo: typeof c.team!.logo === "string" ? c.team!.logo : null, score: phase === "pre" || c.score === undefined || c.score === "" ? null : Number(c.score) });
  return { id: String(event.id), sport: "football", leagueId, league: NAMES.get(leagueId) ?? leagueId, start: event.date, phase, when: phase === "in" ? type?.shortDetail ?? type?.detail ?? "" : "", home: side(home), away: side(away), ...(phase === "in" ? { vermelhos: [home, away].map((c) => (comp?.details ?? []).filter((d) => d.redCard === true && d.team?.id !== undefined && String(d.team.id) === String(c.team?.id)).length) as [number, number] } : {}), ...(isExtraTime(type?.shortDetail ?? type?.detail ?? "") ? { extra: true } : {}), fonte };
}
const espn = async (league: string, day: string, fetcher: typeof fetch): Promise<EspnEvent[]> => {
  const response = await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${league}/scoreboard?dates=${day}${league === "all" ? "&limit=900" : ""}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return ((await response.json()) as { events?: EspnEvent[] }).events ?? [];
};

/** Os jogos de uma fonte, com o marcador de agora. `null` quando ela não respondeu. */
async function readSource(fonte: string, fetcher: typeof fetch, now: number): Promise<Row[] | null> {
  const [kind, a, b] = fonte.split("|");
  try {
    if (kind === "f") {
      const slugs = a === "all" ? await espnLeagueSlugs() : null;
      return (await espn(a, b, fetcher)).flatMap((event) => {
        const league = slugs ? slugs.get(/~l:(\d+)/.exec(event.uid ?? "")?.[1] ?? "") : a;
        const row = league && NAMES.has(league) ? footballRow(event, league, `f|${league}|${b}`) : null;
        return row ? [row] : [];
      });
    }
    if (kind === "a") {
      const { games, live } = await openDay(a, now);
      return games.flatMap((game) => { const { league, event } = openEvent(game, now, live.get(game.id)), row = footballRow(event, league, fonte); return row ? [row] : []; });
    }
    if (kind === "h") {
      const reply = await apiSportsDay(a as ApiSport, dash(b), apiFootballKey(), { fetcher, now });
      return "events" in reply ? reply.events.map((event) => ({ ...watchEvent(event, event.phase === "in" ? event.detail : ""), fonte })) : null;
    }
    const events = kind === "b" ? ((await worldDay(dash(a), fetcher, now)) ?? []).map(worldEvent) : await loadMultiSportEventsForDateStr(dash(b), true, new Set([a]));
    return events.map((event) => ({ ...watchEvent(event, event.phase === "in" ? event.detail : ""), fonte }));
  } catch { return null; }
}

/** Junta os jogos de hoje que alguém segue. Custa mais pedidos, por isso só se refaz de três em três horas ou quando alguém muda as escolhas. */
async function buildAgenda(devices: Device[], versao: string, now: number, fetcher: typeof fetch): Promise<Agenda> {
  const today = footballDateKey(0), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), days = hour < 9 ? [footballDateKey(-1), today] : [today];
  const picks = (await loadSportPicks().catch(() => null))?.escolhas.filter((p) => p.won === undefined && Math.abs(Date.parse(p.kickoff) - now) < 30 * 3_600_000) ?? [];
  const escolhas = devices.some((d) => d.prefs.escolhas) ? [...new Set(picks.map((p) => p.matchId))] : [];
  const favorites = devices.flatMap((d) => d.favoritos), slips = devices.some((d) => d.jogos.length || d.apostas?.length), groups = new Set(favorites.filter((f) => f.country.startsWith("m-")).map((f) => f.country.slice(2)));
  const pickSports = new Set(escolhas.length ? picks.map((p) => p.sport) : []);
  const sources = days.flatMap((day) => {
    const football = slips || favorites.some((f) => !f.country.startsWith("m-"));
    const leagues = leaguesOnDay(dash(day)).filter((l) => slips || pickSports.has(l.sport) || groups.has(groupOfLeague(l.slug)));
    return [...(football ? [`f|all|${day}`, `a|${day}`] : []), ...leagues.map((l) => `m|${l.name}|${day}`), ...(["handball", "volleyball"] as const).filter((s) => slips || groups.has(s) || pickSports.has(s)).map((s) => `h|${s}|${day}`), ...(slips || groups.has("mundo") || escolhas.some((id) => id.startsWith("bm-")) ? [`b|${day}`] : [])];
  });
  const lists = await Promise.all(sources.map((s) => readSource(s, fetcher, now))), chosen = new Set(escolhas), rows = new Map<string, Row>();
  for (const row of lists.flatMap((l) => l ?? [])) if (row.phase !== "post" && devices.some((d) => follows(d, row, chosen) || (d.prefs.aposta && d.apostas?.some((b) => b.jogo === row.id)))) rows.set(row.id, row);
  // Se nada respondeu, volta-se a tentar daqui a pouco.
  const failed = lists.length > 0 && lists.every((l) => l === null);
  return { em: failed ? now - STALE_AGENDA + 5 * 60_000 : now, versao, jogos: [...rows.values()], escolhas };
}

export type Message = { title: string; body: string; tag: string; url: string; icon: string | null; /** Para o histórico no aparelho: o que foi e de que desporto. */ tipo?: GameNews["kind"]; desporto?: string };
export const messageOf = (item: GameNews): Message => ({ ...textOf(item), tipo: item.kind, desporto: item.game.sport });
function textOf({ game, kind, alert }: GameNews): Message {
  const tag = (kind === "aposta" || kind === "vermelho") && alert ? alert.id.slice(0, 180) : `marcador-${game.sport}-${game.id}`, url = scoreUrl({ sport: game.sport, matchId: game.id, start: game.start });
  if (kind === "inicio" || !alert) {
    const minutes = Math.max(1, Math.ceil((Date.parse(game.start) - Date.now()) / 60_000));
    return { title: pt(`${game.home.name} – ${game.away.name}`), body: pt(`Começa daqui a ${minutes} ${minutes === 1 ? "minuto" : "minutos"}. ${game.league}`), tag, url, icon: game.home.logo };
  }
  const text = scoreText({ ...alert, when: pt(alert.when) });
  return { title: pt(text.title), body: pt(text.body), tag, url, icon: alert.aposta ? null : alert[alert.side].logo };
}

export type Sender = (device: Device, payload: string, options: { ttl: number; topic: string }) => Promise<number>;
const sendPush: Sender = async (device, payload, { ttl, topic }) => {
  const keys = pushKeys();
  if (!keys) return 0;
  try {
    const { statusCode } = await webpush.sendNotification(device.s, payload, { TTL: ttl, urgency: "high", topic, timeout: 8000, vapidDetails: { subject: "https://marb0r0-bets.vercel.app", ...keys } });
    return statusCode;
  } catch (error) { return (error as { statusCode?: number }).statusCode ?? 0; }
};
const topicOf = (tag: string) => createHash("sha256").update(tag).digest("base64url").slice(0, 32);
export const sendTest = (device: Device, send: Sender = sendPush): Promise<number> =>
  send(device, JSON.stringify({ title: "Alertas ligados", body: "É assim que te vamos avisar, mesmo com a app fechada.", tag: "teste", url: "/", icon: null } satisfies Message), { ttl: 300, topic: "teste" });

export type RunReport = { ok: true; aparelhos: number; jogos: number; lidos: number; enviados: number; motivo?: string };
export async function runAlerts(options: { now?: number; store?: Store; fetcher?: typeof fetch; send?: Sender } = {}): Promise<RunReport> {
  const now = options.now ?? Date.now(), store = options.store ?? defaultStore(), fetcher = options.fetcher ?? fetch, send = options.send ?? sendPush;
  const report = (part: Partial<RunReport>): RunReport => ({ ok: true, aparelhos: 0, jogos: 0, lidos: 0, enviados: 0, ...part });
  const state = (await store.get<State>("estado")) ?? { em: 0, jogos: {} };
  if (now - state.em < MIN_INTERVAL) return report({ motivo: "cedo" });
  // Marca já a passagem: duas chamadas ao mesmo tempo não avisam a dobrar.
  const gap = now - state.em;
  await store.set("estado", { ...state, em: now }, 3 * DAY);
  const registry = await readRegistry(store), devices = Object.values(registry);
  if (!devices.length) return report({ motivo: "ninguém registado" });

  const versao = createHash("sha256").update(JSON.stringify([footballDateKey(0), Object.entries(registry).map(([id, d]) => [id, d.prefs.escolhas, d.prefs.semDesportos, d.prefs.semEquipas, d.favoritos, d.jogos, d.apostas?.map((b) => b.jogo)]).sort()])).digest("hex").slice(0, 16);
  let agenda = await store.get<Agenda>("agenda");
  if (!agenda || agenda.versao !== versao || now - agenda.em > STALE_AGENDA) {
    const open = (agenda?.jogos ?? []).filter((g) => state.jogos[g.id]?.f === "in");
    agenda = await buildAgenda(devices, versao, now, fetcher);
    // Um jogo a decorrer não se perde por a lista do dia ter falhado ou por ter passado da meia-noite.
    const known = new Set(agenda.jogos.map((g) => g.id));
    agenda.jogos.push(...open.filter((g) => !known.has(g.id)));
    await store.set("agenda", agenda, DAY);
  }
  const due = agenda.jogos.filter((g) => { const left = Date.parse(g.start) - now; return left <= 16 * 60_000 && left > -8 * 3_600_000 && state.jogos[g.id]?.f !== "post"; });
  if (!due.length) return report({ aparelhos: devices.length, jogos: agenda.jogos.length });

  const byId = new Map(due.map((g) => [g.id, g])), begun = (g: Row) => Date.parse(g.start) <= now + 60_000;
  const lists = await Promise.all([...new Set(due.filter(begun).map((g) => g.fonte))].map((s) => readSource(s, fetcher, now)));
  const fresh = [...lists.flatMap((l) => l ?? []).filter((g) => byId.has(g.id)), ...due.filter((g) => !begun(g))];
  // Depois de uma paragem longa o marcador antigo já não serve: recomeça sem avisar do que se passou entretanto.
  const news: GameNews[] = [], read: Array<{ game: Row; before: Seen | undefined }> = [], jogos: State["jogos"] = Object.fromEntries(Object.entries(state.jogos).filter(([id]) => byId.has(id) || state.jogos[id].f === "post"));
  for (const game of fresh) {
    const own = state.jogos[game.id], result = gameNews(gap > GAP && own ? { ...own, h: null, a: null, f: "pre" } : own, game, now);
    jogos[game.id] = result.seen;
    // Uma aposta decidida interessa mesmo que o relógio tenha estado parado.
    read.push({ game, before: own });
    news.push(...result.news.filter((n) => gap <= GAP || n.kind === "inicio"));
  }
  const kept = Object.fromEntries(Object.entries(jogos).slice(-400));
  await store.set("estado", { em: now, jogos: kept }, 3 * DAY);

  const picks = new Set(agenda.escolhas);
  const mail = Object.entries(registry).flatMap(([id, device]) => [...newsFor(device, news, picks), ...(device.prefs.aposta && device.apostas?.length ? read.flatMap(({ game, before }) => betNews(device.apostas!, before, game)) : [])].map((item) => ({ id, device, message: messageOf(item), kind: item.kind }))).filter(({ device }) => !isQuiet(device.prefs, now));
  let sent = 0;
  const gone = new Set<string>();
  for (let at = 0; at < mail.length; at += 20) await Promise.all(mail.slice(at, at + 20).map(async ({ id, device, message, kind }) => {
    const status = await send(device, JSON.stringify(message), { ttl: kind === "fim" || kind === "aposta" ? 3600 : 600, topic: topicOf(message.tag) });
    if (status >= 200 && status < 300) sent++;
    if (status === 404 || status === 410) gone.add(id);
  }));
  if (gone.size) { const latest = await readRegistry(store); for (const id of gone) delete latest[id]; await saveRegistry(store, latest); }
  return report({ aparelhos: devices.length, jogos: agenda.jogos.length, lidos: fresh.length, enviados: sent });
}

/** Avisa de uma aposta ao vivo acabada de enviar. Vale poucos minutos: depois disso a odd já é outra. */
export async function pushTips(tips: readonly LiveTip[], options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> {
  const now = options.now ?? Date.now(), store = options.store ?? defaultStore(), send = options.send ?? sendPush;
  if (!tips.length) return 0;
  const registry = await readRegistry(store), open = Object.entries(registry).filter(([, d]) => d.prefs.vivo !== false && !isQuiet(d.prefs, now)), gone = new Set<string>();
  let sent = 0;
  const mail = tips.flatMap((tip) => open.filter(([, d]) => !d.prefs.semDesportos.includes(tip.sport ?? "football") && sendsOdd(d.prefs.oddVivo, tip)).map(([id, device]) => ({ id, device, message: tipMessage(tip) })));
  for (let at = 0; at < mail.length; at += 20) await Promise.all(mail.slice(at, at + 20).map(async ({ id, device, message }) => {
    const status = await send(device, JSON.stringify(message), { ttl: 300, topic: topicOf(message.tag) });
    if (status >= 200 && status < 300) sent++;
    if (status === 404 || status === 410) gone.add(id);
  }));
  if (gone.size) { const latest = await readRegistry(store); for (const id of gone) delete latest[id]; await saveRegistry(store, latest); }
  return sent;
}
/** Avisa da aposta do dia uma vez por aparelho, sem incomodar nas horas de silêncio e só até o jogo começar. */
export async function pushDayBet(bet: DayBet | null, options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> {
  const now = options.now ?? Date.now(), store = options.store ?? defaultStore(), send = options.send ?? sendPush;
  if (!bet || bet.won !== undefined || Date.parse(bet.kickoff) <= now) return 0;
  const told = (await store.get<{ dia: string; ids: string[] }>("aposta-dia").catch(() => null)) ?? { dia: "", ids: [] }, done = new Set(told.dia === bet.day ? told.ids : []);
  const registry = await readRegistry(store), due = Object.entries(registry).filter(([id, d]) => !done.has(id) && d.prefs.dia !== false && !d.prefs.semDesportos.includes("football") && !isQuiet(d.prefs, now));
  if (!due.length) return 0;
  // Marca antes de enviar: duas passagens ao mesmo tempo não avisam a dobrar.
  await store.set("aposta-dia", { dia: bet.day, ids: [...done, ...due.map(([id]) => id)] }, 2 * DAY);
  const message = JSON.stringify(dayBetMessage(bet)), results = await Promise.all(due.map(([, device]) => send(device, message, { ttl: 4 * 3600, topic: topicOf(`dia-${bet.day}`) })));
  return results.filter((status) => status >= 200 && status < 300).length;
}
async function pushAll(message: Message, wanted: (device: Device) => boolean, ttl: number, options: { store?: Store; send?: Sender }): Promise<number> {
  const send = options.send ?? sendPush, open = Object.values(await readRegistry(options.store ?? defaultStore())).filter(wanted);
  const results = await Promise.all(open.map((device) => send(device, JSON.stringify(message), { ttl, topic: topicOf(message.tag) }).catch(() => 0)));
  return results.filter((status) => status >= 200 && status < 300).length;
}
/** Uma mensagem do administrador, no telemóvel de quem tem os avisos ligados. O aparelho dele não a recebe. */
export const pushOwnerMessage = (texto: string, id: string, options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> =>
  pushAll({ title: "Marb0r0Bets", body: texto.length > 160 ? `${texto.slice(0, 157).trimEnd()}…` : texto, tag: `mensagem-${id}`, url: "/?pagina=vivo", icon: null }, (d) => !d.dono && !isQuiet(d.prefs, options.now ?? Date.now()), 6 * 3600, options);
/** O envio automático esteve parado: só o administrador precisa de saber. */
export const pushClockBack = (minutes: number, options: { store?: Store; send?: Sender } = {}): Promise<number> =>
  pushAll({ title: "Envio automático", body: `Esteve parado ${minutes >= 120 ? `${Math.round(minutes / 60)} horas` : `${minutes} minutos`}. Já voltou a funcionar.`, tag: "relogio", url: "/?pagina=vivo", icon: null }, (d) => d.dono === true, 6 * 3600, options);
/** Alguém entrou como administrador, ou foi bloqueado a tentar. Chega a qualquer hora: se não foi o dono, tem de o saber já. */
export const pushAdminEntry = (what: "entrou" | "bloqueado", from: { aparelho: string; pais: string }, options: { store?: Store; send?: Sender } = {}): Promise<number> => {
  const where = [from.aparelho, from.pais && new Intl.DisplayNames(["pt-PT"], { type: "region" }).of(from.pais)].filter(Boolean).join(", ");
  return pushAll({ title: what === "entrou" ? "Entraram como administrador" : "Tentaram entrar como administrador", body: what === "entrou" ? `${where}. Se não foste tu, termina a sessão em Administração e muda a palavra-passe.` : `${where}. Erraram 5 vezes e ficaram bloqueados 15 minutos.`, tag: `admin-${what}-${Date.now()}`, url: "/?pagina=admin", icon: null }, (d) => d.dono === true, 24 * 3600, options);
};
/** Alguém criou conta e está à espera de aprovação. O nome não segue no aviso: pode aparecer no ecrã bloqueado. */
export const pushNewAccount = (options: { store?: Store; send?: Sender } = {}): Promise<number> =>
  pushAll({ title: "Conta nova à espera", body: "Alguém criou conta e confirmou o email. Abre Administração para a aprovar ou recusar.", tag: "conta-nova", url: "/?pagina=admin", icon: null }, (d) => d.dono === true, 24 * 3600, options);
/** Uma dúvida nova para o administrador. Nem o nome nem o texto seguem: podem aparecer no ecrã bloqueado. */
export const pushNewQuestion = (options: { store?: Store; send?: Sender } = {}): Promise<number> =>
  pushAll({ title: "Dúvida nova", body: "Alguém te escreveu na página Dúvidas.", tag: "duvida", url: "/?pagina=duvidas", icon: null }, (d) => d.dono === true, 24 * 3600, options);
/** Os agentes deixaram de aprender: só ao administrador, no máximo uma vez por dia pelo mesmo motivo. */
export async function watchLearning(options: { now?: number; store?: Store; send?: Sender; load?: () => Promise<AgentFile | null> } = {}): Promise<number> {
  const store = options.store ?? defaultStore(), now = options.now ?? Date.now(), mine = (d: Device) => d.dono === true && !isQuiet(d.prefs, now);
  // Basta ver de hora a hora.
  if (await store.get("agentes-visto").catch(() => null)) return 0;
  await store.set("agentes-visto", 1, 3600);
  const file = await (options.load ?? (async () => (await import("./dados.ts")).loadAgents()))().catch(() => null), stopped = file?.grupos?.length ? stoppedAgents(file, now) : [], key = stopped.join("|");
  if (!key || (await store.get<string>("agentes-avisado").catch(() => null)) === key || !Object.values(await readRegistry(store)).some(mine)) return 0;
  await store.set("agentes-avisado", key, DAY);
  const all = stopped[0] === "todos";
  return pushAll({ title: all ? "Os agentes estão parados" : "Um agente parou de aprender", body: all ? "Não há recolha de dados há mais de 12 horas. Vê a recolha no GitHub." : `${stopped.slice(0, 2).join(" e ")}${stopped.length > 2 ? ` e mais ${stopped.length - 2}` : ""}. Continua com o que já sabia. Vê o motivo em Administração.`, tag: "agentes", url: "/?pagina=admin", icon: null }, mine, 12 * 3600, options);
}
/** Quantos aparelhos do administrador recebem alertas. */
export const ownerDevices = async (store = defaultStore()): Promise<number> => Object.values(await readRegistry(store)).filter((d) => d.dono).length;
/** Jogos que já deviam ter acabado e que nenhuma fonte fechou: só ao administrador, e uma vez por jogo. */
export async function pushLate(games: ReadonlyArray<{ matchId: string; match: string }>, options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> {
  const store = options.store ?? defaultStore(), now = options.now ?? Date.now(), mine = (d: Device) => d.dono === true && !isQuiet(d.prefs, now);
  const told = (await store.get<string[]>("por-fechar").catch(() => null)) ?? [], fresh = games.filter((g) => !told.includes(g.matchId));
  // Sem ninguém para avisar agora, o jogo não fica marcado: avisa-se depois das horas de silêncio.
  if (!fresh.length || !Object.values(await readRegistry(store)).some(mine)) return 0;
  await store.set("por-fechar", [...told, ...fresh.map((g) => g.matchId)].slice(-200), 7 * DAY);
  const names = fresh.slice(0, 3).map((g) => g.match).join(", ");
  return pushAll({ title: fresh.length === 1 ? "Falta um resultado" : `Faltam ${fresh.length} resultados`, body: `${names}${fresh.length > 3 ? " e outros" : ""}. ${fresh.length === 1 ? "Já devia ter acabado" : "Já deviam ter acabado"} e nenhuma fonte deu o resultado.`, tag: "por-fechar", url: "/?pagina=resultados", icon: null }, mine, 6 * 3600, options);
}
/** Avisa quando só falta um jogo para uma múltipla ficar certa: uma vez por múltipla e por aparelho. */
export async function pushMultis(list: readonly Multi[], options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> {
  const now = options.now ?? Date.now(), store = options.store ?? defaultStore(), send = options.send ?? sendPush;
  if (!list.length) return 0;
  const told = (await store.get<Record<string, string[]>>("multiplas").catch(() => null)) ?? {}, open = Object.entries(await readRegistry(store)).filter(([, d]) => d.prefs.multiplas !== false && !isQuiet(d.prefs, now));
  // Quem está em horas de silêncio não fica marcado: recebe depois, se ainda faltar o mesmo jogo.
  const due = list.flatMap((m) => open.filter(([id, d]) => !told[m.id]?.includes(id) && !m.pernas.some((l) => d.prefs.semDesportos.includes(l.sport ?? "football"))).map(([id, device]) => ({ m, id, device })));
  if (!due.length) return 0;
  // Marca antes de enviar: duas passagens ao mesmo tempo não avisam a dobrar.
  const next = Object.fromEntries(Object.entries(told).slice(-30));
  for (const { m, id } of due) next[m.id] = [...(next[m.id] ?? []), id];
  await store.set("multiplas", next, 3 * DAY);
  const results = await Promise.all(due.map(({ m, device }) => send(device, JSON.stringify(multiMessage(m)), { ttl: 3 * 3600, topic: topicOf(`multi-${m.id}`) })));
  return results.filter((status) => status >= 200 && status < 300).length;
}
/** Um jogador escolhido ficou de fora: ainda dá tempo de não apostar nele. */
export async function pushAbsent(list: ReadonlyArray<SpecialPick & { entra?: string }>, options: { now?: number; store?: Store; send?: Sender } = {}): Promise<number> {
  const sports = new Map<(typeof SPECIAL_SPORT)[SpecialPick["fonte"]], Array<SpecialPick & { entra?: string }>>();
  for (const p of list) sports.set(SPECIAL_SPORT[p.fonte], [...(sports.get(SPECIAL_SPORT[p.fonte]) ?? []), p]);
  let sent = 0;
  // Um aviso por desporto, com todos os que ficaram de fora.
  for (const [desporto, own] of sports) sent += await pushAll({ title: pt(own.length === 1 ? "🚑 Um jogador escolhido ficou de fora" : `🚑 ${own.length} jogadores escolhidos ficaram de fora`), body: pt(own.length === 1 ? `${own[0].title}, ${own[0].match}. ${outText(own[0])}${own[0].entra ? ` Entra: ${own[0].entra}.` : ""}` : own.map((p) => p.title.replace(/ (faz|marca) .*$/, "")).join(", ") + (own.some((p) => p.entra) ? `. Entra: ${own.flatMap((p) => p.entra ?? []).join("; ")}.` : "")), tag: `fora-${own[0].matchId}-${own[0].quem}`.slice(0, 180), url: "/?pagina=prognosticos", icon: own[0].logos?.[0] ?? null, desporto },
    (d) => d.prefs.vivo !== false && !d.prefs.semDesportos.includes(desporto) && !isQuiet(d.prefs, options.now ?? Date.now()), 3600, options);
  return sent;
}
export const multiMessage = (m: Multi): Message => {
  const left = m.pernas.find(isOpenLeg)!, started = left.ao ? `Está ${left.ao[0]}–${left.ao[1]}.` : `Começa às ${lisbonTime(left.kickoff)}.`;
  return { title: pt(`🎟 ${multiName(m)}: só falta um jogo`), body: pt(`${left.title}, ${left.match}. ${started}`), tag: `multi-${m.id}`, url: "/?pagina=vivo", icon: left.logos?.[0] ?? null, desporto: left.sport ?? "football" };
};
export const dayBetMessage = (bet: DayBet): Message => ({
  title: pt(`⭐ Aposta do dia: ${bet.title}`), body: pt(`${bet.match}, às ${lisbonTime(bet.kickoff)}. Paga ${bet.odds.toFixed(2).replace(".", ",")} na ${bet.livro}, ${Math.round(bet.probability * 100)}% de hipótese.`),
  tag: `dia-${bet.day}`, url: "/?pagina=hoje", icon: null, desporto: "football",
});
export const tipMessage = (tip: LiveTip): Message => ({
  title: pt(`🔴 ${tip.title}`), body: pt(`${tip.match}, ${tip.ao[0]}–${tip.ao[1]} (${pt(tip.minuto)}). ${Math.round(tip.probability * 100)}% de hipótese, ${tip.casa ? "paga" : "odd mínima"} ${tip.odds.toFixed(2).replace(".", ",")}.`),
  tag: `vivo-${tip.matchId}-${tip.market}`.slice(0, 180), url: "/?pagina=vivo", icon: tip.casa_.logo, desporto: tip.sport ?? "football",
});
