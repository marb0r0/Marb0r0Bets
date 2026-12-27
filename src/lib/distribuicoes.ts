/**
 * Hipótese de cada resultado final. Os desportos de muitos pontos seguem uma curva normal; os de poucos golos contam
 * golo a golo; o ténis e o voleibol jogam-se set a set. Todas respondem às mesmas perguntas, e por isso as apostas de
 * um jogo nunca se contradizem.
 */
export const normalCdf = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = Math.exp((-z * z) / 2) * 0.3989423 * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - tail : tail;
};
export const normalQuantile = (p: number): number => {
  let low = -6, high = 6;
  for (let i = 0; i < 50; i++) { const mid = (low + high) / 2; if (normalCdf(mid) < p) low = mid; else high = mid; }
  return (low + high) / 2;
};

export type Side = "home" | "away";
export type ScoreView = {
  /** Hipótese de passar a linha: total do jogo, diferença a favor de um lado e pontos de um lado. */
  total: (line: number) => number;
  margin: (side: Side, line: number) => number;
  team: (side: Side, line: number) => number;
  /** Um lado vence e o total passa a linha (`over`) ou fica abaixo dela. */
  both: (side: Side, line: number, over: boolean) => number;
  /** Centro e largura, para saber onde procurar linhas. */
  mean: { total: number; margin: number; home: number; away: number };
  sd: { total: number; margin: number; team: number };
};

/** Muitos pontos: a diferença sai da hipótese de vitória e é quase independente do total. */
export function normalView(pHome: number, total: number, sd: ScoreView["sd"]): ScoreView {
  const margin = sd.margin * normalQuantile(Math.min(0.97, Math.max(0.03, pHome))), home = (total + margin) / 2, away = (total - margin) / 2;
  const above = (line: number, mean: number, width: number) => 1 - normalCdf((line - mean) / width);
  const view: ScoreView = {
    total: (line) => above(line, total, sd.total), margin: (side, line) => above(line, side === "home" ? margin : -margin, sd.margin), team: (side, line) => above(line, side === "home" ? home : away, sd.team),
    both: (side, line, over) => { const p = above(line, total, sd.total); return (side === "home" ? pHome : 1 - pHome) * (over ? p : 1 - p); },
    mean: { total, margin, home, away }, sd,
  };
  return view;
}

export type Cell = { h: number; a: number; p: number; sh?: number; sa?: number };
/** Perguntas a uma lista de resultados possíveis. `won` diz quem venceu quando não é quem tem mais pontos (sets). */
export function gridView(cells: Cell[]): ScoreView {
  let total = 0, margin = 0, t2 = 0, m2 = 0, h2 = 0, home = 0;
  const totals: number[] = [], homes: number[] = [], aways: number[] = [], diffs = new Map<number, number>(), wins = { home: [] as number[], away: [] as number[] };
  const add = (list: number[], at: number, p: number) => { list[at] = (list[at] ?? 0) + p; };
  for (const { h, a, p, sh, sa } of cells) {
    total += p * (h + a); margin += p * (h - a); t2 += p * (h + a) ** 2; m2 += p * (h - a) ** 2; h2 += p * h * h; home += p * h;
    add(totals, h + a, p); add(homes, h, p); add(aways, a, p); diffs.set(h - a, (diffs.get(h - a) ?? 0) + p);
    const lead = sh === undefined ? h - a : sh - (sa ?? 0);
    if (lead) add(wins[lead > 0 ? "home" : "away"], h + a, p);
  }
  const above = (list: number[], line: number) => { let sum = 0; for (let i = Math.max(0, Math.floor(line) + 1); i < list.length; i++) sum += list[i] ?? 0; return sum; };
  const sum = { home: above(wins.home, -1), away: above(wins.away, -1) };
  return {
    total: (line) => above(totals, line), team: (side, line) => above(side === "home" ? homes : aways, line),
    margin: (side, line) => { let s = 0; for (const [d, p] of diffs) if ((side === "home" ? d : -d) > line) s += p; return s; },
    both: (side, line, over) => { const p = above(wins[side], line); return over ? p : sum[side] - p; },
    mean: { total, margin, home, away: total - home },
    sd: { total: Math.sqrt(Math.max(0.01, t2 - total ** 2)), margin: Math.sqrt(Math.max(0.01, m2 - margin ** 2)), team: Math.sqrt(Math.max(0.01, h2 - home ** 2)) },
  };
}

/** Forma dos resultados de uma liga de poucos golos, aprendida nos jogos mais antigos. */
export type GoalShape = {
  /** Dispersão para lá do acaso puro: 0 no hóquei, alta no basebol. */
  espalha: number;
  /** Parte dos empates que fica empate; o resto decide-se por um golo no prolongamento. */
  empate: number;
  /** Quantas vezes cada diferença (0 a 6 ou mais) acontece face ao que as contas dizem. */
  margens: number[];
};
export const PLAIN_SHAPE: GoalShape = { espalha: 0, empate: 0, margens: [1, 1, 1, 1, 1, 1, 1] };
function goalRow(mean: number, spread: number, size: number): number[] {
  const row: number[] = [];
  if (spread < 0.002) { let p = Math.exp(-mean); for (let k = 0; k < size; k++) { row.push(p); p *= mean / (k + 1); } return row; }
  const r = 1 / spread, q = mean / (mean + r);
  let p = (1 - q) ** r;
  for (let k = 0; k < size; k++) { row.push(p); p *= (q * (k + r)) / (k + 1); }
  return row;
}
/** Resultados finais, prolongamento incluído, acertados com a hipótese de vitória quando é dada. */
export function goalGrid(home: number, away: number, shape: GoalShape, pHome?: number): Cell[] {
  const size = Math.ceil(Math.max(home, away) + 5 * Math.sqrt(Math.max(home, away) * (1 + shape.espalha * Math.max(home, away)))) + 2;
  // O golo do prolongamento já está na média: tira-se antes de o voltar a somar.
  let tie = 0;
  { const h = goalRow(home, shape.espalha, size), a = goalRow(away, shape.espalha, size); h.forEach((p, k) => { tie += p * a[k]; }); }
  const extra = (tie * (1 - shape.empate)) / 2, h = goalRow(Math.max(0.2, home - extra), shape.espalha, size), a = goalRow(Math.max(0.2, away - extra), shape.espalha, size);
  const map = new Map<number, number>(), put = (x: number, y: number, p: number) => { const key = x * 1000 + y; map.set(key, (map.get(key) ?? 0) + p); };
  const share = home / (home + away);
  for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) {
    const p = h[x] * a[y];
    if (p < 1e-9) continue;
    if (x !== y) put(x, y, p);
    else { put(x, y, p * shape.empate); put(x + 1, y, p * (1 - shape.empate) * share); put(x, y + 1, p * (1 - shape.empate) * (1 - share)); }
  }
  const cells: Cell[] = [...map].map(([key, p]) => { const x = Math.floor(key / 1000), y = key % 1000; return { h: x, a: y, p: p * shape.margens[Math.min(6, Math.abs(x - y))] }; }).filter((c) => c.p > 0);
  const sums = { win: 0, draw: 0, lose: 0 }, of = (c: Cell) => (c.h > c.a ? "win" : c.h < c.a ? "lose" : "draw");
  for (const c of cells) sums[of(c)] += c.p;
  const all = sums.win + sums.draw + sums.lose, draw = sums.draw / all, p = pHome ?? sums.win / (sums.win + sums.lose);
  const want = { win: p * (1 - draw), draw, lose: (1 - p) * (1 - draw) };
  for (const c of cells) c.p *= want[of(c)] / sums[of(c)];
  return cells;
}
/** Aprende a forma com previsões feitas antes de cada jogo. */
export function learnShape(games: ReadonlyArray<{ home: number; away: number; hs: number; as: number }>): GoalShape {
  if (games.length < 150) return PLAIN_SHAPE;
  let square = 0, mean = 0, mean2 = 0, draws = 0;
  for (const g of games) { square += (g.hs - g.home) ** 2 + (g.as - g.away) ** 2; mean += g.home + g.away; mean2 += g.home ** 2 + g.away ** 2; if (g.hs === g.as) draws += 1; }
  const shape: GoalShape = { espalha: Math.min(1, Math.max(0, (square - mean) / mean2)), empate: 0, margens: [1, 1, 1, 1, 1, 1, 1] };
  const step = Math.max(1, Math.floor(games.length / 400)), sample = games.filter((_, i) => i % step === 0);
  // Quantos jogos chegariam empatados ao fim e, destes, quantos acabaram mesmo assim.
  if (draws) { let level = 0; for (const g of sample) for (const c of goalGrid(g.home, g.away, { ...shape, empate: 1 })) if (c.h === c.a) level += c.p; shape.empate = Math.min(1, draws / games.length / (level / sample.length)); }
  const seen = new Array<number>(7).fill(0), expected = new Array<number>(7).fill(0);
  for (const g of games) seen[Math.min(6, Math.abs(g.hs - g.as))] += 1 / games.length;
  for (const g of sample) for (const c of goalGrid(g.home, g.away, shape)) expected[Math.min(6, Math.abs(c.h - c.a))] += c.p / sample.length;
  shape.margens = seen.map((s, k) => (expected[k] > 0.001 ? Number(Math.min(2.5, Math.max(0.4, s / expected[k])).toFixed(3)) : 1));
  return { ...shape, espalha: Number(shape.espalha.toFixed(4)), empate: Number(shape.empate.toFixed(3)) };
}

/** Como se joga um set: `nivel` é a força do serviço no ténis e, no voleibol, os pontos a mais que cada set costuma ter; `dia` é quanto o rendimento varia de um dia para o outro. */
export type SetShape = { nivel: number; dia: number };
const logistic = (z: number) => 1 / (1 + Math.exp(-z)), logit = (p: number) => Math.log(p / (1 - p));
type SetScore = [home: number, away: number, p: number];
const SETS_CACHE = new Map<string, SetScore[]>();
function tennisSet(level: number, edge: number, from: readonly [number, number] = [0, 0]): SetScore[] {
  const hold = { home: logistic(logit(level) + edge), away: logistic(logit(level) - edge) }, out = new Map<number, number>();
  const put = (h: number, a: number, p: number) => { const key = h * 100 + a; out.set(key, (out.get(key) ?? 0) + p); };
  // Metade das vezes serve primeiro cada um; no desempate a diferença conta menos.
  for (const first of [0, 1]) {
    let now = new Map<number, number>([[from[0] * 100 + from[1], 0.5]]);
    for (let game = from[0] + from[1]; game < 12 && now.size; game++) {
      const next = new Map<number, number>(), win = (game + first) % 2 === 0 ? hold.home : 1 - hold.away;
      for (const [key, p] of now) for (const [h, a, q] of [[Math.floor(key / 100) + 1, key % 100, p * win], [Math.floor(key / 100), (key % 100) + 1, p * (1 - win)]] as const) {
        if ((h >= 6 || a >= 6) && Math.abs(h - a) >= 2) put(h, a, q); else next.set(h * 100 + a, (next.get(h * 100 + a) ?? 0) + q);
      }
      now = next;
    }
    for (const p of now.values()) { const tie = logistic(1.4 * edge); put(7, 6, p * tie); put(6, 7, p * (1 - tie)); }
  }
  return [...out].map(([key, p]) => [Math.floor(key / 100), key % 100, p]);
}
function volleySet(edge: number, to: number, from: readonly [number, number] = [0, 0]): SetScore[] {
  const r = logistic(edge), out: SetScore[] = [];
  if (from[0] || from[1]) {
    // A meio do set: ponto a ponto a partir do marcador de agora.
    let now = new Map<number, number>([[from[0] * 100 + from[1], 1]]);
    for (let i = 0; i < 80 && now.size; i++) {
      const next = new Map<number, number>();
      for (const [key, p] of now) for (const [h, a, q] of [[Math.floor(key / 100) + 1, key % 100, p * r], [Math.floor(key / 100), (key % 100) + 1, p * (1 - r)]] as const) {
        if (q < 1e-7) continue;
        if (Math.max(h, a) >= to && Math.abs(h - a) >= 2) out.push([h, a, q]); else next.set(h * 100 + a, (next.get(h * 100 + a) ?? 0) + q);
      }
      now = next;
    }
    return out;
  }
  // Até ao empate a `to`-1; daí em diante é preciso ganhar por dois.
  let ways = 1;
  for (let k = 0; k <= to - 2; k++) { if (k) ways *= (to - 1 + k) / k; out.push([to, k, ways * r ** to * (1 - r) ** k], [k, to, ways * (1 - r) ** to * r ** k]); }
  let level = 1 - out.reduce((s, x) => s + x[2], 0);
  for (let k = to - 1; k < to + 8; k++) { const both = r * r, none = (1 - r) ** 2; out.push([k + 2, k, level * both], [k, k + 2, level * none]); level *= 1 - both - none; }
  return out;
}
const setScores = (sport: "tenis" | "voleibol", shape: SetShape, edge: number, last: boolean): SetScore[] => {
  const step = sport === "tenis" ? 200 : 2000, e = Math.round(edge * step) / step, to = last ? 15 : 25, key = sport === "tenis" ? `t${shape.nivel}|${e}` : `v${to}|${e}`;
  let known = SETS_CACHE.get(key);
  if (!known) { if (SETS_CACHE.size > 4000) SETS_CACHE.clear(); SETS_CACHE.set(key, (known = sport === "tenis" ? tennisSet(shape.nivel, e) : volleySet(e, to))); }
  return known;
};
const setWin = (scores: SetScore[]) => scores.reduce((s, [h, a, p]) => s + (h > a ? p : 0), 0);
/** Dias melhores e piores, com o peso de cada um. */
const DAYS: ReadonlyArray<readonly [number, number]> = [[-1.7321, 1 / 6], [0, 2 / 3], [1.7321, 1 / 6]];
const matchWin = (s: number, last: number, toWin: 2 | 3) => (toWin === 2 ? s * s + 2 * s * (1 - s) * last : s ** 3 + 3 * s ** 3 * (1 - s) + 6 * s * s * (1 - s) ** 2 * last);
const GRIDS = new Map<string, Cell[]>();
/** Vantagem que dá a hipótese de vitória pedida antes do jogo. */
function edgeFor(sport: "tenis" | "voleibol", p: number, toWin: 2 | 3, shape: SetShape): number {
  const chance = (edge: number) => DAYS.reduce((s, [z, w]) => { const e = edge + z * shape.dia; return s + w * matchWin(setWin(setScores(sport, shape, e, false)), setWin(setScores(sport, shape, e, sport === "voleibol")), toWin); }, 0);
  let low = -2, high = 2;
  for (let i = 0; i < 16; i++) { const mid = (low + high) / 2; if (chance(mid) < p) low = mid; else high = mid; }
  return (low + high) / 2;
}
/** O que já se jogou: sets ganhos, jogos ou pontos dos sets acabados e o marcador do set a decorrer. */
export type SetsNow = { sets: readonly [number, number]; inner: readonly [number, number]; current: readonly [number, number] };
/** Todos os resultados possíveis de um encontro por sets, com os jogos (ou pontos) somados. Com `now`, só o que ainda pode acontecer. */
export function setGrid(sport: "tenis" | "voleibol", pHome: number, toWin: 2 | 3, shape: SetShape, now?: SetsNow): Cell[] {
  const fine = sport === "tenis" ? 200 : 50, p = Math.round(Math.min(0.97, Math.max(0.03, pHome)) * fine) / fine, key = `${sport}|${p}|${toWin}|${shape.nivel}|${shape.dia}|${now ? JSON.stringify(now) : ""}`, known = GRIDS.get(key);
  if (known) return known;
  const edge = edgeFor(sport, p, toWin, shape), done = new Map<number, number>(), pack = (sh: number, sa: number, gh: number, ga: number) => sh * 1e7 + sa * 1e6 + gh * 1e3 + ga;
  const start = now ? pack(now.sets[0], now.sets[1], now.inner[0], now.inner[1]) : 0, played = now ? now.sets[0] + now.sets[1] : 0;
  const days = DAYS.map(([z, w]) => ({ e: edge + z * shape.dia, w }));
  if (played) {
    // Os sets já jogados dizem que tipo de dia está a ser.
    for (const d of days) { const s = setWin(setScores(sport, shape, d.e, false)); d.w *= s ** now!.sets[0] * (1 - s) ** now!.sets[1]; }
    const sum = days.reduce((s, d) => s + d.w, 0); for (const d of days) d.w /= sum;
  }
  if (now && Math.max(...now.sets) >= toWin) return [{ sh: now.sets[0], sa: now.sets[1], h: now.inner[0], a: now.inner[1], p: 1 }];
  for (const { e, w } of days) {
    let open = new Map<number, number>([[start, w]]);
    for (let set = played; open.size; set++) {
      const last = sport === "voleibol" && set === 4, partial = now && set === played && (now.current[0] || now.current[1]);
      const scores = partial ? (sport === "tenis" ? tennisSet(shape.nivel, e, now.current) : volleySet(e, last ? 15 : 25, now.current)) : setScores(sport, shape, e, last);
      const next = new Map<number, number>();
      for (const [state, q] of open) {
        // Só se larga o que é raro depois de somados todos os caminhos.
        if (q < 1e-7) continue;
        const sh = Math.floor(state / 1e7), sa = Math.floor(state / 1e6) % 10, gh = Math.floor(state / 1e3) % 1000, ga = state % 1000;
        for (const [x, y, s] of scores) {
          const v = q * s, nh = sh + (x > y ? 1 : 0), na = sa + (x > y ? 0 : 1), to = pack(nh, na, gh + x, ga + y), into = nh === toWin || na === toWin ? done : next;
          into.set(to, (into.get(to) ?? 0) + v);
        }
      }
      open = next;
    }
  }
  const sum = [...done.values()].reduce((s, v) => s + v, 0);
  const cells = [...done].map(([state, v]): Cell => {
    const sh = Math.floor(state / 1e7), sa = Math.floor(state / 1e6) % 10, more = sport === "voleibol" ? Math.round(((sh + sa - played) * shape.nivel) / 2) : 0;
    return { sh, sa, h: (Math.floor(state / 1e3) % 1000) + more, a: (state % 1000) + more, p: v / sum };
  });
  if (GRIDS.size > 600) GRIDS.clear();
  GRIDS.set(key, cells);
  return cells;
}

/**
 * Como se marca a partir de cada altura do jogo e com cada vantagem, face a um ritmo sempre igual. No hóquei marca-se mais
 * no último período e quem vai à frente aproveita a baliza vazia; no futebol americano quem vai à frente gasta o relógio.
 * `fatores[i][v + 3]` vale quando falta `alturas[i]` do jogo e a equipa leva `v` de vantagem, de -3 a 3 ou mais.
 */
export type ScoreRhythm = { alturas: number[]; fatores: number[][]; n: number };
export type ScoreSample = { left: number; lead: number; pre: readonly [number, number]; rest: readonly [number, number] };
/** Vantagem em golos no hóquei; no futebol americano, em posses de bola de oito pontos. */
const leadStep = (lead: number, unit: number) => Math.max(-3, Math.min(3, Math.sign(lead) * Math.ceil(Math.abs(lead) / unit)));
export function learnScoreRhythm(samples: readonly ScoreSample[], unit = 1): ScoreRhythm | null {
  if (samples.length < 600) return null;
  const heights = [...new Set(samples.map((s) => Number(s.left.toFixed(3))))].sort((a, b) => a - b), sums = heights.map(() => Array.from({ length: 7 }, () => [0, 0]));
  for (const s of samples) {
    const row = sums[heights.indexOf(Number(s.left.toFixed(3)))];
    for (const side of [0, 1] as const) { const cell = row[leadStep(side ? -s.lead : s.lead, unit) + 3]; cell[0] += s.rest[side]; cell[1] += s.pre[side] * s.left; }
  }
  const factors = sums.map((row) => {
    const whole = row.reduce((t, [seen, due]) => [t[0] + seen, t[1] + due], [0, 0]), base = whole[1] > 0 ? whole[0] / whole[1] : 1;
    // Com poucos casos fica perto do ritmo geral dessa altura do jogo.
    return row.map(([seen, due]) => Number(((seen + base * 120 * unit) / (due + 120 * unit)).toFixed(4)));
  });
  return { alturas: heights, fatores: factors, n: samples.length };
}
/** Quanto acelera ou trava cada equipa com esta vantagem, entre as alturas medidas. */
function pace(rhythm: ScoreRhythm | null | undefined, left: number, lead: number, unit: number): number {
  if (!rhythm?.alturas.length) return 1;
  const at = leadStep(lead, unit) + 3, points = [...rhythm.alturas.map((l, i) => [l, rhythm.fatores[i][at]] as const), [1, 1] as const];
  if (left <= points[0][0]) return points[0][1];
  const next = points.findIndex(([l]) => l >= left), [l0, f0] = points[next - 1], [l1, f1] = points[next];
  return f0 + ((f1 - f0) * (left - l0)) / Math.max(1e-9, l1 - l0);
}
/** Pontos de cada jogada que marca no futebol americano: ensaio com e sem pontapé, pontapé aos postes e o resto. */
const PLAYS: ReadonlyArray<readonly [number, number]> = [[7, 0.52], [3, 0.38], [6, 0.05], [8, 0.035], [2, 0.015]];
const PLAY_MEAN = PLAYS.reduce((s, [v, p]) => s + v * p, 0);
/** Posses de bola de cada equipa num jogo inteiro. */
const DRIVES = 11.5;
/** Hipótese de cada soma de pontos quando se esperam `mean` nas posses que ainda faltam. */
function playRow(mean: number, left: number): number[] {
  const drives = Math.max(1, Math.round(DRIVES * left), Math.ceil(mean / PLAY_MEAN / 0.8)), scores = mean / PLAY_MEAN / drives;
  let row = [1];
  for (let i = 0; i < drives; i++) {
    const next = new Array<number>(row.length + 8).fill(0);
    row.forEach((p, k) => { if (p < 1e-10) return; next[k] += p * (1 - scores); for (const [v, q] of PLAYS) next[k + v] += p * scores * q; });
    row = next;
  }
  return row;
}
/** O que falta de um jogo de futebol americano, jogada a jogada. */
export function livePlays(home: number, away: number, now: readonly [number, number], left: number, rhythm?: ScoreRhythm | null): Cell[] {
  const lead = now[0] - now[1], h = playRow(Math.max(0.05, home * left * pace(rhythm, left, lead, 8)), left), a = playRow(Math.max(0.05, away * left * pace(rhythm, left, -lead, 8)), left), cells: Cell[] = [];
  let sum = 0;
  for (let i = 0; i < h.length; i++) for (let j = 0; j < a.length; j++) {
    const p = h[i] * a[j], x = now[0] + i, y = now[1] + j;
    if (p < 1e-7) continue;
    sum += p;
    if (x !== y) cells.push({ h: x, a: y, p }); else { const share = home / (home + away); cells.push({ h: x + 3, a: y, p: p * share }, { h: x, a: y + 3, p: p * (1 - share) }); }
  }
  return cells.map((c) => ({ ...c, p: c.p / sum }));
}

/** O que falta de um jogo de golos: marcador de agora mais os golos esperados na parte que falta. */
export function liveGoals(home: number, away: number, shape: GoalShape, now: readonly [number, number], left: number, rhythm?: ScoreRhythm | null): Cell[] {
  const ahead = now[0] - now[1], mh = Math.max(0.005, home * left * pace(rhythm, left, ahead, 1)), ma = Math.max(0.005, away * left * pace(rhythm, left, -ahead, 1)), size = Math.ceil(Math.max(mh, ma) + 5 * Math.sqrt(Math.max(mh, ma)) + 3);
  const h = goalRow(mh, shape.espalha, size), a = goalRow(ma, shape.espalha, size), map = new Map<number, number>(), share = home / (home + away);
  const put = (x: number, y: number, p: number) => map.set(x * 1000 + y, (map.get(x * 1000 + y) ?? 0) + p);
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
    const x = now[0] + i, y = now[1] + j, p = h[i] * a[j];
    if (p < 1e-9) continue;
    if (x !== y) put(x, y, p); else { put(x, y, p * shape.empate); put(x + 1, y, p * (1 - shape.empate) * share); put(x, y + 1, p * (1 - shape.empate) * (1 - share)); }
  }
  const sum = [...map.values()].reduce((s, v) => s + v, 0);
  return [...map].filter(([, p]) => p > 0).map(([key, p]) => ({ h: Math.floor(key / 1000), a: key % 1000, p: p / sum }));
}
/**
 * O que os jogos acabados mostram para lá da conta simples: `volta` é a parte da vantagem que costuma perder-se até ao
 * fim, e a incerteza que falta é `sd² × (a × tempo que falta + b)`, para a margem e para o total.
 */
export type Rhythm = { volta: number; margem: [a: number, b: number]; total: [a: number, b: number]; n: number };
export const PLAIN_RHYTHM: Rhythm = { volta: 0, margem: [1, 0], total: [1, 0], n: 0 };
export type RhythmSample = { left: number; lead: number; pre: { margin: number; total: number }; sd: { total: number; margem: number }; rest: { margin: number; total: number } };
/** Aprende o ritmo de uma prova com jogos acabados, vistos no fim de cada período. */
export function learnRhythm(samples: readonly RhythmSample[]): Rhythm | null {
  if (samples.length < 300) return null;
  let xy = 0, xx = 0;
  for (const s of samples) { const x = s.lead * s.left; xy += x * (s.rest.margin - s.pre.margin * s.left); xx += x * x; }
  const volta = Math.min(0.6, Math.max(0, -xy / Math.max(1, xx)));
  const spread = (value: (s: RhythmSample) => number): [number, number] => {
    // Reta entre o tempo que falta e o erro ao quadrado, em proporção do desvio de um jogo inteiro.
    let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const s of samples) { const y = value(s); n += 1; sx += s.left; sy += y; sxx += s.left ** 2; sxy += s.left * y; }
    // Só com um momento por jogo não há reta: a incerteza cresce com o tempo que falta.
    if (n * sxx - sx * sx < 1e-6) return [Number(Math.min(1.8, Math.max(0.4, sy / Math.max(1e-9, sx))).toFixed(4)), 0];
    const a = (n * sxy - sx * sy) / Math.max(1e-9, n * sxx - sx * sx), b = (sy - a * sx) / n, keep = (v: number, low: number, high: number) => Number(Math.min(high, Math.max(low, v)).toFixed(4));
    return [keep(a, 0.6, 1.8), keep(b, 0, 0.25)];
  };
  return {
    volta: Number(volta.toFixed(4)), n: samples.length,
    margem: spread((s) => (s.rest.margin - s.pre.margin * s.left + volta * s.lead * s.left) ** 2 / s.sd.margem ** 2), total: spread((s) => (s.rest.total - s.pre.total * s.left) ** 2 / s.sd.total ** 2),
  };
}
/** O que falta de um jogo de muitos pontos: a incerteza encolhe com o tempo (Stern, 1994). */
export function livePoints(pre: { margin: number; total: number }, sd: { total: number; margem: number }, now: readonly [number, number], left: number, rhythm: Rhythm = PLAIN_RHYTHM): Cell[] {
  // No último instante já não há margem para mais nada: a parte fixa também se apaga.
  const wide = ([a, b]: readonly [number, number]) => Math.sqrt(Math.max(0.002, a * left + b * Math.min(1, left / 0.08)));
  const m0 = now[0] - now[1] + pre.margin * left - rhythm.volta * (now[0] - now[1]) * left, t0 = now[0] + now[1] + pre.total * left, sm = Math.max(0.6, sd.margem * wide(rhythm.margem)), st = Math.max(0.6, sd.total * wide(rhythm.total));
  const cells: Cell[] = [], low = Math.max(now[0] + now[1], Math.floor(t0 - 3.6 * st)), high = Math.ceil(t0 + 3.6 * st), from = Math.floor(m0 - 3.6 * sm), to = Math.ceil(m0 + 3.6 * sm);
  const step = Math.max(1, Math.floor((high - low) / 70));
  for (let t = low; t <= high; t += step) for (let m = from; m <= to; m++) {
    if ((t + m) % 2 !== 0) continue;
    const h = (t + m) / 2, a = (t - m) / 2;
    if (h < now[0] || a < now[1]) continue;
    const p = Math.exp(-(((t - t0) / st) ** 2 + ((m - m0) / sm) ** 2) / 2);
    // Um empate resolve-se no prolongamento.
    if (m === 0) cells.push({ h: h + 3, a, p: p / 2 }, { h, a: a + 3, p: p / 2 }); else cells.push({ h, a, p });
  }
  const sum = cells.reduce((s, c) => s + c.p, 0);
  return sum > 0 ? cells.map((c) => ({ ...c, p: c.p / sum })) : [{ h: now[0] + (now[0] >= now[1] ? 1 : 0), a: now[1] + (now[0] >= now[1] ? 0 : 1), p: 1 }];
}

/** Com que unidade se mede a vantagem: um golo, ou uma posse de bola no futebol americano. */
export const leadUnit = (sport: string): number => (sport === "american-football" ? 8 : 1);
/** O que falta de um jogo, com a conta certa para cada desporto. */
export function liveGrid(sport: string, mean: { home: number; away: number }, sd: { total: number; margem: number }, now: readonly [number, number], left: number, own: { forma?: GoalShape; ritmo?: Rhythm; golos?: ScoreRhythm }): Cell[] {
  if (GOAL_SPORTS.has(sport)) return liveGoals(mean.home, mean.away, own.forma ?? PLAIN_SHAPE, now, left, own.golos);
  if (sport === "american-football") return livePlays(mean.home, mean.away, now, left, own.golos);
  return livePoints({ margin: mean.home - mean.away, total: mean.home + mean.away }, sd, now, left, own.ritmo);
}

export type SetSample = { p: number; toWin: 2 | 3; straight: boolean; total: number };
/** Escolhe o nível do serviço e a variação de dia para dia que explicam quantos encontros acabam sem sets perdidos e quantos jogos têm. */
export function learnSetShape(sport: "tenis" | "voleibol", samples: readonly SetSample[]): SetShape | null {
  if (samples.length < 150) return null;
  const buckets = new Map<string, { p: number; toWin: 2 | 3; n: number; straight: number; total: number }>();
  for (const s of samples) {
    const p = Math.round(Math.max(s.p, 1 - s.p) * 20) / 20, key = `${p}|${s.toWin}`, b = buckets.get(key) ?? { p, toWin: s.toWin, n: 0, straight: 0, total: 0 };
    b.n += 1; b.straight += s.straight ? 1 : 0; b.total += s.total; buckets.set(key, b);
  }
  const score = (shape: SetShape) => {
    let straight = 0, total = 0;
    for (const b of buckets.values()) { let c = 0, t = 0; for (const x of setGrid(sport, b.p, b.toWin, shape)) { if (Math.min(x.sh!, x.sa!) === 0) c += x.p; t += x.p * (x.h + x.a); } straight += b.straight - b.n * c; total += b.total - b.n * t; }
    return { straight: straight / samples.length, total: total / samples.length };
  };
  let best: { shape: SetShape; miss: number } | null = null;
  for (let dia = 0; dia <= (sport === "tenis" ? 0.6 : 0.24); dia += sport === "tenis" ? 0.06 : 0.02) {
    let low = 0.52, high = 0.9;
    if (sport === "tenis") for (let i = 0; i < 7; i++) { const mid = (low + high) / 2; if (score({ nivel: mid, dia }).total > 0) low = mid; else high = mid; }
    const shape = { nivel: sport === "tenis" ? Number(((low + high) / 2).toFixed(3)) : 0, dia: Number(dia.toFixed(2)) }, miss = Math.abs(score(shape).straight);
    if (!best || miss < best.miss) best = { shape, miss };
  }
  // Os pontos em falta repartem-se pelos sets jogados, que são perto de quatro.
  if (sport === "voleibol") best!.shape.nivel = Number(Math.min(6, Math.max(-6, score(best!.shape).total / 3.8)).toFixed(2));
  return best!.shape;
}

const GOAL_SPORTS = new Set(["hockey", "baseball", "lacrosse"]);
/** A conta certa para cada desporto de equipas: golo a golo quando há poucos, curva normal nos outros. */
export function teamView(sport: string, mean: { home: number; away: number }, pHome: number, sd: { total: number; margem: number; equipa: number }, shape?: GoalShape): ScoreView {
  if (GOAL_SPORTS.has(sport)) return gridView(goalGrid(Math.max(0.3, mean.home), Math.max(0.3, mean.away), shape ?? PLAIN_SHAPE, pHome));
  return normalView(pHome, mean.home + mean.away, { total: sd.total, margin: sd.margem, team: sd.equipa });
}
export const isGoalSport = (sport: string): boolean => GOAL_SPORTS.has(sport);
