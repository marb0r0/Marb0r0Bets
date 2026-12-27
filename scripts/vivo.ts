/** Guarda para sempre as apostas ao vivo que a app enviou. Corre dentro de recolher.ts. */
import { APP_URL } from "../src/lib/app-url.ts";
import type { SportRow } from "./recolher-modalidades.ts";
import { closeSportTip, closeTip, isTip, mergeTips, type LiveFile, type LiveTip } from "../src/lib/conversa.ts";
import type { MatchView } from "../src/lib/football.ts";

const KEEP_DAYS = 60, DAY = 86_400_000;
type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; /** Jogos acabados, para fechar o que ficou aberto. */ ended: readonly MatchView[]; offline?: boolean; fetcher?: typeof fetch };
export async function collectLive(tools: Tools): Promise<LiveTip[]> {
  await collect({ ...tools, name: "vivo-teste.json", what: "teste ao vivo", path: "/api/conversa?teste=1", pick: (body) => (body as { apostas?: unknown }).apostas });
  return collect({ ...tools, name: "vivo.json", what: "apostas ao vivo", path: "/api/conversa", pick: (body) => (body as { conversa?: { apostas?: unknown } }).conversa?.apostas });
}
type Source = { name: string; what: string; path: string; pick: (body: unknown) => unknown };
async function collect({ name, what, path, pick, read, write, now, log, ended, offline, fetcher = fetch }: Tools & Source): Promise<LiveTip[]> {
  const before = read<LiveFile | null>(name, null), nowMs = now.getTime();
  let fresh: LiveTip[] = [];
  if (!offline) try {
    const response = await fetcher(`${APP_URL}${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(40_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const list = pick(await response.json());
    fresh = Array.isArray(list) ? list.filter(isTip).filter((t) => Date.parse(t.em) <= nowMs + DAY / 24) : [];
  } catch (error) { log(`${what}: ${error instanceof Error ? error.message : error}`); }
  const sports = new Map(((before?.apostas ?? []).concat(fresh)).some((t) => t.sport && t.won === undefined) ? ["nba", "wnba", "nhl", "nfl"].flatMap((slug) => read<SportRow[]>(`modalidades/${slug}.json`, []).filter((r) => nowMs - r[1] < 5 * DAY)).map((r) => [r[0], r] as const) : []);
  const results = new Map(ended.map((m) => [m.id, m]));
  const apostas = mergeTips(before?.apostas ?? [], fresh).filter((t) => nowMs - Date.parse(t.em) < KEEP_DAYS * DAY).map((t) => { const match = results.get(t.matchId), row = t.sport ? sports.get(t.matchId) : undefined, next = row ? closeSportTip(t, row[4], row[5], nowMs) : match ? closeTip(t, match, nowMs) : t;
    // Sem resultado aos 90 minutos ao fim de três dias, a aposta não conta.
    return next.won === undefined && !next.nula && nowMs - Date.parse(t.kickoff) > 3 * DAY ? { ...next, nula: true as const } : next; });
  if (apostas.length || before) write(name, { em: now.toISOString(), apostas } satisfies LiveFile);
  log(`${what}: ${apostas.length} guardadas, ${apostas.length - (before?.apostas.length ?? 0)} novas`);
  return apostas;
}
