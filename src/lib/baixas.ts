/**
 * Quanto pesa quem não joga. Só conta quem costuma ser titular: faltar um suplente não muda a previsão.
 * O efeito mede-se nos jogos já recolhidos e parte de um valor prudente, que só cede com provas.
 */
import type { GameSheet, PlayerRef, TeamProfile } from "./team-profile.ts";

export type Absence = { nome: string; motivo: string; /** Pode ainda jogar. */ duvida?: true; /** Parte dos jogos recentes em que foi titular, de 0 a 1. */ titular: number; setor: "ataque" | "meio" | "defesa" | "baliza" };
export type AbsenceSide = { lista: Absence[]; /** Parte do ataque e da defesa habituais que falta. */ ataque: number; defesa: number };
export type Absences = { casa: AbsenceSide; fora: AbsenceSide; peso?: AbsenceWeight; /** Contas feitas com o onze oficial. */ onze?: true };
export type AbsenceWeight = { ataque: number; defesa: number; jogos: number };

/** Ponto de partida: sem os quatro da frente cria-se cerca de 15% menos; sem a defesa sofre-se cerca de 8% mais. */
export const FIRST_WEIGHT: AbsenceWeight = { ataque: 0.15, defesa: 0.08, jogos: 0 };
const PRIOR_SD = 0.1, MAX_SHIFT = 0.12;

const sector = (position: string): Absence["setor"] => {
  const p = position.toUpperCase().split("-")[0];
  if (/^(G|GK|GR)$/.test(p)) return "baliza";
  if (/^(F|S|CF|LF|RF|LW|RW|AM|SS)$/.test(p) || p.includes("AM")) return "ataque";
  return p.includes("M") ? "meio" : "defesa";
};
const plain = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z .-]/g, "").trim();
/** "A. Pantazopoulos" e "Alexandros Pantazopoulos" são a mesma pessoa. */
export function samePlayer(a: string, b: string): boolean {
  const x = plain(a), y = plain(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const xs = x.split(/[\s.]+/).filter(Boolean), ys = y.split(/[\s.]+/).filter(Boolean);
  if (xs.length < 2 || ys.length < 2) return xs.join(" ") === ys.join(" ") || (Math.min(xs.length, ys.length) === 1 && xs[xs.length - 1] === ys[ys.length - 1] && xs[xs.length - 1].length > 4);
  return xs[xs.length - 1] === ys[ys.length - 1] && xs[0][0] === ys[0][0] && (xs[0].length === 1 || ys[0].length === 1 || xs[0] === ys[0]);
}

const FRONT = 4, BACK = 5;
type Starter = [...PlayerRef, starts: number];
function shares(titulares: readonly Starter[], games: number, out: (player: Starter) => number): Pick<AbsenceSide, "ataque" | "defesa"> {
  const part = (wanted: (s: Absence["setor"]) => boolean, size: number) => {
    const top = titulares.filter((p) => wanted(sector(p[2]))).slice(0, size), all = top.reduce((s, p) => s + p[3] / games, 0);
    return all > 0 ? top.reduce((s, p) => s + (p[3] / games) * out(p), 0) / all : 0;
  };
  return { ataque: part((s) => s === "ataque", FRONT), defesa: part((s) => s === "defesa" || s === "baliza", BACK) };
}
export type Missing = { nome: string; motivo: string; duvida?: boolean };
/** Cruza a lista de ausências com quem costuma jogar. `null` se ainda não se conhecem onzes que cheguem. */
export function absenceSide(profile: TeamProfile | null | undefined, missing: readonly Missing[]): AbsenceSide | null {
  if (!profile || profile.onzes < 3) return null;
  const found = new Map<string, { p: Starter; m: Missing }>();
  for (const m of missing) { const p = profile.titulares.find((t) => samePlayer(t[1], m.nome)); if (p && !found.has(p[0])) found.set(p[0], { p, m }); }
  const lista = [...found.values()].map(({ p, m }): Absence => ({ nome: p[1], motivo: m.motivo, ...(m.duvida ? { duvida: true as const } : {}), titular: Number((p[3] / profile.onzes).toFixed(2)), setor: sector(p[2]) }))
    .filter((a) => a.titular >= 0.4).sort((a, b) => b.titular - a.titular);
  // Uma dúvida conta metade.
  const part = shares(profile.titulares, profile.onzes, (p) => { const seen = found.get(p[0]); return seen ? (seen.m.duvida ? 0.5 : 1) : 0; });
  return { lista, ataque: Number(part.ataque.toFixed(3)), defesa: Number(part.defesa.toFixed(3)) };
}

/** Com o onze oficial já não há dúvidas: falta quem costuma jogar e não está lá. É a mesma conta com que o peso foi medido. */
export function lineupSide(profile: TeamProfile | null | undefined, starters: ReadonlySet<string>): AbsenceSide | null {
  if (!profile || profile.onzes < 3 || starters.size !== 11) return null;
  const lista = profile.titulares.filter((p) => !starters.has(p[0])).map((p): Absence => ({ nome: p[1], motivo: "fora do onze", titular: Number((p[3] / profile.onzes).toFixed(2)), setor: sector(p[2]) }))
    .filter((a) => a.titular >= 0.6).sort((a, b) => b.titular - a.titular);
  const part = shares(profile.titulares, profile.onzes, (p) => (starters.has(p[0]) ? 0 : 1));
  return { lista, ataque: Number(part.ataque.toFixed(3)), defesa: Number(part.defesa.toFixed(3)) };
}
const held = (value: number) => Math.min(1 + MAX_SHIFT, Math.max(1 - MAX_SHIFT, value));
/** Quem não tem ataque cria menos; quem não tem defesa sofre mais. */
export function absenceFactors(b: Absences): [casa: number, fora: number] {
  const { ataque, defesa } = b.peso ?? FIRST_WEIGHT;
  return [held(1 - ataque * b.casa.ataque + defesa * b.fora.defesa), held(1 - ataque * b.fora.ataque + defesa * b.casa.defesa)];
}
export function withAbsences(xg: [number, number], b: Absences | null | undefined): [number, number] {
  if (!b) return xg;
  const [home, away] = absenceFactors(b);
  return [xg[0] * home, xg[1] * away];
}

const RECENT = 8, MIN = 4;
/** Mede nos onzes já conhecidos quanto muda a criação de golos quando faltam titulares. Cada jogo só usa o que se sabia antes dele. */
export function measureAbsences(sheets: readonly GameSheet[]): AbsenceWeight {
  type Past = { att: number; def: number; onze: PlayerRef[] };
  const past = new Map<string, Past[]>(), league = new Map<string, [number, number, number]>(), rows: Array<[expected: number, real: number, front: number, back: number]> = [];
  const mean = (list: Past[], key: "att" | "def") => list.reduce((s, g) => s + g[key], 0) / (list.length + 4);
  const gone = (list: Past[], onze: PlayerRef[]) => {
    const starts = new Map<string, Starter>();
    for (const g of list) for (const [id, name, pos] of g.onze) { const old = starts.get(id); if (old) old[3] += 1; else starts.set(id, [id, name, pos, 1]); }
    const now = new Set(onze.map((p) => p[0]));
    return shares([...starts.values()].sort((a, b) => b[3] - a[3]), list.length, (p) => (now.has(p[0]) ? 0 : 1));
  };
  for (const g of [...sheets].sort((a, b) => a.inicio.localeCompare(b.inicio))) {
    if (g.lados.some((l) => l.onze.length !== 11 || l.xgf === null)) continue;
    const base = league.get(g.liga) ?? [27, 23, 20], ids = [g.casa, g.fora], before = ids.map((id) => (past.get(id) ?? []).slice(-RECENT));
    if (before.every((l) => l.length >= MIN)) for (const s of [0, 1] as const) {
      const o = 1 - s, expected = (base[s] / base[2]) * Math.exp(mean(before[s], "att") + mean(before[o], "def"));
      rows.push([expected, g.lados[s].xgf!, gone(before[s], g.lados[s].onze).ataque, gone(before[o], g.lados[o].onze).defesa]);
    }
    for (const s of [0, 1] as const) {
      const o = 1 - s, log = (v: number, m: number) => Math.log(Math.max(0.2, v) / m);
      past.set(ids[s], [...(past.get(ids[s]) ?? []), { att: log(g.lados[s].xgf!, base[s] / base[2]), def: log(g.lados[o].xgf!, base[o] / base[2]), onze: g.lados[s].onze }].slice(-RECENT));
    }
    league.set(g.liga, [base[0] + g.lados[0].xgf!, base[1] + g.lados[1].xgf!, base[2] + 1]);
  }
  if (rows.length < 100) return { ...FIRST_WEIGHT, jogos: rows.length };
  // Regressão de real/esperado sobre as ausências, com o valor de partida a segurar enquanto há poucos jogos.
  const n = rows.length, avg = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0) / n;
  const ratio = (r: (typeof rows)[number]) => Math.min(4, r[1] / Math.max(0.3, r[0])), my = avg(ratio), mf = avg((r) => r[2]), mb = avg((r) => r[3]);
  const noise = avg((r) => (ratio(r) - my) ** 2) / my ** 2;
  const fit = (at: 2 | 3, m: number, sign: 1 | -1, first: number) => {
    const sxx = rows.reduce((s, r) => s + (r[at] - m) ** 2, 0), slope = (sign * rows.reduce((s, r) => s + (r[at] - m) * (ratio(r) / my), 0)) / Math.max(1e-9, sxx);
    const own = sxx / noise, held = 1 / PRIOR_SD ** 2;
    return Number(Math.min(0.35, Math.max(0, (slope * own + first * held) / (own + held))).toFixed(3));
  };
  return { ataque: fit(2, mf, -1, FIRST_WEIGHT.ataque), defesa: fit(3, mb, 1, FIRST_WEIGHT.defesa), jogos: n };
}
/** "Faltam Di María e Otamendi". */
export function absenceLine(side: AbsenceSide | null | undefined): string | null {
  const sure = side?.lista.filter((a) => !a.duvida) ?? [];
  if (!sure.length) return null;
  const names = sure.slice(0, 3).map((a) => a.nome), more = sure.length - names.length;
  return `${sure.length === 1 ? "Falta" : "Faltam"} ${more > 0 ? `${names.join(", ")} e mais ${more}` : names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}` : names[0]}`;
}
