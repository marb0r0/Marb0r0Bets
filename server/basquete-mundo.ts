/** Basquetebol fora dos Estados Unidos: jogos do dia, direto, resultado e últimos jogos de cada equipa. */
import { FRANCE, LITHUANIA, WORLD_LEAGUES, worldTeam, type WorldGame, type WorldLeague } from "../src/lib/basquete-mundo.ts";
import { list, teamGames, type SourceMatch } from "./ao-vivo.ts";

const BY_ID = new Map(WORLD_LEAGUES.map((l) => [l.id, l]));
const OTHER = /women|femin|\bu-?\d{2}\b|espoirs|youth|junior|reserve|\b2\b|\bb\b|\(w\)/i;
export function worldLeague(row: SourceMatch): WorldLeague | null {
  const known = BY_ID.get(row.competition_slug ?? "");
  if (known) return known;
  const name = row.competition ?? "";
  if (OTHER.test(name)) return null;
  if (row.country_slug === "france" && /betclic|elite|pro a\b|lnb/i.test(name)) return FRANCE;
  return row.country_slug === "lithuania" && /lkl|lietuvos|lithuanian basketball league/i.test(name) ? LITHUANIA : null;
}

const logo = (url: string | undefined) => (/^https:\/\/img\.thesports\.com\/basketball\/team\/[a-f0-9]+\.(png|jpg|jpeg|webp)$/.test(url ?? "") ? url! : null);
const score = (row: SourceMatch): [number, number] | null => {
  const home = Number(row.home_score ?? NaN), away = Number(row.away_score ?? NaN);
  return Number.isInteger(home) && Number.isInteger(away) && row.home_score !== "" && row.away_score !== "" ? [home, away] : null;
};
export function readWorldGame(row: SourceMatch): WorldGame | null {
  const league = worldLeague(row), at = Date.parse(row.time ?? "");
  if (!league || !row.home || !row.away || !row.home_slug || !row.away_slug || !Number.isFinite(at)) return null;
  const text = `${row.status ?? ""} ${row.status_text ?? ""}`, pontos = score(row), inicio = new Date(at).toISOString();
  const off = /postpon/i.test(text) ? "Adiado" : /cancel/i.test(text) ? "Cancelado" : /abandon|suspend|interrupt/i.test(text) ? "Interrompido" : null;
  const quarter = /(\d)(?:st|nd|rd|th) quarter/i.exec(text)?.[1], half = /half.?time/i.test(text);
  // Um jogo de basquetebol não acaba 0-0: é um resultado que nunca chegou.
  const done = row.status === "finished" && pontos !== null && pontos[0] + pontos[1] > 0;
  return {
    id: `bm-${inicio.slice(0, 10)}-${row.home_slug}-${row.away_slug}`.slice(0, 160), liga: league.id, nome: league.name, inicio,
    casa: worldTeam(row.home), fora: worldTeam(row.away), logoCasa: logo(row.home_logo), logoFora: logo(row.away_logo), slugCasa: row.home_slug, slugFora: row.away_slug,
    fase: off || row.status === "finished" ? "post" : row.status === "live" ? "in" : "pre",
    detalhe: off ?? (done ? "FT" : row.status === "finished" ? "Sem resultado" : row.status === "live" ? (half ? "Halftime" : quarter ? `Q${quarter}` : /over.?time/i.test(text) ? "OT" : "Em direto") : ""),
    pontos: off || (row.status === "finished" && !done) || (row.status !== "finished" && row.status !== "live") ? null : pontos,
  };
}

const DAY = 86_400_000, MINUTE = 60_000;
type Rows = SourceMatch[];
/** Junta listas do mesmo dia; a que vier depois manda, porque é a mais recente. */
function collect(lists: Rows[]): WorldGame[] {
  const games = new Map<string, WorldGame>(), order = { pre: 0, in: 1, post: 2 };
  for (const rows of lists) for (const row of rows) {
    const game = readWorldGame(row), before = game && games.get(game.id);
    // A mesma partida pode vir repetida, com uma cópia parada: fica a que está mais adiantada.
    if (game && (!before || order[game.fase] > order[before.fase] || (order[game.fase] === order[before.fase] && game.pontos !== null))) games.set(game.id, game);
  }
  return [...games.values()].sort((a, b) => a.inicio.localeCompare(b.inicio));
}
/**
 * Jogos de um dia (AAAA-MM-DD). `null` quando a fonte não respondeu.
 * O calendário lê-se de meia em meia hora; a cada minuto só se pergunta pelos jogos a decorrer e, depois de
 * acabarem, pelo campeonato deles. Assim um dia cheio custa poucos pedidos.
 */
export async function worldDay(day: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<WorldGame[] | null> {
  const age = now - Date.parse(`${day}T00:00:00Z`), closed = age > 1.5 * DAY, slow = closed ? 12 * 60 * MINUTE : 30 * MINUTE;
  const all = await list(`date=${day}`, slow, fetcher, "basketball");
  const lists = [all.rows];
  let answered = all.rows.length > 0 || !all.full;
  if (all.full) for (const { id } of WORLD_LEAGUES) {
    // Dia cheio: a lista vem cortada, pergunta-se campeonato a campeonato.
    const part = await list(`date=${day}&competition=${id}`, slow, fetcher, "basketball");
    if (part.full) { if (!part.rows.length) answered = false; continue; }
    lists.push(part.rows);
  }
  if (!answered) return null;
  let games = collect(lists);
  const started = games.filter((g) => g.fase !== "post" && now - Date.parse(g.inicio) > -2 * MINUTE && now - Date.parse(g.inicio) < 6 * 60 * MINUTE);
  if (closed || !started.length) return games;
  lists.push((await list("status=live", 50_000, fetcher, "basketball")).rows);
  games = collect(lists);
  const live = new Set(collect([lists[lists.length - 1]]).map((g) => g.id));
  // Saiu dos jogos a decorrer: o resultado final está na lista do campeonato.
  const ended = new Set(started.filter((g) => !live.has(g.id) && now - Date.parse(g.inicio) > 80 * MINUTE).map((g) => g.liga));
  for (const id of [...ended].slice(0, 6)) if (BY_ID.has(id)) lists.push((await list(`date=${day}&competition=${id}&limit=60`, 4 * MINUTE, fetcher, "basketball")).rows);
  return collect(lists);
}

export type FormGame = { em: string; contra: string; casa: boolean; marcou: number; sofreu: number };
export type FormReply = { casa: FormGame[]; fora: FormGame[]; confrontos: Array<{ em: string; casa: string; fora: string; pontos: [number, number] }> };
export async function worldForm(home: string, away: string, before: number, fetcher: typeof fetch = fetch): Promise<FormReply> {
  const [h, a] = await Promise.all([teamGames(home, "basketball", fetcher), teamGames(away, "basketball", fetcher)]);
  const past = (rows: SourceMatch[]) => rows.filter((r) => r.status === "finished" && Date.parse(r.time ?? "") < before && score(r)).sort((x, y) => Date.parse(y.time!) - Date.parse(x.time!));
  const form = (rows: SourceMatch[], slug: string): FormGame[] => past(rows).slice(0, 5).map((r) => {
    const own = r.home_slug === slug, points = score(r)!;
    return { em: r.time!, contra: worldTeam((own ? r.away : r.home) ?? ""), casa: own, marcou: points[own ? 0 : 1], sofreu: points[own ? 1 : 0] };
  });
  const met = past(h).filter((r) => r.home_slug === away || r.away_slug === away).slice(0, 5);
  return { casa: form(h, home), fora: form(a, away), confrontos: met.map((r) => ({ em: r.time!, casa: worldTeam(r.home ?? ""), fora: worldTeam(r.away ?? ""), pontos: score(r)! })) };
}
