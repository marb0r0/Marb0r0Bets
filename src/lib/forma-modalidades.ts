/** Últimos jogos e confrontos diretos de um jogo das outras modalidades, pedidos só quando se abre o cartão. */
import { HISTORY_LEAGUES } from "./ligas-modalidades.ts";
import type { MultiSportEvent } from "./multi-sport-types.ts";
import { timeoutSignal } from "./timeout-signal.ts";

export type FormGame = { em: string; contra: string; casa: boolean; marcou: number; sofreu: number };
export type SportForm = { casa: FormGame[]; fora: FormGame[]; confrontos: Array<{ em: string; casa: string; fora: string; pontos: [number, number] }> };
const cache = new Map<string, Promise<SportForm | null>>();

export function fetchSportForm(event: MultiSportEvent): Promise<SportForm | null> {
  const [league, home, away] = event.slugs ? ["mundo", ...event.slugs] : [event.espnSlug ?? "", event.home, event.away];
  if (league !== "mundo" && !HISTORY_LEAGUES.some((l) => l.slug === league)) return Promise.resolve(null);
  const known = cache.get(event.id);
  if (known) return known;
  const task = (async () => {
    try {
      const query = new URLSearchParams({ liga: league, casa: home, fora: away, inicio: event.start });
      const response = await fetch(`/api/modalidades?${query}`, { headers: { accept: "application/json" }, signal: timeoutSignal(12_000) });
      if (!response.ok) throw new Error(String(response.status));
      return ((await response.json()) as { forma?: SportForm | null }).forma ?? null;
    } catch {
      cache.delete(event.id);
      return null;
    }
  })();
  cache.set(event.id, task);
  return task;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
/** "jogou ontem", "2 dias de descanso". Só interessa quando o descanso é curto. */
export function restLabel(last: string | undefined, start: string): string | null {
  if (!last) return null;
  const days = Math.round((Date.parse(day(start)) - Date.parse(day(last))) / 86_400_000) - 1;
  return days < 0 ? null : days === 0 ? "jogou na véspera" : days === 1 ? "1 dia de descanso" : days <= 7 ? `${days} dias de descanso` : "mais de uma semana sem jogar";
}
