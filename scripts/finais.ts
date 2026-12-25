/** Resultados finais dos campeonatos abertos, guardados até a fonte principal os publicar. Corre dentro de recolher.ts. */
import { liveStates, liveTrouble, learnedLeagues } from "../server/ao-vivo.ts";
import { LIVE_SOURCE, type FinalsFile } from "../src/lib/ao-vivo.ts";
import type { OpenGame } from "../src/lib/open-leagues.ts";

const DAY = 86_400_000, KEEP = 10 * DAY;
/** Nas taças o resultado pode incluir o prolongamento: espera-se pela fonte principal. */
const isCup = (league: string) => league.endsWith(".cup");

export async function collectFinals(options: { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; games: OpenGame[]; now: Date; log: (line: string) => void; fetcher?: typeof fetch }): Promise<OpenGame[]> {
  const { read, write, games, now, log } = options, nowMs = now.getTime();
  const before = read<FinalsFile | null>("abertos/finais.json", null);
  const jogos = Object.fromEntries(Object.entries(before?.jogos ?? {}).filter(([, g]) => nowMs - Date.parse(g.inicio) < KEEP));
  const open = games.filter((g) => !g.resultado && !Object.hasOwn(jogos, g.id) && Math.abs(nowMs - Date.parse(g.inicio)) < 4 * DAY);
  const states = await liveStates(open.map((g) => ({ id: g.id, liga: g.liga, inicio: g.inicio, casa: g.casa, fora: g.fora })), { now: nowMs, leagues: before?.ligas, perLeague: 40, timeoutMs: 40_000, fetcher: options.fetcher });
  let added = 0;
  for (const g of open) {
    const state = states.get(g.id);
    if (state?.fase !== "post" || state.detalhe !== "FT" || !state.golos || isCup(g.liga)) continue;
    jogos[g.id] = { inicio: g.inicio, golos: state.golos, fonte: state.fonte };
    added += 1;
  }
  const ligas = { ...before?.ligas, ...learnedLeagues() };
  if (added || Object.keys(ligas).length !== Object.keys(before?.ligas ?? {}).length || Object.keys(jogos).length !== Object.keys(before?.jogos ?? {}).length)
    write("abertos/finais.json", { em: now.toISOString(), credito: LIVE_SOURCE.url, ligas, jogos } satisfies FinalsFile);
  const late = open.filter((g) => nowMs - Date.parse(g.inicio) > 3 * 3_600_000 && !Object.hasOwn(jogos, g.id)).length;
  log(`resultados finais: ${added} novos, ${late} por encontrar, ${Object.keys(ligas).length} campeonatos reconhecidos${liveTrouble() ? ` · ${liveTrouble()}` : ""}`);
  return games.map((g) => (!g.resultado && Object.hasOwn(jogos, g.id) ? { ...g, resultado: jogos[g.id].golos } : g));
}
