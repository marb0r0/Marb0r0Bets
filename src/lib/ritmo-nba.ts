/** O que cada jogador da NBA ou da NHL já tinha feito no fim de cada período, tirado do relato do jogo. */
import type { PlayerGame } from "./especiais.ts";

/** Pontos, triplos, ressaltos e assistências, pela ordem de `PLAYER_STATS.nba`, no fim do 1.º, 2.º e 3.º períodos. */
export type QuarterGame = { at: number; casa: string; fora: string; /** Pontos de cada equipa no fim de cada período. */ m: Array<[number, number]>; j: Record<string, number[][]> };
type Play = { id?: string; text?: string; type?: { text?: string; abbreviation?: string }; scoringPlay?: boolean; scoreValue?: number; period?: { number?: number; displayValue?: string }; homeScore?: number; awayScore?: number; participants?: Array<{ type?: string; athlete?: { id?: string } }> };
export function readQuarters(raw: unknown, box: PlayerGame): QuarterGame | null {
  const plays = (raw as { plays?: Play[] } | null)?.plays;
  if (!Array.isArray(plays) || plays.length < 200) return null;
  const now = new Map<string, number[]>(), out: QuarterGame = { at: box.at, casa: box.lados[0].eq, fora: box.lados[1].eq, m: [], j: {} };
  const add = (id: string | undefined, stat: number, value: number) => { if (id) { const own = now.get(id) ?? [0, 0, 0, 0]; own[stat] += value; now.set(id, own); } };
  let period = 1, score: [number, number] = [0, 0];
  const close = () => { out.m.push(score); for (const [id, v] of now) (out.j[id] ??= [])[period - 1] = [...v]; };
  for (const p of plays) {
    const at = p.period?.number ?? period;
    while (at > period) { if (period <= 3) close(); period += 1; }
    const [first, second] = (p.participants ?? []).map((x) => x.athlete?.id);
    if (p.scoringPlay && p.scoreValue) {
      add(first, 0, p.scoreValue);
      if (p.scoreValue === 3) add(first, 1, 1);
      if (second && /assist/i.test(p.text ?? "")) add(second, 3, 1);
    } else if (/rebound/i.test(p.type?.text ?? "") && !/team/i.test(p.text ?? "")) add(first, 2, 1);
    if (typeof p.homeScore === "number" && typeof p.awayScore === "number") score = [p.homeScore, p.awayScore];
  }
  if (out.m.length !== 3) return null;
  // O relato tem de bater certo com a tabela final: um lance em falta ensinava o ritmo errado.
  const lines = box.lados.flatMap((s) => s.j), wrong = lines.filter(([id, , , , v]) => v.some((x, i) => Math.abs(x - (now.get(id)?.[i] ?? 0)) > 0)).length;
  if (wrong > Math.max(1, lines.length * 0.1)) return null;
  for (const id of Object.keys(out.j)) out.j[id] = [0, 1, 2].map((i) => out.j[id][i] ?? [0, 0, 0, 0]);
  return out;
}

/** NHL: remates à baliza de cada jogador no fim do 1.º e do 2.º períodos. Bloqueados e ao lado não contam. */
export function readPeriods(raw: unknown, box: PlayerGame): QuarterGame | null {
  const plays = (raw as { plays?: Play[] } | null)?.plays;
  if (!Array.isArray(plays) || plays.length < 80) return null;
  const now = new Map<string, number>(), out: QuarterGame = { at: box.at, casa: box.lados[0].eq, fora: box.lados[1].eq, m: [], j: {} };
  let period = 1, score: [number, number] = [0, 0];
  for (const p of plays) {
    const at = p.period?.number ?? period;
    while (at > period) { if (period <= 2) { out.m.push(score); for (const [id, v] of now) (out.j[id] ??= [])[period - 1] = [v]; } period += 1; }
    const kind = `${p.type?.abbreviation ?? ""} ${p.type?.text ?? ""}`;
    // Os remates do desempate por penáltis não entram na tabela; os de um segundo prolongamento entram.
    if ((at < 5 || /ot|over/i.test(p.period?.displayValue ?? "")) && (p.scoringPlay || (/shot/i.test(kind) && !/block|miss|attempt|penalty/i.test(kind)))) { const own = (p.participants ?? []).find((x) => /shooter|scorer/i.test(x.type ?? "")) ?? p.participants?.[0], id = own?.athlete?.id; if (id) now.set(id, (now.get(id) ?? 0) + 1); }
    if (typeof p.homeScore === "number" && typeof p.awayScore === "number") score = [p.homeScore, p.awayScore];
  }
  if (out.m.length !== 2) return null;
  const lines = box.lados.flatMap((s) => s.j), wrong = lines.filter(([id, , , , v]) => (v[0] ?? 0) !== (now.get(id) ?? 0)).length;
  if (wrong > Math.max(1, lines.length * 0.1)) return null;
  for (const id of Object.keys(out.j)) out.j[id] = [0, 1].map((i) => out.j[id][i] ?? [0]);
  return out;
}
