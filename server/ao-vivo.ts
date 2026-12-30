/**
 * Jogos ao vivo e resultados finais dos campeonatos sem direto na ESPN, e reserva para quando ela falha.
 * Fonte: https://sportscore.com, gratuita e sem chave. Pede uma ligação visível onde os dados aparecem.
 */
import { WAITING, type LiveState } from "../src/lib/ao-vivo.ts";
import { nameSlug } from "../src/lib/slug.ts";
import { namesOf } from "./nomes.ts";
import { statisticCategory, translateFootballStatName, type LineupPlayer, type MatchDetail, type MatchTimelineEvent, type TeamLineup } from "../src/lib/football.ts";

const BASE = "https://sportscore.com/api/v1", SOURCE_TAG = "marb0r0-bets", PAGE = 200;
const LIVE_TTL = 45_000, TODAY_TTL = 90_000, OLD_TTL = 30 * 60_000, HOUR = 3_600_000;

export type SourceMatch = {
  home?: string; away?: string; home_score?: string | number | null; away_score?: string | number | null;
  home_shootout_score?: number | null; status?: string; status_text?: string; live_minute?: string | number | null;
  coverage_mlive?: boolean; time?: string; url?: string; competition?: string; competition_slug?: string; country_slug?: string;
  home_logo?: string; away_logo?: string; home_slug?: string; away_slug?: string;
};
export type Wanted = { id: string; liga: string; inicio: string; casa: string; fora: string };

export type SourceSport = "football" | "basketball";
type Entry = { at: number; value: unknown };
const cache = new Map<string, Entry>(), inflight = new Map<string, Promise<unknown>>();
const finals = new Map<string, LiveState>(), learned = new Map<string, string>();
type Brake = { until: number; strikes: number; why: string };
/** Um travão por modalidade: o basquetebol nunca pára o direto do futebol. */
const brakes: Record<SourceSport, Brake> = { football: { until: 0, strikes: 0, why: "" }, basketball: { until: 0, strikes: 0, why: "" } };
/** O último travão da fonte, para se perceber porque falta um dia. */
export const sourceTrouble = (sport: SourceSport): string => (Date.now() < brakes[sport].until ? brakes[sport].why : "");
/** Chave gratuita e opcional de https://sportscore.com/developers/api/key/, que sobe o limite de pedidos. */
export const sourceKey = (): string => (process.env.SPORTSCORE_KEY ?? "").trim();
const AGENT = "Marb0r0Bets/1.0 (+https://marb0r0-bets.vercel.app)";
/** Os pedidos das modalidades vão em fila e com intervalo; os do futebol passam à frente. */
let queue: Promise<unknown> = Promise.resolve();
const gapMs = () => (sourceKey() ? 60 : 400);
export function resetLiveForTests(): void { cache.clear(); inflight.clear(); finals.clear(); learned.clear(); for (const brake of Object.values(brakes)) Object.assign(brake, { until: 0, strikes: 0, why: "" }); }

async function ask(path: string, ttl: number, fetcher: typeof fetch): Promise<unknown> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const running = inflight.get(path);
  if (running) return running;
  const sport: SourceSport = path.includes("sport=basketball") ? "basketball" : "football", brake = brakes[sport];
  if (Date.now() < brake.until) return hit?.value ?? null;
  const paced = sport === "basketball" && fetcher === fetch;
  const turn = paced ? (queue = queue.then(() => new Promise((resolve) => setTimeout(resolve, gapMs())))) : null;
  const task = (async () => {
    try {
      if (turn) await turn;
      if (Date.now() < brake.until) return hit?.value ?? null;
      const response = await fetcher(`${BASE}/${path}&src=${SOURCE_TAG}`, { headers: { accept: "application/json", "user-agent": AGENT, ...(sourceKey() ? { "x-api-key": sourceKey() } : {}) }, signal: AbortSignal.timeout(9_000) });
      if (!response.ok) {
        console.warn(JSON.stringify({ event: "ao_vivo_fonte", status: response.status, path: path.slice(0, 90) }));
        // Um travão da fonte respeita-se: espera-se o que ela pede ou, sem isso, cada vez mais, até dez minutos.
        const limited = response.status === 429 || response.status === 403, asked = Number(response.headers.get("retry-after"));
        if (limited) brake.strikes += 1;
        brake.why = `HTTP ${response.status}, espera ${response.headers.get("retry-after") ?? "por dizer"}, limite ${response.headers.get("x-ratelimit-limit") ?? "por dizer"}`;
        brake.until = Date.now() + (!limited ? 30_000 : asked > 0 && asked < 3_600 ? asked * 1_000 : Math.min(10, 2 ** brake.strikes) * 60_000);
        return hit?.value ?? null;
      }
      const value: unknown = await response.json();
      brake.strikes = 0;
      if (cache.size > 400) cache.clear();
      cache.set(path, { at: Date.now(), value });
      return value;
    } catch (error) {
      console.warn(JSON.stringify({ event: "ao_vivo_fonte", erro: error instanceof Error ? error.name : "erro", path: path.slice(0, 90) }));
      return hit?.value ?? null;
    } finally {
      inflight.delete(path);
    }
  })();
  inflight.set(path, task);
  return task;
}
export type SourceTable = { tables?: Array<{ group?: string; rows?: Array<{ pos?: number; team?: string; p?: number }> }> };
/** Classificação de um campeonato, com o nome que a fonte lhe dá. */
export const tableOf = async (sport: SourceSport, slug: string, fetcher: typeof fetch = fetch): Promise<SourceTable | null> => (await ask(`standings/?sport=${sport}&slug=${encodeURIComponent(slug)}`, OLD_TTL, fetcher)) as SourceTable | null;
export async function list(query: string, ttl: number, fetcher: typeof fetch, sport: SourceSport = "football"): Promise<{ rows: SourceMatch[]; full: boolean }> {
  const body = await ask(`fixtures/?sport=${sport}&${query.includes("limit=") ? "" : `limit=${PAGE}&`}${query}`, ttl, fetcher) as { matches?: SourceMatch[] } | null;
  const rows = Array.isArray(body?.matches) ? body.matches : [];
  // Uma lista que não chegou trata-se como cortada: pergunta-se campeonato a campeonato, que é mais leve.
  return { rows, full: !body || rows.length >= PAGE };
}

const GENERIC = new Set(["fc", "cf", "sc", "afc", "ac", "cp", "sv", "sk", "fk", "nk", "cd", "ud", "as", "club", "clube", "de", "da", "do", "dos", "das", "the", "futebol", "football", "al", "el", "sad"]);
const WEAK = new Set(["united", "city", "town", "sporting", "athletic", "atletico", "real", "rovers", "county", "st", "saint", "sport", "deportivo", "dinamo", "lokomotiv", "b"]);
const SAME: Record<string, string> = { utd: "united", ii: "b", dynamo: "dinamo", lok: "lokomotiv", ath: "athletic", din: "dinamo", stars: "stars", wolves: "wolverhampton", munchen: "munich", cologne: "koln", rennais: "rennes" };
const words = (name: string): string[] => {
  const all = nameSlug(name).split("-").filter(Boolean), kept = all.filter((w) => !GENERIC.has(w));
  return (kept.length ? kept : all).map((w) => (Object.hasOwn(SAME, w) ? SAME[w] : w));
};
/** Sub-19, sub-21 e equipas femininas nunca se confundem com a equipa principal. */
const squad = (name: string): string => (nameSlug(name).match(/(?:^|-)(u-?\d{2}|w|women|fem|femenino|feminino)(?=-|$)/)?.[1] ?? "").replace(/^(women|fem|femenino|feminino)$/, "w").replace("-", "");
const weight = (word: string) => (WEAK.has(word) ? 0.4 : 1);

/** 1 quando o nome é o mesmo, 0 quando nada coincide. */
export function nameLikeness(a: string, b: string): number {
  if (squad(a) !== squad(b)) return 0;
  const left = words(a), right = words(b);
  if (left.join(" ") === right.join(" ")) return 1;
  const initials = (short: string[], long: string[]) => short.length === 1 && long.length >= 3 && short[0] === long.map((w) => w[0]).join("");
  const raw = (name: string) => nameSlug(name).split("-");
  if (initials(raw(a), raw(b)) || initials(raw(b), raw(a))) return 0.9;
  const rest = [...right];
  let shared = 0;
  for (const word of left) {
    const at = rest.findIndex((other) => other === word || (Math.min(word.length, other.length) >= 3 && (other.startsWith(word) || word.startsWith(other))));
    if (at < 0) continue;
    shared += (weight(word) + weight(rest[at])) * (rest[at] === word ? 1 : 0.85);
    rest.splice(at, 1);
  }
  const total = [...left, ...right].reduce((sum, word) => sum + weight(word), 0);
  return total ? shared / total : 0;
}

/** Um nome é a forma curta do outro: "Brighton" e "Brighton & Hove Albion", "West Brom" e "West Bromwich Albion". */
export function shortNameOf(a: string, b: string): boolean {
  const [short, long] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  return squad(a) === squad(b) && short.some((w) => weight(w) === 1) && short.every((w) => long.some((other) => other === w || (w.length >= 4 && other.startsWith(w))));
}

const COUNTRY: Record<string, string> = {
  por: "portugal", esp: "spain", ita: "italy", fra: "france", ger: "germany", eng: "england", sco: "scotland", wal: "wales", sui: "switzerland", aut: "austria",
  bel: "belgium", pol: "poland", cro: "croatia", cze: "czech", svk: "slovakia", svn: "slovenia", hun: "hungary", rou: "romania", bul: "bulgaria", ukr: "ukraine",
  bih: "bosnia", mkd: "macedonia", alb: "albania", cyp: "cyprus", gre: "greece", tur: "turk", isr: "israel", fin: "finland", isl: "iceland", irl: "ireland",
  kaz: "kazakhstan", kor: "korea", tha: "thailand", idn: "indonesia", uae: "emirates", irq: "iraq", kuw: "kuwait", jor: "jordan", bhr: "bahrain", egy: "egypt",
  mar: "morocco", alg: "algeria", gha: "ghana", nga: "nigeria", tan: "tanzania", jam: "jamaica", ned: "netherlands", bra: "brazil", arg: "argentina",
};
/** `null` quando não se sabe o país de um dos lados. */
function sameCountry(league: string, slug: string | undefined): boolean | null {
  const id = league.split(".")[0], wanted = Object.hasOwn(COUNTRY, id) ? COUNTRY[id] : null;
  return wanted && slug ? slug.includes(wanted) : null;
}

/** O melhor de todos os nomes por que a equipa é conhecida. */
const likeAny = (own: string, other: string): number => Math.max(...namesOf(own).map((name) => nameLikeness(name, other)));

/** O jogo da fonte que corresponde ao nosso, ou `null` quando há dúvida. */
export function findMatch(game: Wanted, rows: SourceMatch[]): SourceMatch | null {
  let best: SourceMatch | null = null, top = 0;
  for (const row of rows) {
    if (!row.home || !row.away || !row.time) continue;
    const country = sameCountry(game.liga, row.country_slug);
    if (country === false) continue;
    const gap = Math.abs(Date.parse(row.time) - Date.parse(game.inicio)) / 60_000;
    if (!(gap <= 14 * 60)) continue;
    const home = likeAny(game.casa, row.home), away = likeAny(game.fora, row.away), low = Math.min(home, away), high = Math.max(home, away);
    // Uma equipa só joga um jogo de cada vez: com a hora certa basta reconhecer uma delas no seu país.
    const sure = low >= 0.55 || (high >= 0.9 && country === true && (gap <= 20 || low >= 0.4));
    if (!sure) continue;
    // A fonte repete alguns jogos, com a cópia parada em 0-0: ganha a que é acompanhada ao minuto.
    const goals = Number(row.home_score ?? 0) + Number(row.away_score ?? 0);
    const score = home + away - gap / 6_000 + (row.coverage_mlive ? 0.05 : 0) + (goals > 0 ? 0.02 : 0);
    if (score > top) { top = score; best = row; }
  }
  return best;
}

const sourceId = (url: string | undefined): string => /\/([a-z0-9]{8,24})\/?$/.exec(url ?? "")?.[1] ?? "";
export function readState(row: SourceMatch): LiveState | null {
  const fonte = sourceId(row.url), text = `${row.status ?? ""} ${row.status_text ?? ""}`, inicio = new Date(row.time ?? "");
  if (!fonte || !Number.isFinite(inicio.getTime())) return null;
  const base = { fonte, inicio: inicio.toISOString() };
  const off = /postpon/i.test(text) ? "Adiado" : /cancel/i.test(text) ? "Cancelado" : /abandon|suspend|interrupt/i.test(text) ? "Interrompido" : null;
  if (off) return { ...base, fase: "post", detalhe: off, golos: null };
  const home = Number(row.home_score ?? NaN), away = Number(row.away_score ?? NaN);
  const golos: [number, number] | null = Number.isInteger(home) && Number.isInteger(away) && home >= 0 && away >= 0 && row.home_score !== "" && row.away_score !== "" ? [home, away] : null;
  if (row.status === "finished") return golos ? { ...base, fase: "post", detalhe: "FT", golos } : null;
  if (row.status !== "live") return { ...base, fase: "pre", detalhe: "", golos: null };
  const minute = String(row.live_minute ?? "").replace(/['\u2032\s]/g, "");
  const detalhe = /^\d{1,3}(\+\d{1,2})?$/.test(minute) ? `${minute}'` : /^HT$|half.?time/i.test(`${minute} ${row.status_text ?? ""}`.trim()) || minute === "HT" ? "HT"
    : /penalt|shoot/i.test(text) ? "Penáltis" : /extra|overtime/i.test(text) ? "Prolongamento" : /1st/i.test(text) ? "1.ª parte" : /2nd/i.test(text) ? "2.ª parte" : "Em jogo";
  return { ...base, fase: "in", detalhe, golos: golos ?? [0, 0] };
}

export const learnedLeagues = (): Record<string, string> => Object.fromEntries(learned);
const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Estado de cada jogo pedido. Um ou dois pedidos chegam para o dia inteiro; só nos dias tão cheios que a
 * lista vem cortada se pergunta campeonato a campeonato, e com limite.
 */
export async function liveStates(games: Wanted[], options: { now?: number; leagues?: Record<string, string>; fetcher?: typeof fetch; perLeague?: number } = {}): Promise<Map<string, LiveState>> {
  const now = options.now ?? Date.now(), fetcher = options.fetcher ?? fetch, found = new Map<string, LiveState>();
  for (const [league, slug] of Object.entries(options.leagues ?? {})) if (!learned.has(league)) learned.set(league, slug);
  const today = utcDay(now);
  let missing = games.filter((g) => {
    const known = finals.get(g.id);
    if (known) found.set(g.id, known);
    // Os horários às vezes vêm errados: qualquer jogo de hoje pode já estar a decorrer.
    return !known && Date.parse(g.inicio) - now < 14 * HOUR && now - Date.parse(g.inicio) < 5 * 24 * HOUR;
  });
  const settle = (rows: SourceMatch[]) => {
    missing = missing.filter((g) => {
      const row = findMatch(g, rows), state = row && readState(row);
      if (!row || !state) return true;
      if (row.competition_slug) learned.set(g.liga, row.competition_slug);
      // Ainda por começar mas com a hora passada: continua à procura noutra lista.
      if (state.fase === "pre") { found.set(g.id, state); return true; }
      found.set(g.id, state);
      if (state.fase === "post") { if (finals.size > 3_000) finals.clear(); finals.set(g.id, state); }
      return false;
    });
  };
  const near = missing.filter((g) => Math.abs(now - Date.parse(g.inicio)) < 14 * HOUR);
  if (!near.length && !missing.length) return found;
  let cut = false;
  if (near.length) {
    const live = await list("status=live", LIVE_TTL, fetcher);
    cut = live.full;
    settle(live.rows);
  }
  const started = () => missing.filter((g) => Date.parse(g.inicio) < now);
  for (const day of [...new Set(started().map((g) => utcDay(Date.parse(g.inicio))))].slice(0, 4)) {
    const done = await list(`status=finished&date=${day}`, day === today ? TODAY_TTL : OLD_TTL, fetcher);
    cut ||= done.full;
    settle(done.rows);
  }
  if (cut) {
    const asked = new Set<string>();
    for (const g of started()) {
      const slug = learned.get(g.liga), day = utcDay(Date.parse(g.inicio));
      if (!slug || !/^[a-z0-9-]{2,80}$/.test(slug) || asked.has(slug + day) || asked.size >= (options.perLeague ?? 8)) continue;
      asked.add(slug + day);
      settle((await list(`date=${day}&competition=${slug}`, day === today ? TODAY_TTL : OLD_TTL, fetcher)).rows);
    }
  }
  return found;
}

/** O que se mostra num jogo cuja hora já passou e a fonte ainda não confirmou. */
export function waitingState(inicio: string, now: number): Pick<LiveState, "fase" | "detalhe" | "golos"> {
  return now - Date.parse(inicio) < 15 * 60_000 ? { fase: "pre", detalhe: "A começar", golos: null } : { fase: "post", detalhe: WAITING, golos: null };
}

type Incident = { time?: number | string; type?: string; side?: string; player?: string; player_in?: string; player_out?: string; home_score?: number; away_score?: number };
type SourcePlayer = { name?: string; number?: number | string; position?: string };
type SourceDetail = SourceMatch & {
  incidents?: Incident[]; stats?: Array<{ label?: string; home?: number | string; away?: number | string; suffix?: string }>;
  lineups?: { home_formation?: string; away_formation?: string; home_xi?: SourcePlayer[]; away_xi?: SourcePlayer[]; home_subs?: SourcePlayer[]; away_subs?: SourcePlayer[] } | null;
};
const LABELS: Record<string, string> = { attacks: "Ataques", "dangerous attacks": "Ataques perigosos" };
const array = <T>(value: T[] | undefined | null): T[] => (Array.isArray(value) ? value : []);

function readIncident(item: Incident, index: number): MatchTimelineEvent | null {
  const kind = String(item.type ?? ""), who = String(item.player ?? "").trim(), side = item.side === "home" || item.side === "away" ? item.side : null;
  const minuteNum = Number.isFinite(Number.parseInt(String(item.time ?? ""), 10)) ? Number.parseInt(String(item.time), 10) : null;
  const by = who ? ` de ${who}` : "";
  const score = Number.isInteger(item.home_score) && Number.isInteger(item.away_score) ? ` (${item.home_score}-${item.away_score})` : "";
  const make = (type: MatchTimelineEvent["type"], text: string): MatchTimelineEvent =>
    ({ id: `s${index}`, clock: minuteNum === null ? "" : `${item.time}'`, minuteNum, text, team: null, side, type });
  if (/var/i.test(kind)) return make("var", `Decisão do VAR${who ? `: ${who}` : ""}`);
  if (/miss|saved/i.test(kind)) return make("info", `Penálti falhado${who ? ` por ${who}` : ""}`);
  if (/own.?goal/i.test(kind)) return make("goal", `Autogolo${by}${score}`);
  if (/penalty goal|goal.*penalty/i.test(kind)) return make("goal", `Golo${by}, de penálti${score}`);
  if (/goal/i.test(kind)) return make("goal", `Golo${by}${score}`);
  if (/red|second yellow/i.test(kind)) return make("red-card", `Cartão vermelho${who ? ` para ${who}` : ""}`);
  if (/yellow/i.test(kind)) return make("yellow-card", `Cartão amarelo${who ? ` para ${who}` : ""}`);
  if (/subst/i.test(kind) && item.player_in) return make("substitution", `Entra ${item.player_in}${item.player_out ? `, sai ${item.player_out}` : ""}`);
  return null;
}

export function readDetail(raw: unknown): MatchDetail | null {
  const match = (raw as { match?: SourceDetail } | null)?.match;
  if (!match?.home || !match.away) return null;
  const incidents = array(match.incidents);
  const timeline = incidents.map(readIncident).filter((e): e is MatchTimelineEvent => Boolean(e))
    .map((e) => ({ ...e, team: e.side === "home" ? match.home! : e.side === "away" ? match.away! : null }))
    .sort((a, b) => (a.minuteNum ?? 999) - (b.minuteNum ?? 999));
  const values = new Map<string, { home: string; away: string }>();
  const numbers = new Map<string, [number, number]>();
  for (const stat of array(match.stats)) {
    const label = String(stat.label ?? ""), known = LABELS[label.trim().toLowerCase()] ?? translateFootballStatName(label);
    const home = Number(stat.home), away = Number(stat.away);
    // Um nome que ficou em inglês não vai para o ecrã.
    if (!label || known === label || !Number.isFinite(home) || !Number.isFinite(away)) continue;
    values.set(known, { home: `${home}${stat.suffix ?? ""}`, away: `${away}${stat.suffix ?? ""}` });
    numbers.set(known, [home, away]);
  }
  const on = numbers.get("Remates enquadrados"), off = numbers.get("Remates fora"), blocked = numbers.get("Remates bloqueados") ?? [0, 0];
  if (on && off && !values.has("Remates totais")) values.set("Remates totais", { home: String(on[0] + off[0] + blocked[0]), away: String(on[1] + off[1] + blocked[1]) });
  if (timeline.length) for (const [type, name] of [["yellow-card", "Cartões amarelos"], ["red-card", "Cartões vermelhos"]] as const) {
    const count = (side: "home" | "away") => String(timeline.filter((e) => e.type === type && e.side === side).length);
    if (!values.has(name)) values.set(name, { home: count("home"), away: count("away") });
  }
  const lineup = (side: "home" | "away"): TeamLineup | null => {
    const sheet = match.lineups, own = incidents.filter((i) => i.side === side);
    const player = (p: SourcePlayer, index: number, starter: boolean): LineupPlayer => {
      const name = String(p.name ?? "").trim(), did = (kind: RegExp) => own.some((i) => i.player === name && kind.test(i.type ?? ""));
      return { id: `${side}-${starter ? "t" : "s"}${index}`, name, jersey: String(p.number ?? ""), position: String(p.position ?? ""), starter,
        subbedIn: own.some((i) => i.player_in === name), subbedOut: own.some((i) => i.player_out === name),
        yellowCard: did(/yellow/i), redCard: did(/red|second yellow/i), goals: own.filter((i) => i.player === name && /goal/i.test(i.type ?? "") && !/own|miss/i.test(i.type ?? "")).length };
    };
    const starters = array(sheet?.[`${side}_xi`]).filter((p) => p.name).map((p, i) => player(p, i, true));
    if (!starters.length) return null;
    return { team: match[side]!, formation: sheet?.[`${side}_formation`] || null, starters, substitutes: array(sheet?.[`${side}_subs`]).filter((p) => p.name).map((p, i) => player(p, i, false)) };
  };
  const lineups = { home: lineup("home"), away: lineup("away") };
  const statistics = [...values].map(([name, value]) => ({ name, ...value, category: statisticCategory(name) }));
  return { statistics, timeline, lineups, status: statistics.length || timeline.length || lineups.home || lineups.away ? "available" : "partial", updatedAt: new Date().toISOString(), credito: true };
}

/** Jogos de uma equipa, do mais recente para o mais antigo. */
export async function teamGames(slug: string, sport: SourceSport, fetcher: typeof fetch = fetch): Promise<SourceMatch[]> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) return [];
  const body = await ask(`team/?sport=${sport}&slug=${slug}&limit=20`, OLD_TTL, fetcher) as { matches?: SourceMatch[] } | null;
  return Array.isArray(body?.matches) ? body.matches : [];
}
export async function liveDetail(fonte: string, fetcher: typeof fetch = fetch): Promise<MatchDetail | null> {
  if (!/^[a-z0-9]{8,24}$/.test(fonte)) return null;
  return readDetail(await ask(`match/?sport=football&id=${fonte}`, LIVE_TTL, fetcher));
}
