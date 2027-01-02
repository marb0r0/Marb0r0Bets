/**
 * Cantos e remates durante o jogo. Parte do que se esperava antes de começar, vê quanto já houve até este minuto e diz
 * quanto falta. O ritmo dentro do jogo aprende-se com o minuto de cada lance; cada tipo só sai depois de cumprir o
 * prometido em jogos que ainda não conhecia.
 */
import { candidateOf, closed, ladder, note, proven, type BandId, type Candidate, type Cells, type NextGame, type Stat, type TeamModel } from "./especiais.ts";
import type { Pace, PaceStat } from "./ritmo.ts";

export const PACE_STATS: readonly PaceStat[] = ["cantos", "remates", "alvo"];
/** Quanto pesa o que se esperava contra o que já se viu, e quanto mais ataca quem está a perder. */
export const TRUST: Record<PaceStat, number> = { cantos: 30, remates: 30, alvo: 14 };
export const CHASE: Record<PaceStat, number> = { cantos: 0.2, remates: 0.2, alvo: 0.15 };
export type Curve = number[];
/** Parte do total que já aconteceu ao fim de cada minuto, de 0 a 90. */
export class PaceCurve {
  private readonly at = Array.from({ length: 91 }, () => 1.1);
  games = 0;
  learn(marks: readonly number[]): void { this.games += 1; for (const m of marks) this.at[Math.min(90, m >> 1)] += 1; }
  curve(): Curve { const sum = this.at.slice(1).reduce((s, v) => s + v, 0); let run = 0; return this.at.map((v, i) => { if (i) run += v; return Number((run / sum).toFixed(5)); }); }
}
/** Os jogos destas datas serviram para medir o efeito de jogar com menos um: não podem servir também de prova. */
export const DOWN_FROM = Date.UTC(2026, 10, 1), DOWN_TO = Date.UTC(2026, 11, 29);
/** Com menos um: quanto baixa o ritmo dessa equipa e quanto sobe o da outra. */
export const DOWN: Record<PaceStat, readonly [short: number, full: number]> = { cantos: [0.42, 0.42], remates: [0.5, 0.39], alvo: [0.7, 0.41] };
export type LiveCount = { minuto: number; vistos: [number, number]; golos: [number, number]; vermelhos?: [number, number] };
/** Quanto se espera ainda de cada equipa. */
export function remaining(stat: PaceStat, means: readonly [number, number], curve: Curve, { minuto, vistos, golos, vermelhos = [0, 0] }: LiveCount, acerto = 1): [number, number] {
  const share = curve[Math.max(0, Math.min(90, minuto))] ?? 1, k = TRUST[stat];
  return ([0, 1] as const).map((s) => {
    const mean = means[s], pace = (k + vistos[s]) / (k + mean * share), behind = Math.sign(golos[1 - s] - golos[s]), less = vermelhos[s] - vermelhos[1 - s], down = less > 0 ? -DOWN[stat][0] * less : less < 0 ? -DOWN[stat][1] * less : 0;
    return mean * (1 - share) * pace * Math.exp(CHASE[stat] * behind + down) * acerto;
  }) as [number, number];
}
export type PaceBet = { estat: Stat; quem: "casa" | "fora" | "jogo"; lado: "mais" | "menos"; meta: number; p: number; band: BandId; falta: number };
/** Os jogos com expulsões têm a sua própria prova. */
export const paceKey = (b: Pick<PaceBet, "estat" | "quem" | "lado" | "band">, dez = false): string => `${dez ? "dez" : "vivo"}|${b.estat}|${b.quem === "jogo" ? "jogo" : "equipa"}|${b.lado}|${b.band}`;
/** Folga à volta da média e, com `x|`, a correção de quem previu sempre a menos ou a mais. */
export type Spreads = Record<string, number>;
export const spreadKey = (stat: PaceStat, quem: string) => `${stat}|${quem === "jogo" ? "jogo" : "equipa"}`;
/** As linhas possíveis com o que já se viu, uma por faixa. */
export function paceBets(stat: PaceStat, means: readonly [number, number], curve: Curve, count: LiveCount, spreads: Spreads): PaceBet[] {
  const [h, a] = remaining(stat, means, curve, count, spreads[`x|${stat}`]);
  return ([["casa", h, count.vistos[0]], ["fora", a, count.vistos[1]], ["jogo", h + a, count.vistos[0] + count.vistos[1]]] as const).flatMap(([quem, falta, seen]) => {
    const spread = spreads[spreadKey(stat, quem)] ?? 1.15, more = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], up = ladder(falta, spread, more), down = ladder(falta, spread, more, true);
    return [...up.map((x): PaceBet => ({ estat: stat, quem, lado: "mais", falta, p: x.p, band: x.band, meta: seen + x.meta })), ...down.map((x): PaceBet => ({ estat: stat, quem, lado: "menos", falta, p: x.p, band: x.band, meta: seen + x.meta }))];
  });
}
/** Minutos em que se mede: os mesmos em que se pode falar. */
const MOMENTS = [15, 25, 35, 45, 55, 65, 75], START = 150;
export type Known = { pace: Pace; golos: ReadonlyArray<[minute: number, side: 0 | 1]>; vermelhos?: ReadonlyArray<[minute: number, side: 0 | 1]>; means: Partial<Record<PaceStat, [number, number]>> };
const upTo = (marks: readonly number[], minute: number): [number, number] => { let h = 0, a = 0; for (const m of marks) if (m >> 1 <= minute) { if (m % 2) a += 1; else h += 1; } return [h, a]; };
/** Vê os jogos pela ordem em que se jogaram: mede cada previsão antes de aprender com o jogo. */
export function learnPace(games: readonly Known[]): { curvas: Record<PaceStat, Curve>; folgas: Spreads; prova: Cells; jogos: number } {
  const curves = Object.fromEntries(PACE_STATS.map((s) => [s, new PaceCurve()])) as Record<PaceStat, PaceCurve>, gaps = new Map<string, { gap: number; said: number }>(), bias = new Map<PaceStat, [seen: number, said: number]>(), cells: Cells = {};
  const spreads = (): Spreads => ({
    ...Object.fromEntries([...gaps].map(([k, g]) => [k, Number(Math.max(1, (g.gap + 1.15 * 200) / (g.said + 200)).toFixed(3))])),
    ...Object.fromEntries([...bias].map(([k, [seen, said]]) => [`x|${k}`, Number(Math.min(1.12, Math.max(0.9, (seen + 400) / (said + 400))).toFixed(3))])),
  });
  let jogos = 0;
  for (const { pace, golos, vermelhos = [], means } of [...games].sort((a, b) => a.pace.at - b.pace.at)) {
    const now = spreads();
    let measured = false;
    for (const stat of PACE_STATS) {
      const marks = pace[stat], mean = means[stat], line = curves[stat];
      if (!marks) continue;
      if (mean && line.games >= START) {
        const curve = line.curve(), all = upTo(marks, 90);
        measured = true;
        for (const minuto of MOMENTS) {
          const vistos = upTo(marks, minuto), tally = (list: Known["golos"]) => list.reduce<[number, number]>((s, [m, side]) => { if (m <= minuto) s[side] += 1; return s; }, [0, 0]), reds = tally(vermelhos), short = reds[0] !== reds[1], count = { minuto, vistos, golos: tally(golos), vermelhos: reds };
          const settle = (b: PaceBet) => { const end = b.quem === "casa" ? all[0] : b.quem === "fora" ? all[1] : all[0] + all[1]; note(cells, paceKey(b, short), b.p, b.lado === "mais" ? end >= b.meta : end <= b.meta); };
          // A folga e a correção vêm só dos jogos de onze contra onze. Dez contra dez e dois a menos ficam de fora.
          if (short ? Math.abs(reds[0] - reds[1]) !== 1 || (pace.at >= DOWN_FROM && pace.at < DOWN_TO) : reds[0] > 0) continue;
          if (short) { for (const b of paceBets(stat, mean, curve, count, now)) settle(b); continue; }
          const [h, a] = remaining(stat, mean, curve, count, now[`x|${stat}`]), raw = remaining(stat, mean, curve, count), sum = bias.get(stat) ?? [0, 0];
          bias.set(stat, [sum[0] + all[0] + all[1] - vistos[0] - vistos[1], sum[1] + raw[0] + raw[1]]);
          for (const b of paceBets(stat, mean, curve, count, now)) settle(b);
          for (const [key, seen, said] of [["equipa", all[0] - vistos[0], h], ["equipa", all[1] - vistos[1], a], ["jogo", all[0] + all[1] - vistos[0] - vistos[1], h + a]] as const) { const g = gaps.get(spreadKey(stat, key)) ?? { gap: 0, said: 0 }; gaps.set(spreadKey(stat, key), { gap: g.gap + (seen - said) ** 2, said: g.said + said }); }
        }
        // Cantos antes do minuto 10: a única que se dá antes do jogo.
        if (stat === "cantos") for (const b of earlyBets(mean, curve)) { const [x, y] = upTo(marks, 10), seen = b.quem === "casa" ? x : b.quem === "fora" ? y : x + y; note(cells, earlyKey(b), b.p, b.lado === "mais" ? seen >= b.meta : seen <= b.meta); }
      }
      line.learn(marks);
    }
    if (measured) jogos += 1;
  }
  return { curvas: Object.fromEntries(PACE_STATS.map((s) => [s, curves[s].curve()])) as Record<PaceStat, Curve>, folgas: spreads(), prova: closed(cells), jogos };
}
export const EARLY = 10;
export const earlyKey = (b: Pick<PaceBet, "quem" | "lado" | "band">): string => `equipas|cedo|${b.quem === "jogo" ? "jogo" : "equipa"}|${b.lado}|${b.band}`;
/** Cantos até ao minuto 10, antes de o jogo começar. */
export function earlyBets(means: readonly [number, number], curve: Curve): PaceBet[] {
  const share = curve[EARLY] ?? 0;
  return ([["casa", means[0] * share], ["fora", means[1] * share], ["jogo", (means[0] + means[1]) * share]] as const).flatMap(([quem, falta]) => [
    ...ladder(falta, 1.1, [1, 2, 3]).map((x): PaceBet => ({ estat: "cedo", quem, lado: "mais", falta, ...x })), ...ladder(falta, 1.1, [1, 2, 3], true).map((x): PaceBet => ({ estat: "cedo", quem, lado: "menos", falta, ...x })),
  ]);
}
const AT: Record<PaceStat, number> = { alvo: 0, remates: 1, cantos: 2 };
export function meansOf(model: TeamModel, casa: string, fora: string, dif?: number): Partial<Record<PaceStat, [number, number]>> {
  return Object.fromEntries(PACE_STATS.flatMap((s) => { const m = model.means(AT[s], casa, fora, dif); return m ? [[s, [Number(m[0].toFixed(2)), Number(m[1].toFixed(2))]]] : []; }));
}
const RECENT = 60 * 86_400_000;
/** Campeonatos em que a fonte tem dito o minuto dos cantos. Nos outros a aposta publicava-se e ficava sem resultado. */
export function timedCornerLeagues(paces: readonly Pick<Pace, "at" | "liga" | "cantos">[], now: number, least = 5): Set<string> {
  const seen = new Map<string, [games: number, timed: number]>();
  for (const p of paces) if (p.at <= now && now - p.at < RECENT) { const [n, t] = seen.get(p.liga) ?? [0, 0]; seen.set(p.liga, [n + 1, t + (p.cantos ? 1 : 0)]); }
  return new Set([...seen].filter(([, [n, t]]) => t >= least && t / n >= 0.8).map(([liga]) => liga));
}
export function earlyCandidates(g: NextGame, means: readonly [number, number], curve: Curve, prova: Cells): Candidate[] {
  return earlyBets(means, curve).flatMap((b) => { const cell = prova[earlyKey(b)]; return proven(cell) ? [candidateOf(g, { ...b, mean: b.falta }, cell!, `Contamos com ${b.falta.toFixed(1).replace(".", ",")} cantos até ao minuto 10.`)] : []; });
}
