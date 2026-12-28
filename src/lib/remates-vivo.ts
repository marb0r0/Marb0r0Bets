/**
 * O que os remates já feitos dizem sobre os golos que faltam. Só entra nas contas ao vivo depois de melhorar a previsão
 * em jogos que não conhecia; a prova repete-se em cada recolha.
 */
import { remainingGoals } from "./live-model.ts";

export type ShotPace = { /** Remates por cada golo esperado antes do jogo. */ porGolo: number; /** Parte dos remates já feita em cada minuto. */ curva: number[]; a: number; b: number; /** Já passou na prova dos golos que faltam. */ pronto: boolean; ligado: boolean; /** Erro a menos por mil, em jogos que não conhecia, e a margem de 95%. */ ganho: number; margem: number; jogos: number };
/** Golos e remates são marcas `minuto*2+lado`. */
export type ShotGame = { at: number; prior: [number, number]; golos: ReadonlyArray<readonly [minute: number, side: 0 | 1]>; vermelhos: ReadonlyArray<readonly [minute: number, side: 0 | 1]>; remates: readonly number[] };
const HOLD = 6, MINUTES = [20, 30, 40, 45, 55, 60, 65, 70, 75], FOLDS = 5, START = 0.35, MIN_GAMES = 1500, MIN_TRAIN = 300;
/**
 * A prova mede golos que faltam, e não cada aposta que sai. Por isso não se liga sozinho: quando `pronto` aparecer no
 * registo da recolha, medem-se primeiro os tipos de aposta com os remates dentro e só depois se muda isto.
 */
const APPROVED = false;
/** Mais exigente do que o habitual, porque se olha para isto todos os dias. */
const SURE = 2.3;
let current: ShotPace | null = null;
export const isShotPace = (raw: unknown): raw is ShotPace => { const s = raw as Partial<ShotPace> | null; return Boolean(s && Array.isArray(s.curva) && s.curva.length === 91 && [s.a, s.b, s.porGolo].every((v) => typeof v === "number" && Number.isFinite(v)) && Math.abs(s.b!) < 1); };
export const setShotPace = (value: unknown): void => { current = isShotPace(value) && value.ligado ? value : null; };
const surprise = (shots: number, prior: number, minute: number, s: Pick<ShotPace, "porGolo" | "curva">) => Math.log((shots + HOLD) / (prior * s.porGolo * (s.curva[Math.min(90, Math.max(0, Math.round(minute)))] ?? 1) + HOLD));
/** Por quanto multiplicar os golos que faltam a uma equipa. Um, enquanto não estiver provado. */
export function shotLift(shots: number | undefined, prior: number, minute: number): number {
  if (!current || shots === undefined || minute < 20 || !(prior > 0)) return 1;
  return Math.min(1.35, Math.max(0.75, Math.exp(current.a + current.b * surprise(shots, prior, minute, current))));
}

type Row = { game: number; y: number; mu: number; shots: number; prior: number; minute: number };
function rowsOf(games: readonly ShotGame[], from = 0): Row[] {
  return games.flatMap((g, i) => MINUTES.flatMap((minute): Row[] => {
    if (g.vermelhos.some(([m]) => m <= minute)) return [];
    const seen = ([0, 1] as const).map((s) => g.golos.filter(([m, side]) => side === s && m <= minute).length), all = ([0, 1] as const).map((s) => g.golos.filter(([, side]) => side === s).length);
    const mu = remainingGoals({ prior: { home: g.prior[0], away: g.prior[1] }, priorSource: "odds", minute, score: { home: seen[0], away: seen[1] }, evidence: { reds: { home: 0, away: 0 } } });
    return ([0, 1] as const).map((s) => ({ game: from + i, y: all[s] - seen[s], mu: s ? mu.away : mu.home, shots: g.remates.filter((m) => m % 2 === s && m >> 1 <= minute).length, prior: g.prior[s], minute }));
  }));
}
function shape(games: readonly ShotGame[]): Pick<ShotPace, "porGolo" | "curva"> {
  const at = Array.from({ length: 91 }, () => 0);
  let shots = 0, goals = 0;
  for (const g of games) { goals += g.prior[0] + g.prior[1]; for (const m of g.remates) { at[Math.min(90, m >> 1)] += 1; shots += 1; } }
  let run = 0;
  return { porGolo: Number((shots / Math.max(1, goals)).toFixed(3)), curva: at.map((v) => Number(((run += v) / Math.max(1, shots)).toFixed(4))) };
}
/** Regressão de Poisson com os golos que a app já esperava como ponto de partida. */
function fit(rows: readonly Row[], s: Pick<ShotPace, "porGolo" | "curva">): [a: number, b: number] {
  const xs = rows.map((r) => surprise(r.shots, r.prior, r.minute, s));
  let a = 0, b = 0;
  for (let step = 0; step < 25; step++) {
    let ga = 0, gb = 0, haa = 1e-6, hab = 0, hbb = 1e-6;
    rows.forEach((r, i) => { const x = xs[i], m = r.mu * Math.exp(a + b * x), e = r.y - m; ga += e; gb += e * x; haa += m; hab += m * x; hbb += m * x * x; });
    const det = haa * hbb - hab * hab, da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-7) break;
  }
  return [a, b];
}
/** Aprende nos jogos mais antigos e mede nos seguintes, cinco vezes; o que se usa aprende-se com todos. */
export function learnShotPace(input: readonly ShotGame[], approved = APPROVED): ShotPace | null {
  const games = [...input].sort((x, y) => x.at - y.at), n = games.length;
  if (n < MIN_TRAIN / START) return null;
  const gains = new Map<number, number[]>(), cut = (i: number) => Math.floor(n * (START + ((1 - START) * i) / FOLDS));
  for (let i = 0; i < FOLDS; i++) {
    const train = games.slice(0, cut(i)), s = shape(train), [a, b] = fit(rowsOf(train), s);
    for (const r of rowsOf(games.slice(cut(i), cut(i + 1)), cut(i))) { const d = a + b * surprise(r.shots, r.prior, r.minute, s); gains.set(r.game, [...(gains.get(r.game) ?? []), r.y * d - r.mu * (Math.exp(d) - 1)]); }
  }
  const per = [...gains.values()].map((g) => g.reduce((x, y) => x + y, 0) / g.length), mean = per.reduce((x, y) => x + y, 0) / per.length, error = Math.sqrt(per.reduce((x, y) => x + (y - mean) ** 2, 0) / (per.length - 1) / per.length);
  const s = shape(games), [a, b] = fit(rowsOf(games), s);
  const pronto = per.length >= MIN_GAMES && mean > SURE * error;
  return { ...s, pronto, a: Number(a.toFixed(4)), b: Number(b.toFixed(4)), ligado: approved && pronto, ganho: Number((mean * 1000).toFixed(2)), margem: Number((1960 * error).toFixed(2)), jogos: per.length };
}
