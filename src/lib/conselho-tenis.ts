/**
 * Especialistas do ténis: cada um diz quanto o Elo devia subir ou descer num encontro. Como no resto do conselho,
 * só entram em uso no circuito em que, em encontros que não conheciam, erraram menos do que o Elo sozinho.
 */
import { calendarGap, newCalendar, type CalendarNotes } from "./conselho-modalidades.ts";
import { normalCdf } from "./distribuicoes.ts";
import { eloKey, tennisSurface, type Surface } from "./elo.ts";
import { pairedBootstrapMeanDiff } from "./forecast-metrics.ts";

export type TennisExpert = { id: string; nome: string; ve: string };
export const TENNIS_EXPERTS: readonly TennisExpert[] = [
  { id: "firme", nome: "Certeza do Elo", ve: "se o Elo costuma exagerar ou ficar curto" },
  { id: "momento", nome: "Força do momento", ve: "nível nos encontros mais recentes" },
  { id: "carreira", nome: "Força de fundo", ve: "nível em muitos encontros" },
  { id: "piso", nome: "Especialista do piso", ve: "rendimento em relva, terra batida ou piso rápido" },
  { id: "sets", nome: "Domínio nos sets", ve: "quem ganha com folga e quem ganha à justa" },
  { id: "forma", nome: "Últimos dez encontros", ve: "vitórias acima ou abaixo do esperado" },
  { id: "cansaco", nome: "Pernas cansadas", ve: "sets jogados nos últimos três dias" },
  { id: "semana", nome: "Encontros da semana", ve: "encontros nos últimos oito dias" },
  { id: "paragem", nome: "Falta de ritmo", ve: "quem volta depois de semanas sem jogar" },
  { id: "confronto", nome: "Confronto direto", ve: "encontros anteriores entre os dois" },
  { id: "experiencia", nome: "Experiência", ve: "quem tem mais encontros no circuito" },
  { id: "cinco", nome: "Melhor de cinco", ve: "o favorito tem mais tempo para se impor" },
  { id: "jogos", nome: "Jogos ganhos", ve: "jogos ganhos e perdidos em cada encontro, à luz do que cada adversário vale hoje" },
];
export type TennisPlayer = { a: number; f: number; n: number; d: number; r: number; p: Partial<Record<Surface, number>>; j: Array<[at: number, sets: number]> };
/** Notas de um circuito, em percentagem dos jogos do encontro, e quanto elas têm falhado. */
export type GameShare = { notas: CalendarNotes; erro: [soma: number, n: number] };
export type TennisState = { /** Homens e mulheres à parte: cada circuito tem a sua incerteza. */ jogos?: { h: GameShare; m: GameShare }; jogadores: Record<string, TennisPlayer>; pares: Record<string, [edge: number, n: number, at: number]> };
export const newTennis = (): TennisState => ({ jogos: { h: { notas: newCalendar(), erro: [0, 0] }, m: { notas: newCalendar(), erro: [0, 0] } }, jogadores: {}, pares: {} });
export type TennisMatch = { at: number; home: string; away: string; tournament: string };

const DAY = 86_400_000;
const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
const fresh = (): TennisPlayer => ({ a: 0, f: 0, n: 0, d: 0, r: 0, p: {}, j: [] });
const pair = (h: string, a: string): [string, 1 | -1] => (h < a ? [`${h}|${a}`, 1] : [`${a}|${h}`, -1]);
const chance = (z: number) => 1 / (1 + Math.exp(-z));
export const logit = (p: number) => { const q = Math.min(0.99, Math.max(0.01, p)); return Math.log(q / (1 - q)); };
const isSlam = (name: string) => /australian open|roland garros|french open|wimbledon|us open/i.test(name);

/** Parte dos jogos que cada um ganhou, em percentagem. Um encontro que mal começou não conta. */
export const gameShare = (games: readonly [number, number] | null | undefined): [home: number, away: number] | null => {
  const sum = games ? games[0] + games[1] : 0;
  return games && sum >= 6 ? [(100 * games[0]) / sum, (100 * games[1]) / sum] : null;
};
/** A diferença esperada passa a hipótese pela falha média até aqui. Sem 100 encontros medidos ainda não fala. */
const shareLogit = (notes: GameShare | undefined, hk: string, ak: string): number | null => {
  const gap = calendarGap(notes?.notas, hk, ak, true);
  return notes && gap !== null && notes.erro[1] >= 100 ? logit(normalCdf(gap / Math.sqrt(notes.erro[0] / notes.erro[1]))) : null;
};
export function tennisValues(state: TennisState, match: TennisMatch, p: number, men: boolean): number[] {
  const hk = eloKey(match.home), ak = eloKey(match.away), h = own(state.jogadores, hk) ?? fresh(), a = own(state.jogadores, ak) ?? fresh();
  const base = logit(p), surface = tennisSurface(match.tournament, match.at), [key, sign] = pair(hk, ak), met = own(state.pares, key);
  const sets = (x: TennisPlayer) => x.j.reduce((s, g) => s + (match.at - g[0] < 3.2 * DAY ? g[1] : 0), 0);
  const week = (x: TennisPlayer) => x.j.filter((g) => match.at - g[0] < 8 * DAY).length;
  const away = (x: TennisPlayer) => { const last = x.j[x.j.length - 1]; return last ? Math.log(Math.min(200, Math.max(14, (match.at - last[0]) / DAY)) / 14) : 0; };
  return [
    base, h.a - a.a - base, h.f - a.f - base, (h.p[surface] ?? 0) - (a.p[surface] ?? 0), h.d - a.d, h.r - a.r, sets(a) - sets(h), week(h) - week(a), away(a) - away(h),
    (met?.[0] ?? 0) * sign, Math.log((h.n + 10) / (a.n + 10)), men && isSlam(match.tournament) ? base : 0,
    (shareLogit(state.jogos?.[men ? "h" : "m"], hk, ak) ?? base) - base,
  ];
}

export function tennisLearn(state: TennisState, match: TennisMatch & { won: boolean; sets?: readonly [number, number]; jogos?: readonly [number, number] | null }, p: number, men = false): void {
  const hk = eloKey(match.home), ak = eloKey(match.away), h = (state.jogadores[hk] ??= fresh()), a = (state.jogadores[ak] ??= fresh());
  const y = match.won ? 1 : 0, miss = y - Math.min(0.99, Math.max(0.01, p)), surface = tennisSurface(match.tournament, match.at);
  const now = y - chance(h.a - a.a), long = y - chance(h.f - a.f), played = match.sets ? match.sets[0] + match.sets[1] : 2;
  const share = match.sets && played ? (match.sets[0] - match.sets[1]) / Math.max(...match.sets) - (2 * p - 1) : 0;
  const notes = state.jogos?.[men ? "h" : "m"], gap = calendarGap(notes?.notas, hk, ak, true), games = gameShare(match.jogos);
  if (notes && gap !== null && games) { notes.erro[0] += (games[0] - games[1] - gap) ** 2; notes.erro[1] += 1; }
  const [key, sign] = pair(hk, ak), met = (state.pares[key] ??= [0, 0, 0]);
  met[0] = met[0] * 0.85 + miss * sign; met[1] += 1; met[2] = match.at;
  for (const [x, side] of [[h, 1], [a, -1]] as const) {
    x.a += 0.28 * now * side; x.f += (0.9 / (x.n + 6) ** 0.45) * long * side;
    x.d += 0.08 * (share * side - x.d); x.r += 0.12 * (miss * side - x.r);
    x.p[surface] = (x.p[surface] ?? 0) * 0.95 + 0.1 * miss * side;
    x.n += 1; x.j.push([match.at, played]);
    if (x.j.length > 10) x.j.shift();
  }
}

/** `conselho` é o das mulheres. Um ficheiro antigo não tem o dos homens, e nesse o primeiro servia aos dois. */
export type PublishedTennis = { conselho: ChanceCouncil; homens?: ChanceCouncil; estado?: TennisState };
/** Só vão os jogadores que ainda jogam e, se o conselho não estiver em uso, só a prova. */
export function publishTennis(conselho: ChanceCouncil, state: TennisState, oldest: number, homens?: ChanceCouncil): PublishedTennis {
  const proof = { conselho, ...(homens ? { homens } : {}) }, used = [conselho, homens].filter((c) => c?.ativo), at = TENNIS_EXPERTS.findIndex((e) => e.id === "jogos");
  if (!used.length) return proof;
  const r = (v: number) => Number(v.toFixed(3)), alive = Object.entries(state.jogadores).filter(([, x]) => x.n >= 15 && (x.j[x.j.length - 1]?.[0] ?? 0) >= oldest), names = new Set(alive.map(([k]) => k));
  const slim = ({ notas, erro }: GameShare): GameShare => ({ notas: { media: r(notas.media), casa: 0, equipas: Object.fromEntries(Object.entries(notas.equipas).filter(([k]) => names.has(k)).map(([k, [o, d]]) => [k, [r(o), r(d)]])) }, erro: [Math.round(erro[0]), erro[1]] });
  return { ...proof, estado: {
    ...(state.jogos && used.some((c) => c?.pesos[at]) ? { jogos: { h: slim(state.jogos.h), m: slim(state.jogos.m) } } : {}),
    jogadores: Object.fromEntries(alive.map(([k, x]) => [k, { ...x, a: r(x.a), f: r(x.f), d: r(x.d), r: r(x.r), j: x.j.filter((g, i) => i === x.j.length - 1 || g[0] > oldest + 65 * DAY), p: Object.fromEntries(Object.entries(x.p).map(([s, v]) => [s, r(v)])) }])),
    pares: Object.fromEntries(Object.entries(state.pares).filter(([k, p]) => Math.abs(p[0]) >= 0.4 && k.split("|").every((n) => names.has(n))).map(([k, [edge, n]]) => [k, [r(edge), n, 0]])),
  } };
}
export type TennisOpinion = TennisExpert & { empurra: number };
/** Correção ao Elo num encontro por jogar, e quem a pede. `null` quando não está em uso ou falta um dos jogadores. */
export function tennisView(data: PublishedTennis | undefined, match: TennisMatch, p: number, men: boolean): { p: number; opinioes: TennisOpinion[] } | null {
  const state = data?.estado, council = (men ? data?.homens : undefined) ?? data?.conselho;
  if (!council?.ativo || !state || !own(state.jogadores, eloKey(match.home)) || !own(state.jogadores, eloKey(match.away))) return null;
  const values = tennisValues(state, match, p, men), opinioes = TENNIS_EXPERTS.map((e, i) => ({ ...e, empurra: values[i] * (council.pesos[i] ?? 0) })).filter((o) => o.empurra !== 0);
  return { p: chance(logit(p) + opinioes.reduce((s, o) => s + o.empurra, 0)), opinioes };
}

export type ChanceRow = { x: number[]; y: 0 | 1; base: number };
export type ChanceCouncil = { ativo: boolean; n: number; ganho: number; intervalo: [number, number]; pesos: number[] };
/** Regressão logística com travão à volta da previsão de partida. */
function fit(rows: ChanceRow[], cols: number[], brake: number): number[] {
  const size = cols.length, scale = cols.map((c) => Math.sqrt(rows.reduce((s, r) => s + r.x[c] ** 2, 0) / rows.length) || 1), w = new Array<number>(size).fill(0);
  for (let pass = 0; pass < 4; pass++) {
    const m = Array.from({ length: size }, () => new Array<number>(size + 1).fill(0));
    for (const r of rows) {
      const v = cols.map((c, i) => r.x[c] / scale[i]), p = chance(r.base + v.reduce((s, x, i) => s + x * w[i], 0)), d = p * (1 - p);
      for (let i = 0; i < size; i++) { for (let j = 0; j < size; j++) m[i][j] += d * v[i] * v[j]; m[i][size] += v[i] * (r.y - p); }
    }
    for (let i = 0; i < size; i++) { m[i][i] += brake; m[i][size] -= brake * w[i]; }
    for (let i = 0; i < size; i++) for (let k = 0; k < size; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j <= size; j++) m[k][j] -= f * m[i][j]; }
    for (let i = 0; i < size; i++) w[i] += m[i][size] / m[i][i];
  }
  return w.map((v, i) => v / scale[i]);
}
const loss = (z: number, y: number) => Math.log1p(Math.exp(y ? -z : z));
const shifted = (r: ChanceRow, cols: number[], w: number[]) => r.base + cols.reduce((s, c, i) => s + r.x[c] * w[i], 0);

/** Só falam os que, sozinhos, já tinham acertado para o mesmo lado nos encontros anteriores. */
const useful = (rows: ChanceRow[], count: number) => Array.from({ length: count }, (_, c) => c).filter((c) => {
  let slope = 0, spread = 0;
  for (const r of rows) { const p = chance(r.base); slope += r.x[c] * (r.y - p); spread += r.x[c] ** 2 * p * (1 - p); }
  return spread > 0 && Math.abs(slope) / Math.sqrt(spread) >= 2;
});

export function learnChances(rows: ChanceRow[], count: number): { conselho: ChanceCouncil; bases: number[] } {
  const bases = rows.map((r) => r.base);
  if (rows.length < 800) return { conselho: { ativo: false, n: 0, ganho: 0, intervalo: [0, 0], pesos: new Array<number>(count).fill(0) }, bases };
  const choose = (older: ChanceRow[]) => {
    const cut = Math.floor(older.length * 0.65), train = older.slice(0, cut), test = older.slice(cut), cols = useful(train, count);
    return [30, 100, 400, 1500].map((b) => { const w = fit(train, cols, b); return [b, test.reduce((s, r) => s + loss(shifted(r, cols, w), r.y), 0)]; }).sort((a, b) => a[1] - b[1])[0][0];
  };
  const start = Math.floor(rows.length * 0.5), step = Math.ceil((rows.length - start) / 5), diffs: number[] = [];
  for (let from = start; from < rows.length; from += step) {
    const older = rows.slice(0, from), cols = useful(older, count), w = fit(older, cols, choose(older));
    for (let i = from; i < Math.min(rows.length, from + step); i++) { bases[i] = shifted(rows[i], cols, w); diffs.push(loss(bases[i], rows[i].y) - loss(rows[i].base, rows[i].y)); }
  }
  const plain = rows.slice(start).reduce((s, r) => s + loss(r.base, r.y), 0) / diffs.length, test = pairedBootstrapMeanDiff(diffs, { iterations: 1000 });
  const cols = useful(rows, count), w = fit(rows, cols, choose(rows)), pesos = new Array<number>(count).fill(0), round = (v: number) => Number(((-v / plain) * 100).toFixed(2));
  cols.forEach((c, i) => { pesos[c] = Number(w[i].toPrecision(4)); });
  const ativo = Boolean(test && test.high < 0);
  return { conselho: { ativo, n: diffs.length, ganho: test ? round(test.mean) : 0, intervalo: test ? [round(test.high), round(test.low)] : [0, 0], pesos }, bases: ativo ? bases : rows.map((r) => r.base) };
}
