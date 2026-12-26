/** Os últimos avisos que chegaram a este aparelho, para se poder calar o que é a mais. */
import type { GameNews } from "./avisos-regras.ts";
import type { AnySport } from "./multi-sport-types.ts";
import { scoreText } from "./marcador.ts";

export type Notice = { em: number; titulo: string; texto: string; tipo: GameNews["kind"]; desporto?: AnySport };
const KEY = "marb0ro-avisos-recentes", MAX = 20;
const own = (): Notice[] => { try { const list = JSON.parse(window.localStorage.getItem(KEY) ?? "[]"); return Array.isArray(list) ? list : []; } catch { return []; } };
export function noteAlert({ game, kind, alert }: GameNews): void {
  const text = alert ? scoreText(alert) : { title: `${game.home.name} – ${game.away.name}`, body: `Está quase a começar. ${game.league}` };
  try { window.localStorage.setItem(KEY, JSON.stringify([{ em: Date.now(), titulo: text.title, texto: text.body, tipo: kind, desporto: game.sport } satisfies Notice, ...own()].slice(0, MAX))); } catch { /* sem espaço */ }
}
/** Junta os que chegaram com a app aberta e os que chegaram com ela fechada; o mesmo aviso só conta uma vez. */
export async function recentNotices(): Promise<Notice[]> {
  let closed: Notice[] = [];
  try { const hit = await (await caches.open("avisos-recentes")).match("/avisos-recentes.json"); const list = hit ? await hit.json() : []; if (Array.isArray(list)) closed = list; } catch { /* sem cache neste navegador */ }
  return mergeNotices([...own(), ...closed]);
}
export function mergeNotices(list: Notice[]): Notice[] {
  const out: Notice[] = [];
  for (const n of [...list].sort((a, b) => b.em - a.em)) if (!out.some((o) => o.titulo === n.titulo && o.tipo === n.tipo && Math.abs(o.em - n.em) < 10 * 60_000)) out.push(n);
  return out.slice(0, 10);
}
