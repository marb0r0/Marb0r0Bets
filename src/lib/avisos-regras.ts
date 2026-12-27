/** Quem quer ser avisado de quê. As mesmas regras valem na app aberta e no servidor, que avisa com ela fechada. */
import { parseOdd } from "./odd-vivo.ts";
import { betNow, type OwnBet } from "./aposta-agora.ts";
import { isSameTeam, type Favorite } from "./favoritos.ts";
import { groupOfLeague } from "./ligas-modalidades.ts";
import { scoreAlert, worthNotifying, type ScoreAlert, type ScoreNow } from "./marcador.ts";
import type { AnySport, MultiSportEvent } from "./multi-sport-types.ts";

export type AlertPrefs = {
  inicio: boolean; marcador: boolean; fim: boolean;
  /** Expulsões no futebol, também nos jogos das apostas. */
  vermelho: boolean;
  /** Uma aposta ao vivo nova na conversa. */
  vivo: boolean;
  /** Uma aposta do boletim, ou registada, ficou ganha ou perdida. */
  aposta: boolean;
  /** Jogos das escolhas do dia das outras modalidades, mesmo sem seguir as equipas. */
  escolhas: boolean;
  semDesportos: AnySport[];
  /** Equipas que se seguem sem aviso: `país:nome`. */
  semEquipas: string[];
  /** Horas em Portugal sem avisos do telemóvel: de uma até à outra. */
  silencio: [de: number, ate: number] | null;
  /** A aposta do dia, quando é escolhida. */
  dia: boolean;
  /** Quando só falta um jogo para uma múltipla ficar certa. */
  multiplas: boolean;
  /** Odd mínima das apostas ao vivo; zero para as de sempre. */
  oddVivo: number;
};
export const DEFAULT_ALERTS: AlertPrefs = { inicio: true, marcador: true, fim: false, vermelho: true, vivo: true, aposta: true, escolhas: true, semDesportos: [], semEquipas: [], silencio: null, dia: true, multiplas: true, oddVivo: 0 };
const isHour = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 24;
const texts = (value: unknown, max: number) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 120).slice(0, max) : []);
export function parseAlerts(raw: unknown): AlertPrefs {
  const row = (raw && typeof raw === "object" ? raw : {}) as Partial<AlertPrefs>, flag = (key: "inicio" | "marcador" | "fim" | "vermelho" | "vivo" | "aposta" | "escolhas" | "dia" | "multiplas") => (typeof row[key] === "boolean" ? row[key] : DEFAULT_ALERTS[key]);
  return { dia: flag("dia"), multiplas: flag("multiplas"), oddVivo: parseOdd(row.oddVivo), inicio: flag("inicio"), marcador: flag("marcador"), fim: flag("fim"), vermelho: flag("vermelho"), vivo: flag("vivo"), aposta: flag("aposta"), escolhas: flag("escolhas"), semDesportos: texts(row.semDesportos, 20) as AnySport[], semEquipas: texts(row.semEquipas, 60), silencio: Array.isArray(row.silencio) && isHour(row.silencio[0]) && isHour(row.silencio[1]) && row.silencio[0] !== row.silencio[1] ? [row.silencio[0], row.silencio[1]] : null };
}

/** Diz se agora é hora de não incomodar. Pode passar da meia-noite. */
export function isQuiet({ silencio }: Pick<AlertPrefs, "silencio">, now: number): boolean {
  if (!silencio) return false;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", hour: "2-digit", hourCycle: "h23" }).format(now)), [from, to] = silencio;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export type WatchSide = { name: string; id?: string; logo: string | null; score: number | null };
export type WatchGame = { id: string; sport: AnySport; /** Campeonato do futebol, ou `m-grupo` nas outras modalidades. */ leagueId: string; league: string; start: string; phase: "pre" | "in" | "post"; when: string; home: WatchSide; away: WatchSide; /** Acabou depois dos 90 minutos. */ extra?: boolean; /** Expulsos de cada equipa. */ vermelhos?: [casa: number, fora: number] };
export type Watcher = { prefs: AlertPrefs; favoritos: Favorite[]; /** Jogos do boletim. */ jogos: string[]; /** Apostas do boletim e as registadas que estão por decidir. */ apostas?: OwnBet[] };

export const teamKey = (fav: Pick<Favorite, "country" | "slug">): string => `${fav.country}:${fav.slug}`;
/** Onde uma equipa das outras modalidades fica guardada: as provas em que se cruza partilham o grupo. */
export const sportLeagueId = (event: Pick<MultiSportEvent, "leagueKey" | "espnSlug" | "sport">): string =>
  `m-${event.sport === "basketball" && event.leagueKey ? "mundo" : groupOfLeague(event.espnSlug ?? event.sport)}`;

export function follows(watcher: Watcher, game: Pick<WatchGame, "id" | "sport" | "leagueId" | "home" | "away">, picks: ReadonlySet<string>): boolean {
  const { prefs, favoritos, jogos } = watcher;
  if (prefs.semDesportos.includes(game.sport)) return false;
  if (jogos.includes(game.id) || (prefs.escolhas && picks.has(game.id))) return true;
  return favoritos.some((fav) => (fav.match ? fav.match.id === game.id : !prefs.semEquipas.includes(teamKey(fav))
    && ([game.home, game.away].some((side) => isSameTeam(fav, side.name, game.leagueId, side.id ? { id: side.id, logo: side.logo } : null)))));
}

const points = (value: string | null): number | null => { const n = value === null || value === "" ? NaN : Number(value); return Number.isFinite(n) ? n : null; };
export const watchEvent = (event: MultiSportEvent, when: string): WatchGame => ({
  id: event.id, sport: event.sport, leagueId: sportLeagueId(event), league: event.competition, start: event.start, phase: event.phase, when,
  home: { name: event.home, logo: event.homeLogo ?? null, score: points(event.homeScore) }, away: { name: event.away, logo: event.awayLogo ?? null, score: points(event.awayScore) },
});

/** O que já se sabia de um jogo. */
export type Seen = { h: number | null; a: number | null; f: WatchGame["phase"]; /** Já se avisou do início. */ i?: 1; /** Expulsos já conhecidos. */ v?: [number, number] };
export type GameNews = { game: WatchGame; kind: "inicio" | "marcador" | "fim" | "vermelho" | "aposta"; alert?: ScoreAlert };
const KICKOFF_MS = 16 * 60_000;

/** O que mudou num jogo desde a última leitura. Sem leitura anterior só pode avisar do início. */
export function gameNews(before: Seen | undefined, game: WatchGame, now: number): { seen: Seen; news: GameNews[] } {
  const news: GameNews[] = [], h = game.home.score ?? before?.h ?? null, a = game.away.score ?? before?.a ?? null, left = Date.parse(game.start) - now;
  const seen: Seen = { h, a, f: game.phase, ...(before?.i ? { i: 1 as const } : {}), ...(game.vermelhos ?? before?.v ? { v: game.vermelhos ?? before!.v } : {}) };
  if (game.phase === "pre" && !before?.i && left > 0 && left <= KICKOFF_MS) { news.push({ game, kind: "inicio" }); seen.i = 1; }
  if (h === null || a === null) return { seen, news };
  const now_: ScoreNow = { matchId: game.id, sport: game.sport, league: game.league, when: game.when, start: game.start, home: { ...game.home, score: h }, away: { ...game.away, score: a } };
  // Só se avisa do que mudou desde a última leitura: um jogo apanhado a meio não repete expulsões antigas.
  if (before?.f === "in" && game.phase === "in" && game.vermelhos && before.v) for (const [i, side] of (["home", "away"] as const).entries()) {
    const had = before.v?.[i] ?? 0, n = game.vermelhos[i];
    if (n > had) news.push({ game, kind: "vermelho", alert: { ...now_, id: `vermelho:${game.id}:${side}:${n}`, side, title: "Expulsão", lead: false, vermelho: true } });
  }
  const scored = before && before.f !== "post" && game.phase !== "pre" && (before.f === "in" || game.phase === "in") ? scoreAlert({ home: before.h ?? 0, away: before.a ?? 0 }, now_) : null;
  if (game.phase === "post") {
    // O último golo e o fim chegam juntos: basta o fim, e quem só quer golos recebe o golo.
    if (before?.f === "in") news.push({ game, kind: "fim", alert: { ...now_, id: `fim:${game.id}`, side: h >= a ? "home" : "away", title: "Final", lead: false, fim: true } });
    if (scored && game.sport !== "mma") news.push({ game, kind: "marcador", alert: scored });
  } else if (scored) news.push({ game, kind: "marcador", alert: scored });
  return { seen, news };
}
/** As novidades que interessam a uma pessoa: do mesmo jogo só uma, com o fim à frente do golo. */
export function newsFor(watcher: Watcher, news: GameNews[], picks: ReadonlySet<string>): GameNews[] {
  const out = new Map<string, GameNews>(), reds: GameNews[] = [], betOn = new Set((watcher.apostas ?? []).map((b) => b.jogo));
  for (const item of news) {
    if (item.kind === "vermelho") {
      if (watcher.prefs.vermelho && !watcher.prefs.semDesportos.includes("football") && (betOn.has(item.game.id) || follows(watcher, item.game, picks))) reds.push(item);
      continue;
    }
    if (!watcher.prefs[item.kind] || (item.kind === "marcador" && !worthNotifying(item.alert!)) || !follows(watcher, item.game, picks)) continue;
    if (!out.has(item.game.id) || item.kind === "fim") out.set(item.game.id, item);
  }
  return [...out.values(), ...reds];
}

/** Apostas desta pessoa que ficaram decididas entre as duas leituras. */
export function betNews(bets: readonly OwnBet[], before: Seen | undefined, game: WatchGame): GameNews[] {
  if (!before) return [];
  const then = { ...game, phase: before.f, extra: false, home: { ...game.home, score: before.h }, away: { ...game.away, score: before.a } };
  return bets.filter((b) => b.jogo === game.id).flatMap((bet): GameNews[] => {
    const now = betNow(bet, game);
    if (now === null || betNow(bet, then) !== null) return [];
    return [{ game, kind: "aposta", alert: {
      id: `aposta:${game.id}:${bet.mercado}:${bet.selecao}`, matchId: game.id, sport: game.sport, league: game.league, when: game.when, start: game.start, side: "home", lead: false, title: now ? "Aposta ganha" : "Aposta perdida",
      home: { ...game.home, score: game.home.score ?? 0 }, away: { ...game.away, score: game.away.score ?? 0 }, aposta: { titulo: bet.titulo, ganha: now },
    } }];
  });
}
