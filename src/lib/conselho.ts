/**
 * Conselho de especialistas: cada um olha para uma coisa e diz, em golos, quem é mais forte e quantos golos espera.
 *
 * O modelo base continua a mandar. O conselho aprende quanto deve ouvir cada especialista e afasta a previsão do
 * modelo nessa medida. Em cada dia os pesos são reaprendidos com os jogos que já acabaram e testados em jogos
 * posteriores aos que serviram para os aprender. Um grupo de campeonatos só usa o conselho enquanto esse teste
 * mostrar que melhora; quando deixa de mostrar, volta sozinho ao modelo base.
 */
import { hasClubElo, isClubCup } from "./club-elo.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";

export type ExpertKind = "forca" | "golos";
export type Expert = { id: string; nome: string; ve: string; tipo: ExpertKind };
const force = (id: string, nome: string, ve: string): Expert => ({ id, nome, ve, tipo: "forca" });
const goals = (id: string, nome: string, ve: string): Expert => ({ id, nome, ve, tipo: "golos" });
export const EXPERTS: readonly Expert[] = [
  force("elo", "Provas todas", "campeonato, taças e Europa juntos"),
  force("pi", "Casa e fora", "força separada em casa e fora"),
  force("recente", "Forma recente", "diferença de golos dos últimos jogos"),
  force("fundo", "Época longa", "diferença de golos de muitos jogos"),
  force("campo", "Fator campo", "quem muda mais entre casa e fora"),
  force("cantos", "Domínio em cantos", "quem empurra o adversário para trás"),
  force("remates", "Volume de remates", "quem remata mais do que deixa rematar"),
  force("baliza", "Pontaria", "remates à baliza a favor e contra"),
  force("justo", "Vitórias apertadas", "resultados sem contar goleadas"),
  force("pontos", "Pontos", "só ganhar, empatar ou perder"),
  force("embalo", "Embalo", "se tem rendido acima do esperado"),
  force("descanso", "Descanso", "dias desde o último jogo"),
  goals("golos-agora", "Golos recentes", "golos nos últimos jogos das duas"),
  goals("golos-fundo", "Golos de época", "golos em muitos jogos"),
  goals("ritmo", "Ritmo de remates", "remates dos dois lados"),
  goals("perigo", "Remates à baliza", "remates à baliza dos dois lados"),
  goals("cantos-total", "Cantos do jogo", "cantos dos dois lados"),
  goals("abertos", "Jogos abertos", "jogos em que marcam as duas"),
  goals("fechados", "Balizas fechadas", "jogos sem sofrer"),
  goals("liga", "Hábito do campeonato", "média de golos recente da prova"),
];
const FORCE = EXPERTS.filter((x) => x.tipo === "forca").length, COUNT = EXPERTS.length;
export type CouncilGroup = "campeonatos" | "novos" | "tacas";
export const GROUPS: ReadonlyArray<{ id: CouncilGroup; nome: string }> = [
  { id: "campeonatos", nome: "Campeonatos principais" }, { id: "novos", nome: "Campeonatos novos" }, { id: "tacas", nome: "Taças e provas europeias" },
];
export const groupOf = (leagueId: string): CouncilGroup => (isClubCup(leagueId) ? "tacas" : hasClubElo(leagueId) ? "campeonatos" : "novos");

const DAY = 86_400_000, MIN_TEAM = 5, MIN_ROWS = 30;
type Value = { v: number; n: number };
const short = (value: number) => Number(value.toFixed(3));
/** Nota de cada equipa numa medida, ajustada ao adversário. */
class Rating {
  private teams = new Map<string, Value>();
  private base: number;
  rows = 0;
  private readonly rate: number;
  private readonly sum: boolean;
  constructor(rate: number, sum: boolean, base = 0) { this.rate = rate; this.sum = sum; this.base = base; }
  value(home: string, away: string): number { return this.base + (this.teams.get(home)?.v ?? 0) + (this.sum ? 1 : -1) * (this.teams.get(away)?.v ?? 0); }
  add(home: string, away: string, seen: number): void {
    const error = seen - this.value(home, away);
    this.rows += 1;
    this.base += error / Math.max(20, Math.min(this.rows, 300));
    const move = (team: string, side: number) => {
      const old = this.teams.get(team) ?? { v: 0, n: 0 };
      this.teams.set(team, { v: old.v + side * this.rate * (this.sum ? 1 : 1 + 2 * Math.exp(-old.n / 6)) * error, n: old.n + 1 });
    };
    move(home, 1); move(away, this.sum ? 1 : -1);
  }
  save(team: string): number[] { const x = this.teams.get(team); return [short(x?.v ?? 0)]; }
  saveBase(): number[] { return [short(this.base), this.rows]; }
  load(team: string, [v]: number[]): void { if (v) this.teams.set(team, { v, n: 99 }); }
  loadBase([base, rows]: number[]): void { this.base = base; this.rows = rows; }
}
/** Pi-ratings (Constantinou e Fenton, 2013): uma nota em casa e outra fora. */
class PiRating {
  private teams = new Map<string, [number, number]>();
  private goals = (x: number) => Math.sign(x) * (10 ** (Math.abs(x) / 3) - 1);
  private of = (team: string): [number, number] => this.teams.get(team) ?? [0, 0];
  value(home: string, away: string): number { return this.goals(this.of(home)[0]) - this.goals(this.of(away)[1]); }
  save(team: string): number[] { return this.of(team).map(short); }
  load(team: string, [h, a]: number[]): void { this.teams.set(team, [h, a]); }
  add(home: string, away: string, diff: number): void {
    const h = this.of(home), a = this.of(away), error = diff - this.value(home, away), step = 3 * Math.log10(1 + Math.abs(error)) * Math.sign(error) * 0.054;
    this.teams.set(home, [h[0] + step, h[1] + step * 0.79]);
    this.teams.set(away, [a[0] - step * 0.79, a[1] - step]);
  }
}
class FieldRating {
  private notes = new Map<string, number>();
  private base = 0;
  private rows = 0;
  private of = (key: string) => this.notes.get(key) ?? 0;
  value(home: string, away: string): number { return this.base + this.of(`c${home}`) - this.of(`f${away}`); }
  save(team: string): number[] { return [short(this.of(`c${team}`)), short(this.of(`f${team}`))]; }
  saveBase(): number[] { return [short(this.base), this.rows]; }
  load(team: string, [c, f]: number[]): void { this.notes.set(`c${team}`, c); this.notes.set(`f${team}`, f); }
  loadBase([base, rows]: number[]): void { this.base = base; this.rows = rows; }
  add(home: string, away: string, diff: number): void {
    const error = diff - this.value(home, away);
    this.rows += 1;
    this.base += error / Math.max(20, Math.min(this.rows, 300));
    for (const [key, part] of [[`c${home}`, 0.05], [`f${home}`, 0.02], [`f${away}`, -0.05], [`c${away}`, -0.02]] as const) this.notes.set(key, this.of(key) + part * error);
  }
}

export type SavedState = { base: number[]; equipas: Record<string, number[]> };
/** Tudo o que os especialistas sabem de um campeonato, jogo a jogo. */
export class CouncilState {
  private pi = new PiRating();
  private field = new FieldRating();
  private diff = { recente: new Rating(0.12, false), fundo: new Rating(0.03, false), cantos: new Rating(0.05, false), remates: new Rating(0.05, false), baliza: new Rating(0.05, false), justo: new Rating(0.05, false), pontos: new Rating(0.05, false) };
  private sum = { agora: new Rating(0.08, true, 2.65), fundo: new Rating(0.02, true, 2.65), ritmo: new Rating(0.04, true, 24), perigo: new Rating(0.04, true, 9), cantos: new Rating(0.04, true, 9.8), abertos: new Rating(0.04, true, 0.52), fechados: new Rating(0.04, true, 0.48) };
  private pace = new Map<string, { form: number; last: number; games: number }>();
  private recentGoals = 2.65;

  /** Opiniões em bruto; `null` quando o especialista não tem dados que cheguem. O Elo vem de fora. */
  read(home: string, away: string, at: number, elo: number | null): Array<number | null> {
    const h = this.pace.get(home), a = this.pace.get(away), rest = (x?: { last: number }) => (x ? Math.min(10, (at - x.last) / DAY) : 7);
    const known = (rating: Rating) => (rating.rows >= MIN_ROWS ? rating.value(home, away) : null);
    const { diff, sum } = this;
    return [
      elo, this.pi.value(home, away), diff.recente.value(home, away), diff.fundo.value(home, away), this.field.value(home, away), known(diff.cantos), known(diff.remates), known(diff.baliza),
      diff.justo.value(home, away), diff.pontos.value(home, away), (h?.form ?? 0) - (a?.form ?? 0), rest(h) - rest(a),
      sum.agora.value(home, away), sum.fundo.value(home, away), known(sum.ritmo), known(sum.perigo), known(sum.cantos), sum.abertos.value(home, away), sum.fechados.value(home, away), this.recentGoals,
    ];
  }
  /** Notas das equipas ativas, para o servidor não ter de reler o histórico todo. */
  save(now: number): SavedState {
    const parts = [...Object.values(this.diff), ...Object.values(this.sum)], equipas: SavedState["equipas"] = {};
    for (const [team, x] of this.pace) if (x.games >= MIN_TEAM && now - x.last < 250 * DAY) {
      equipas[team] = [Math.round(x.last / DAY * 100) / 100, x.games, short(x.form), ...this.pi.save(team), ...this.field.save(team), ...parts.flatMap((r) => r.save(team))];
    }
    return { base: [short(this.recentGoals), ...this.field.saveBase(), ...parts.flatMap((r) => r.saveBase())], equipas };
  }
  static from({ base, equipas }: SavedState): CouncilState {
    const state = new CouncilState(), parts = [...Object.values(state.diff), ...Object.values(state.sum)];
    state.recentGoals = base[0];
    state.field.loadBase(base.slice(1, 3));
    parts.forEach((r, i) => r.loadBase(base.slice(3 + i * 2, 5 + i * 2)));
    for (const [team, v] of Object.entries(equipas)) {
      state.pace.set(team, { last: v[0] * DAY, games: v[1], form: v[2] });
      state.pi.load(team, v.slice(3, 5)); state.field.load(team, v.slice(5, 7));
      parts.forEach((r, i) => r.load(team, [v[7 + i]]));
    }
    return state;
  }
  games(team: string): number { return this.pace.get(team)?.games ?? 0; }
  add(g: HistoricalMatchResult): void {
    const { home, away } = g, at = Date.parse(g.kickoff), d = g.homeGoals - g.awayGoals, t = g.homeGoals + g.awayGoals, surprise = d - this.diff.fundo.value(home, away);
    const pair = (x: unknown, y: unknown): [number, number] | null => (typeof x === "number" && typeof y === "number" ? [x, y] : null);
    for (const [team, side] of [[home, 1], [away, -1]] as const) {
      const old = this.pace.get(team) ?? { form: 0, last: at, games: 0 };
      this.pace.set(team, { form: old.form * 0.75 + 0.25 * side * surprise, last: at, games: old.games + 1 });
    }
    this.pi.add(home, away, d); this.field.add(home, away, d);
    this.diff.recente.add(home, away, d); this.diff.fundo.add(home, away, d);
    this.diff.justo.add(home, away, Math.sign(d) * Math.min(2, Math.abs(d))); this.diff.pontos.add(home, away, Math.sign(d));
    this.sum.agora.add(home, away, t); this.sum.fundo.add(home, away, t);
    this.sum.abertos.add(home, away, Number(g.homeGoals > 0 && g.awayGoals > 0)); this.sum.fechados.add(home, away, Number(g.homeGoals === 0 || g.awayGoals === 0));
    this.recentGoals += (t - this.recentGoals) * 0.02;
    for (const [seen, gap, total] of [
      [pair(g.homeCorners, g.awayCorners), this.diff.cantos, this.sum.cantos], [pair(g.homeTotalShots, g.awayTotalShots), this.diff.remates, this.sum.ritmo], [pair(g.homeShotsOnTarget, g.awayShotsOnTarget), this.diff.baliza, this.sum.perigo],
    ] as const) if (seen) { gap.add(home, away, seen[0] - seen[1]); total.add(home, away, seen[0] + seen[1]); }
  }
}

/** Um jogo já acabado: o que o modelo base dizia, o que cada especialista dizia e o que aconteceu. */
export type CouncilRow = { at: number; gap: number; total: number; raw: Array<number | null>; h: number; a: number };
/** `a` e `b` passam a opinião para golos; `peso` é quanto o conselho a ouve. */
export type ExpertSetting = { a: number; b: number; peso: number };
export type GroupLesson = {
  ativa: boolean; jogos: number; especialistas: ExpertSetting[];
  /** Erro por jogo em vitórias, mais de 2,5 e ambas marcam, em jogos que não serviram para aprender. */
  teste: { jogos: number; antes: number; depois: number; de: number; a: number } | null;
};
export type CouncilHistory = Array<{ dia: string; grupo: CouncilGroup; ativa: boolean; ganho: number }>;
export type CouncilFile = { v: number; em: string; grupos: Record<CouncilGroup, GroupLesson>; diario: CouncilHistory };
export const COUNCIL_VERSION = 1;

/** O conselho corrige o modelo; não o substitui. */
const MAX_GAP = 0.6, MAX_TOTAL = 0.4;
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const usable = (total: number, gap: number) => Math.max(total, Math.abs(gap) + 0.3, 0.8);
/** Junta as opiniões ao modelo. Um especialista calado não conta. */
export function combine(gap: number, total: number, raw: ReadonlyArray<number | null>, settings: readonly ExpertSetting[]): [gap: number, total: number] {
  let g = gap, t = total;
  settings.forEach(({ a, b, peso }, i) => {
    const value = raw[i];
    if (!peso || value === null || value === undefined) return;
    if (i < FORCE) g += peso * (a + b * value - gap); else t += peso * (a + b * value - total);
  });
  g = gap + clamp(g - gap, MAX_GAP);
  return [g, usable(total + clamp(t - total, MAX_TOTAL), g)];
}

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880];
const RHO = -0.06;
/** Erro (logarítmico) da previsão nos três mercados de uma vez. */
export function gameLoss(gap: number, total: number, h: number, a: number): number {
  const t = usable(total, gap), x = Math.max(0.1, (t + gap) / 2), y = Math.max(0.1, (t - gap) / 2);
  const px = FACT.map((f, k) => (Math.exp(-x) * x ** k) / f), py = FACT.map((f, k) => (Math.exp(-y) * y ** k) / f);
  let sum = 0, result = 0, over = 0, both = 0;
  const won = Math.sign(h - a);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    let p = px[i] * py[j];
    if (i < 2 && j < 2) p *= i === 0 ? (j === 0 ? 1 - x * y * RHO : 1 + x * RHO) : j === 0 ? 1 + y * RHO : 1 - RHO;
    sum += p;
    if (Math.sign(i - j) === won) result += p;
    if (i + j > 2) over += p;
    if (i && j) both += p;
  }
  const loss = (p: number) => -Math.log(Math.max(1e-6, p / sum));
  return loss(result) + loss(h + a > 2 ? over : sum - over) + loss(h && a ? both : sum - both);
}

/** Resolve A·x = b por eliminação com pivô; A é simétrica e bem condicionada graças à penalização. */
function solve(matrix: number[][], vector: number[]): number[] {
  const n = vector.length, m = matrix.map((row, i) => [...row, vector[i]]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) if (r !== c) {
      const f = m[r][c] / m[c][c];
      if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

/** Passa cada opinião a golos e aprende quanto ouvir cada uma. `caution` puxa os pesos para zero. */
export function fitCouncil(rows: readonly CouncilRow[], caution: number): ExpertSetting[] {
  const lines = EXPERTS.map((_, i) => {
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const r of rows) {
      const x = r.raw[i];
      if (x === null || !Number.isFinite(x)) continue;
      const y = i < FORCE ? r.h - r.a : r.h + r.a;
      n += 1; sx += x; sy += y; sxx += x * x; sxy += x * y;
    }
    const spread = n * sxx - sx * sx;
    return n >= 200 && spread > 1e-6 ? { a: (sy - ((n * sxy - sx * sy) / spread) * sx) / n, b: (n * sxy - sx * sy) / spread, on: true } : { a: 0, b: 0, on: false };
  });
  const design = rows.map((r) => lines.map(({ a, b, on }, i) => { const x = r.raw[i]; return on && x !== null && Number.isFinite(x) ? a + b * x - (i < FORCE ? r.gap : r.total) : 0; }));
  let w = new Array<number>(COUNT).fill(0);
  // Newton sobre a verosimilhança de Poisson dos golos das duas equipas.
  for (let step = 0; step < 6; step++) {
    const grad = w.map((v) => 2 * caution * v), hess = w.map((_, i) => w.map((__, j) => (i === j ? 2 * caution : 0)));
    rows.forEach((r, k) => {
      const z = design[k];
      let g = r.gap, t = r.total;
      for (let i = 0; i < COUNT; i++) if (i < FORCE) g += w[i] * z[i]; else t += w[i] * z[i];
      t = usable(t, g);
      const x = Math.max(0.1, (t + g) / 2), y = Math.max(0.1, (t - g) / 2), dx = (1 - r.h / x) / 2, dy = (1 - r.a / y) / 2, hx = 1 / (4 * x), hy = 1 / (4 * y);
      const slope = z.map((v, i) => (i < FORCE ? v * (dx - dy) : v * (dx + dy)));
      for (let i = 0; i < COUNT; i++) {
        grad[i] += slope[i];
        if (!z[i]) continue;
        for (let j = 0; j <= i; j++) { const add = z[i] * z[j] * ((i < FORCE) === (j < FORCE) ? hx + hy : hx - hy); hess[i][j] += add; if (i !== j) hess[j][i] += add; }
      }
    });
    const move = solve(hess, grad);
    w = w.map((v, i) => v - move[i]);
    if (Math.max(...move.map(Math.abs)) < 1e-5) break;
  }
  const round = (v: number, digits: number) => Number(v.toFixed(digits));
  return lines.map(({ a, b }, i) => ({ a: round(a, 4), b: round(b, 4), peso: round(Math.max(-0.5, Math.min(0.5, w[i])), 4) }));
}

const CAUTIONS = [30, 100, 300, 1000], FOLDS = 8, FIRST = 2, MIN_TRAIN = 500, MIN_TEST = 600;
/**
 * Aprende e põe à prova. Cada fatia do calendário é prevista só com as anteriores; o conselho entra em uso se o
 * erro descer e o acaso não o explicar (intervalo de 95% todo abaixo de zero).
 */
export function learnGroup(input: readonly CouncilRow[]): GroupLesson {
  const rows = [...input].sort((a, b) => a.at - b.at), none = { ativa: false, jogos: rows.length, especialistas: EXPERTS.map(() => ({ a: 0, b: 0, peso: 0 })), teste: null };
  if (rows.length < MIN_TRAIN) return none;
  const cut = (f: number) => Math.floor((rows.length * f) / FOLDS);
  let best: { caution: number; gains: number[]; before: number } | null = null;
  for (const caution of CAUTIONS) {
    const gains: number[] = [];
    let before = 0;
    for (let f = FIRST; f < FOLDS; f++) {
      const from = cut(f), start = rows[from]?.at ?? 0, train = rows.filter((r) => r.at < start);
      if (train.length < MIN_TRAIN) continue;
      const settings = fitCouncil(train, caution);
      for (const r of rows.slice(from, cut(f + 1))) {
        const base = gameLoss(r.gap, r.total, r.h, r.a), [g, t] = combine(r.gap, r.total, r.raw, settings);
        before += base; gains.push(gameLoss(g, t, r.h, r.a) - base);
      }
    }
    if (gains.length && (!best || average(gains) < average(best.gains))) best = { caution, gains, before };
  }
  if (!best) return none;
  const { gains } = best, gain = average(gains), n = gains.length, error = Math.sqrt(gains.reduce((s, v) => s + (v - gain) ** 2, 0) / Math.max(1, n - 1) / n) * 1.96;
  const round = (v: number) => Number(v.toFixed(5));
  return {
    ativa: n >= MIN_TEST && gain + error < 0, jogos: rows.length, especialistas: fitCouncil(rows, best.caution),
    teste: { jogos: n, antes: round(best.before / n), depois: round(best.before / n + gain), de: round(gain - error), a: round(gain + error) },
  };
}
const average = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / Math.max(1, values.length);

/**
 * O que o conselho diz de um jogo, pronto a viajar com ele até à app.
 * `o`: opinião de cada especialista em golos. `aj`: peso total e soma pesada, na força e nos golos.
 */
export type CouncilView = { grupo: CouncilGroup; ativa: boolean; o: Array<number | null>; aj: [number, number, number, number] };

/** Aplica o conselho aos golos esperados do modelo base. */
export function applyCouncil(homeXg: number, awayXg: number, view: CouncilView): [number, number] {
  const gap = homeXg - awayXg, total = homeXg + awayXg, [w, sum, wt, sumT] = view.aj;
  const g = gap + clamp(sum - w * gap, MAX_GAP), t = usable(total + clamp(sumT - wt * total, MAX_TOTAL), g);
  return [(t + g) / 2, (t - g) / 2];
}

export type CouncilStates = Record<string, SavedState>;
let current: { file: CouncilFile; saved: CouncilStates; ready: Map<string, CouncilState> } | null = null;
export function setCouncil(file: CouncilFile | null, saved: CouncilStates | null): void {
  if (file && saved && current?.file.em === file.em) return;
  current = file?.v === COUNCIL_VERSION && file.grupos && saved && typeof saved === "object" ? { file, saved, ready: new Map() } : null;
}
/** `null` quando faltam jogos a uma das equipas ou o conselho ainda não foi carregado. */
export function councilFor(leagueId: string, home: string, away: string, kickoff: string, elo: number | null): CouncilView | null {
  const saved = current?.saved[leagueId], at = Date.parse(kickoff);
  if (!current || !saved?.equipas || !Object.prototype.hasOwnProperty.call(saved.equipas, home) || !Object.prototype.hasOwnProperty.call(saved.equipas, away) || !Number.isFinite(at)) return null;
  let state = current.ready.get(leagueId);
  if (!state) current.ready.set(leagueId, (state = CouncilState.from(saved)));
  const grupo = groupOf(leagueId), lesson = current.file.grupos[grupo];
  if (!lesson || lesson.especialistas?.length !== COUNT) return null;
  const aj: CouncilView["aj"] = [0, 0, 0, 0];
  const o = state.read(home, away, at, elo).map((raw, i) => {
    const { a, b, peso } = lesson.especialistas[i];
    if (raw === null || !Number.isFinite(raw) || b === 0) return null;
    const value = a + b * raw, k = i < FORCE ? 0 : 2;
    aj[k] += peso; aj[k + 1] += peso * value;
    return Number(value.toFixed(2));
  });
  return { grupo, ativa: lesson.ativa === true, o, aj: aj.map((v) => Number(v.toFixed(4))) as CouncilView["aj"] };
}

export type ExpertOpinion = Expert & { golos: number };
/** Força: golos de vantagem da equipa da casa. Golos: total esperado no jogo. */
export const opinionsOf = (view: CouncilView): ExpertOpinion[] => EXPERTS.flatMap((expert, i) => { const golos = view.o[i]; return typeof golos === "number" ? [{ ...expert, golos }] : []; });

export type Decision = { dia: string; grupo: CouncilGroup; entrou: boolean };
/** Os dias em que um grupo passou a usar o conselho ou deixou de o usar, do mais recente para o mais antigo. */
export function decisions(history: CouncilHistory): Decision[] {
  const last = new Map<CouncilGroup, boolean>(), out: Decision[] = [];
  for (const { dia, grupo, ativa } of [...history].sort((a, b) => a.dia.localeCompare(b.dia))) {
    if ((last.get(grupo) ?? false) !== ativa) out.push({ dia, grupo, entrou: ativa });
    last.set(grupo, ativa);
  }
  return out.reverse();
}
