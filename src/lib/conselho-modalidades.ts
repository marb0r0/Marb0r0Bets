/**
 * Especialistas das outras modalidades: cada um olha para uma coisa e diz, em pontos, o que o modelo base não vê.
 *
 * O modelo base (`pontos.ts`) continua a mandar. Todos os dias os pesos são reaprendidos com os jogos acabados e
 * testados só em jogos posteriores aos que serviram para os aprender. A margem e o total têm provas separadas: em
 * cada modalidade só entra em uso o que nesse teste errou menos do que o modelo base.
 */
import { eloKey } from "./elo.ts";
import { pairedBootstrapMeanDiff } from "./forecast-metrics.ts";

export type SportExpert = { id: string; nome: string; ve: string; tipo: "margem" | "total" };
type Measure = readonly [id: string, tipo: SportExpert["tipo"]];
const MEASURES = [
  ["longa", "margem"], ["curta", "margem"], ["embalo", "margem"], ["campo", "margem"], ["vespera", "margem"], ["folga", "margem"], ["carga", "margem"],
  ["viagem", "margem"], ["regresso", "margem"], ["confrontos", "margem"], ["resposta", "margem"], ["apertados", "margem"], ["serie", "margem"], ["elo", "margem"],
  ["longo-t", "total"], ["curto-t", "total"], ["ritmo-t", "total"], ["recinto-t", "total"], ["liga-t", "total"], ["cansaco-t", "total"], ["confrontos-t", "total"], ["desnivel-t", "total"], ["altura-t", "total"],
  // Os novos ficam no fim: as linhas já guardadas do basquetebol europeu continuam a valer.
  ["calendario", "margem"], ["calendario-t", "total"], ["titular", "margem"], ["titular-t", "total"],
  ["travado", "margem"],
] as const satisfies readonly Measure[];
export type MeasureId = (typeof MEASURES)[number][0];
export const MEASURE_COUNT = MEASURES.length;

const COMMON: Record<MeasureId, [nome: string, ve: string]> = {
  longa: ["Força da época", "o nível das equipas em muitos jogos"], curta: ["Força do momento", "o nível das equipas nos jogos mais recentes"],
  embalo: ["Embalo", "se têm rendido acima ou abaixo do esperado"], campo: ["Casa e fora", "quem muda mais entre casa e fora"],
  vespera: ["Jogo na véspera", "quem jogou no dia anterior"], folga: ["Descanso", "dias de descanso de cada equipa"], carga: ["Calendário cheio", "jogos na última semana"],
  viagem: ["Viagens", "jogos seguidos fora de casa"], regresso: ["Regresso a casa", "primeiro jogo em casa depois de uma viagem"],
  confrontos: ["Confronto direto", "como têm corrido os jogos entre as duas"], resposta: ["Resposta", "o que fazem depois de um jogo muito bom ou muito mau"],
  apertados: ["Vitórias apertadas", "quem ganhou mais do que a diferença de pontos justifica"], serie: ["Séries", "vitórias e derrotas seguidas"], elo: ["Elo", "quem ganha a quem, com casa, margem e mudanças de época"],
  "longo-t": ["Marca da época", "quanto se marca nos jogos das duas em muitos jogos"], "curto-t": ["Marca do momento", "quanto se tem marcado nos jogos recentes"],
  "ritmo-t": ["Ritmo", "jogos recentes acima ou abaixo do total esperado"], "recinto-t": ["Recinto", "recintos onde se marca mais ou menos"],
  "liga-t": ["Ritmo do campeonato", "se a prova anda a marcar mais ou menos"], "cansaco-t": ["Cansaço e pontos", "quanto se marca quando há pouco descanso"],
  "confrontos-t": ["Pontos entre as duas", "quanto se marca quando se encontram"], "desnivel-t": ["Jogos desequilibrados", "quanto se marca quando uma é muito mais forte"],
  "altura-t": ["Altura da época", "quanto se marca em cada altura do ano"],
  calendario: ["Calendário", "resultados lidos à luz do que cada adversário vale hoje"], "calendario-t": ["Calendário e pontos", "quanto marcam e sofrem, descontando a força dos adversários"],
  titular: ["Titular do dia", "se joga alguém melhor ou pior do que o habitual"], "titular-t": ["Titular e pontos", "quanto se marca com quem começa o jogo"],
  travado: ["Goleadas travadas", "o calendário outra vez, em que ganhar por 40 pouco mais vale do que ganhar por 20"],
};
/** O que cada especialista vê de próprio em cada modalidade. */
const OWN: Record<string, Partial<Record<MeasureId, [nome: string, ve: string]>>> = {
  basketball: { vespera: ["Segunda noite seguida", "quem jogou na noite anterior"], carga: ["Rotação curta", "jogos na última semana"], "ritmo-t": ["Posses de bola", "jogos mais rápidos ou mais lentos do que o esperado"], "desnivel-t": ["Titulares no banco", "quanto se marca quando o jogo se decide cedo"] },
  hockey: { vespera: ["Guarda-redes de reserva", "quem jogou na véspera e costuma trocar de guarda-redes"], "ritmo-t": ["Golos recentes", "jogos com mais ou menos golos do que o esperado"], "recinto-t": ["Gelo de casa", "pavilhões com mais ou menos golos"], "liga-t": ["Golos na liga", "se a prova anda a ter mais ou menos golos"], apertados: ["Prolongamentos", "quem tem ganhado por um golo mais do que devia"] },
  "american-football": { folga: ["Semana de folga", "quem vem de descanso maior ou de semana curta"], "altura-t": ["Frio e vento", "quanto se marca no inverno"], "recinto-t": ["Estádio", "estádios onde se marca mais ou menos"] },
  baseball: { titular: ["Lançador inicial", "se lança alguém melhor ou pior do que o habitual da equipa"], "titular-t": ["Lançadores e corridas", "quantas corridas costumam sofrer os dois lançadores"], "recinto-t": ["Estádio", "estádios que dão mais ou menos corridas"], "altura-t": ["Calor", "a bola voa mais no verão"], carga: ["Lançadores gastos", "jogos na última semana"], confrontos: ["Série entre as duas", "como têm corrido os jogos seguidos entre as duas"], apertados: ["Jogos por uma corrida", "quem tem ganhado à justa mais do que devia"] },
  rugby: { "altura-t": ["Campo molhado", "quanto se marca no inverno"], resposta: ["Resposta", "o que fazem depois de uma goleada"], folga: ["Semanas de descanso", "quem vem de paragem"] },
  "australian-football": { viagem: ["Viagens longas", "quem atravessa o país para jogar"], folga: ["Dias entre jogos", "semanas curtas e folgas"] },
  lacrosse: { "ritmo-t": ["Golos recentes", "jogos com mais ou menos golos do que o esperado"], vespera: ["Fim de semana duplo", "quem jogou na véspera"] },
};
const SKIP: Record<string, readonly MeasureId[]> = {
  "american-football": ["vespera", "carga", "cansaco-t"], rugby: ["vespera", "carga", "cansaco-t"], "australian-football": ["vespera", "carga", "cansaco-t"],
};
/** Medidas que só se provaram nalgumas modalidades. */
const ONLY: Partial<Record<MeasureId, readonly string[]>> = { titular: ["baseball"], "titular-t": ["baseball"], travado: ["basketball"] };
/** Um lugar por medida, pela mesma ordem dos valores. `null` nas que não fazem sentido nessa modalidade. */
const expertAt = (sport: string, i: number): SportExpert | null => {
  const [id, tipo] = MEASURES[i];
  if (SKIP[sport]?.includes(id) || (ONLY[id] && !ONLY[id].includes(sport))) return null;
  const [nome, ve] = OWN[sport]?.[id] ?? COMMON[id];
  return { id, tipo, nome, ve };
};
export const sportExperts = (sport: string): SportExpert[] => MEASURES.flatMap((_, i) => expertAt(sport, i) ?? []);

const DAY = 86_400_000;
type Played = [at: number, home: 0 | 1, margin: number, total: number, won: number];
/** Estado de uma equipa: notas lentas e rápidas, desvios em casa e fora, sorte e os últimos jogos. */
export type CouncilTeam = { l: [number, number]; r: [number, number]; c: number; f: number; t: number; s: number; e: number; j: Played[]; /** O que a equipa costuma sofrer a mais com os titulares que usa. */ y?: number };
/** Ataque e defesa de todas as equipas resolvidos em conjunto (scripts/calendario.ts). */
export type CalendarNotes = { media: number; casa: number; equipas: Record<string, [ataque: number, defesa: number]> };
export const newCalendar = (): CalendarNotes => ({ media: 0, casa: 0, equipas: {} });
/** Diferença esperada pelas notas do calendário. `null` se faltar uma das equipas. */
export function calendarGap(notes: CalendarNotes | undefined, home: string, away: string, neutral = false): number | null {
  const h = notes && own(notes.equipas, home), a = notes && own(notes.equipas, away);
  return h && a ? h[0] + a[1] - a[0] - h[1] + (neutral ? 0 : notes.casa) : null;
}
/** O mesmo total, com a diferença de uma goleada encolhida: acima de um desvio e pouco, cada ponto a mais conta cada vez menos. */
export function cappedScore(hs: number, as: number, sd: number): [home: number, away: number] {
  const limit = Math.max(1, 1.2 * sd), gap = limit * Math.tanh((hs - as) / limit);
  return [(hs + as + gap) / 2, (hs + as - gap) / 2];
}
export type CouncilState = { calendario?: CalendarNotes; /** O mesmo calendário com as goleadas travadas. */ travado?: CalendarNotes; /** Por titular: pontos sofridos a mais e em quantos jogos. */ titulares?: Record<string, [soma: number, n: number]>; liga: Record<string, number>; pares: Record<string, [margin: number, total: number, n: number, at: number]>; equipas: Record<string, CouncilTeam> };
export const newCouncil = (): CouncilState => ({ liga: {}, pares: {}, equipas: {} });
export type CouncilGame = { league: string; at: number; home: string; away: string; neutral?: boolean; /** Quem começa: no basebol, o lançador de cada equipa. */ titulares?: readonly [home: string, away: string] | null };
/** `elo` traz o passo e a vantagem de casa da modalidade; `carry`, o que fica da época anterior. */
type Base = { elo: { k: number; home: number }; home: number; away: number; mean: number; edge: number; sd: { margem: number; total: number } };

const own = <T>(map: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined);
const fresh = (): CouncilTeam => ({ l: [0, 0], r: [0, 0], c: 0, f: 0, t: 0, s: 0, e: 0, j: [] });
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / Math.max(3, xs.length) : 0);
const pair = (h: string, a: string): [string, 1 | -1] => (h < a ? [`${h}|${a}`, 1] : [`${a}|${h}`, -1]);
const eloGap = (h: CouncilTeam, a: CouncilTeam, game: CouncilGame, base: Base) => h.e - a.e + (game.neutral ? 0 : base.elo.home);
const KEEP = 10, SLOW = 0.012, FAST = 0.1;
/** Jogos imaginários de um titular médio e quanto se esquece a cada jogo (metade em 30). */
const STARTER_PRIOR = 20, STARTER_FADE = 0.5 ** (1 / 30), USUAL_HITS = 8.3, RUNS_PER_HIT = 0.55;
const starterNote = (state: CouncilState, id: string) => { const x = own(state.titulares ?? {}, id); return x ? x[0] / (x[1] + STARTER_PRIOR) : 0; };

/** O que cada especialista vê antes do jogo, em pontos ou em contagens. Nunca olha para o resultado. */
export function councilValues(state: CouncilState, game: CouncilGame, base: Base): number[] {
  const hk = eloKey(game.home), ak = eloKey(game.away), h = own(state.equipas, hk) ?? fresh(), a = own(state.equipas, ak) ?? fresh();
  const [key, sign] = pair(hk, ak), met = own(state.pares, key), edge = game.neutral ? 0 : base.edge;
  const margin = base.home - base.away, total = base.home + base.away;
  const last = (t: CouncilTeam) => t.j[t.j.length - 1];
  const rest = (t: CouncilTeam) => (last(t) ? Math.max(0, (game.at - last(t)[0]) / DAY) : 7);
  const tired = (t: CouncilTeam) => (rest(t) < 1.6 ? 1 : 0);
  const free = (t: CouncilTeam) => Math.log1p(Math.min(14, rest(t)));
  const load = (t: CouncilTeam) => t.j.filter((g) => game.at - g[0] < 7.3 * DAY).length;
  const road = (t: CouncilTeam) => { let n = 0; for (let i = t.j.length - 1; i >= 0 && !t.j[i][1] && game.at - t.j[i][0] < 21 * DAY; i--) n += 1; return n; };
  const recent = (t: CouncilTeam, at: 2 | 3) => avg(t.j.slice(-5).map((g) => g[at]));
  const streak = (t: CouncilTeam) => { const w = last(t)?.[4] ?? 0; let n = 0; for (let i = t.j.length - 1; i >= 0 && t.j[i][4] === w; i--) n += 1; return w * Math.min(6, n); };
  const strength = (k: "l" | "r") => h[k][0] - h[k][1] - a[k][0] + a[k][1] + edge - margin;
  const scoring = (k: "l" | "r") => h[k][0] + h[k][1] + a[k][0] + a[k][1] + base.mean - total;
  const cap = (v: number, sd: number) => Math.max(-2 * sd, Math.min(2 * sd, v));
  const cal = state.calendario, hc = cal && own(cal.equipas, hk), ac = cal && own(cal.equipas, ak);
  // Pontos que cada equipa deve sofrer a mais hoje do que com os titulares do costume.
  const capped = calendarGap(state.travado, hk, ak, game.neutral);
  const [hw, aw] = game.titulares ? [starterNote(state, game.titulares[0]) - (h.y ?? 0), starterNote(state, game.titulares[1]) - (a.y ?? 0)] : [0, 0];
  return [
    strength("l"), strength("r"), recent(h, 2) - recent(a, 2), h.c - a.f, tired(a) - tired(h), free(h) - free(a), load(a) - load(h),
    game.neutral ? 0 : Math.log1p(road(a)), game.neutral ? 0 : Math.min(1, road(h) / 3), (met?.[0] ?? 0) * sign, cap(last(h)?.[2] ?? 0, base.sd.margem) - cap(last(a)?.[2] ?? 0, base.sd.margem),
    h.s - a.s, streak(h) - streak(a),
    // Uma diferença de Elo passa a pontos pela mesma curva que dá a hipótese de vitória.
    (base.sd.margem * eloGap(h, a, game, base) * Math.LN10) / 400 / 1.7 - margin,
    scoring("l"), scoring("r"), recent(h, 3) + recent(a, 3), game.neutral ? 0 : h.t, own(state.liga, game.league) ?? 0, tired(h) + tired(a), met?.[1] ?? 0, Math.abs(margin) - 0.6 * base.sd.margem,
    Math.cos(((new Date(game.at).getUTCMonth() + 0.5 - 7) / 12) * 2 * Math.PI),
    (calendarGap(cal, hk, ak, game.neutral) ?? margin) - margin, hc && ac ? 2 * cal.media + hc[0] + hc[1] + ac[0] + ac[1] - total : 0,
    aw - hw, hw + aw, capped === null ? 0 : capped - margin,
  ];
}

/** Aprende com o resultado, comparando-o com o que o modelo base esperava. */
export function councilLearn(state: CouncilState, game: CouncilGame & { hs: number; as: number; /** Basebol: batidas de cada equipa. */ batidas?: readonly [home: number, away: number] | null }, base: Base): void {
  const hk = eloKey(game.home), ak = eloKey(game.away), h = (state.equipas[hk] ??= fresh()), a = (state.equipas[ak] ??= fresh());
  const dm = game.hs - game.as - (base.home - base.away), dt = game.hs + game.as - (base.home + base.away), edge = game.neutral ? 0 : base.edge / 2, half = base.mean / 2;
  for (const [k, rate] of [["l", SLOW], ["r", FAST]] as const) {
    const dh = game.hs - (half + h[k][0] + a[k][1] + edge), da = game.as - (half + a[k][0] + h[k][1] - edge);
    h[k][0] += rate * dh; a[k][1] += rate * dh; a[k][0] += rate * da; h[k][1] += rate * da;
  }
  if (!game.neutral) { h.c += 0.06 * (dm - h.c); a.f += 0.06 * (-dm - a.f); h.t += 0.04 * (dt - h.t); }
  const won = Math.sign(game.hs - game.as), z = (game.hs - game.as) / Math.max(1, base.sd.margem), likely = z / Math.sqrt(1 + z * z);
  const gap = eloGap(h, a, game, base), size = Math.log(Math.abs(game.hs - game.as) + 1) * (2.2 / (gap * won * 0.001 + 2.2));
  const change = base.elo.k * (won ? size : 1) * ((won + 1) / 2 - 1 / (1 + 10 ** (-gap / 400)));
  h.e += change; a.e -= change;
  h.s += 0.06 * (won - likely - h.s); a.s += 0.06 * (likely - won - a.s);
  state.liga[game.league] = (own(state.liga, game.league) ?? 0) * 0.985 + 0.015 * dt;
  const [key, sign] = pair(hk, ak), met = (state.pares[key] ??= [0, 0, 0, 0]);
  met[0] += 0.2 * (dm * sign - met[0]); met[1] += 0.2 * (dt - met[1]); met[2] += 1; met[3] = game.at;
  h.j.push([game.at, 1, dm, dt, won]); a.j.push([game.at, 0, -dm, dt, -won]);
  for (const t of [h, a]) if (t.j.length > KEEP) t.j.shift();
  if (game.titulares) {
    const notes = (state.titulares ??= {});
    // As batidas dependem menos da sorte do que as corridas: cada uma conta metade.
    const miss = (runs: number, hits: number | undefined) => (hits === undefined ? runs : 0.5 * runs + 0.5 * RUNS_PER_HIT * (hits - USUAL_HITS));
    for (const [id, team, over] of [[game.titulares[0], h, miss(game.as - base.away, game.batidas?.[1])], [game.titulares[1], a, miss(game.hs - base.home, game.batidas?.[0])]] as const) {
      const [sum, n] = own(notes, id) ?? [0, 0];
      notes[id] = [sum * STARTER_FADE + over, n * STARTER_FADE + 1];
      team.y = (team.y ?? 0) * 0.93 + 0.07 * starterNote(state, id);
    }
  }
}

/** Época nova: as notas aproximam-se da média e os hábitos da época anterior esquecem-se. */
export function councilSeason(state: CouncilState, name: string, carry: number): void {
  const t = own(state.equipas, eloKey(name));
  if (!t) return;
  for (const k of ["l", "r"] as const) t[k] = [t[k][0] * carry, t[k][1] * carry];
  t.e *= 0.65; t.s *= 0.3; t.j = t.j.slice(-1).map(([at, home]) => [at, home, 0, 0, 0]);
}

/** Um jogo já acabado: o que os especialistas viam antes e quanto o modelo base falhou. */
export type CouncilRow = { x: number[]; m: number; t: number };
/** Peso de cada medida; o desvio que os especialistas propõem é a soma de peso × valor. */
export type CouncilPart = { ativo: boolean; n: number; ganho: number; intervalo: [number, number]; pesos: number[] };
export type SportCouncil = { margem: CouncilPart; total: CouncilPart };
const MIN_ROWS = 400;
const indexes = (sport: string, tipo: SportExpert["tipo"]) => MEASURES.flatMap((m, i) => (m[1] === tipo && expertAt(sport, i) ? [i] : []));

/** Regressão com travão: só um sinal que se repete em muitos jogos ganha peso. */
function fit(rows: CouncilRow[], cols: number[], y: "m" | "t", brake: number): number[] {
  const size = cols.length, scale = cols.map((c) => Math.sqrt(rows.reduce((s, r) => s + r.x[c] ** 2, 0) / rows.length) || 1);
  const m = Array.from({ length: size }, () => new Array<number>(size + 1).fill(0));
  for (const r of rows) for (let i = 0; i < size; i++) {
    const v = r.x[cols[i]] / scale[i];
    for (let j = 0; j < size; j++) m[i][j] += v * r.x[cols[j]] / scale[j];
    m[i][size] += v * r[y];
  }
  for (let i = 0; i < size; i++) m[i][i] += brake;
  for (let i = 0; i < size; i++) for (let k = 0; k < size; k++) if (k !== i) { const f = m[k][i] / m[i][i]; for (let j = i; j <= size; j++) m[k][j] -= f * m[i][j]; }
  return cols.map((_, i) => m[i][size] / m[i][i] / scale[i]);
}
const nudge = (x: number[], cols: number[], weights: number[]) => cols.reduce((s, c, i) => s + x[c] * weights[i], 0);

const BRAKES = [300, 1000, 3000, 10_000];
/** Só falam os especialistas que, sozinhos, já tinham acertado para o mesmo lado nos jogos anteriores. */
const useful = (rows: CouncilRow[], cols: number[], y: "m" | "t") => cols.filter((c) => {
  let xx = 0, xy = 0, yy = 0;
  for (const r of rows) { xx += r.x[c] ** 2; xy += r.x[c] * r[y]; yy += r[y] ** 2; }
  return xx > 0 && Math.abs(xy) / Math.sqrt(xx * (yy / rows.length)) >= MIN_T;
});
const MIN_T = 2;

function learnPart(rows: CouncilRow[], sport: string, tipo: SportExpert["tipo"]): { part: CouncilPart; shift: number[] } {
  const y = tipo === "margem" ? "m" : "t", all = indexes(sport, tipo), shift = new Array<number>(rows.length).fill(0);
  const none: CouncilPart = { ativo: false, n: 0, ganho: 0, intervalo: [0, 0], pesos: new Array<number>(MEASURE_COUNT).fill(0) };
  if (rows.length < MIN_ROWS) return { part: none, shift };
  const error = (train: CouncilRow[], test: CouncilRow[], brake: number) => { const cols = useful(train, all, y), w = fit(train, cols, y, brake); return test.reduce((s, r) => s + (r[y] - nudge(r.x, cols, w)) ** 2, 0); };
  // O travão escolhe-se só com jogos mais antigos do que os do teste.
  const choose = (older: CouncilRow[]) => { const cut = Math.floor(older.length * 0.65); return BRAKES.map((b) => [b, error(older.slice(0, cut), older.slice(cut), b)]).sort((a, b) => a[1] - b[1])[0][0]; };
  const start = Math.floor(rows.length * 0.5), step = Math.ceil((rows.length - start) / 5), diffs: number[] = [];
  for (let from = start; from < rows.length; from += step) {
    const older = rows.slice(0, from), cols = useful(older, all, y), w = fit(older, cols, y, choose(older));
    for (let i = from; i < Math.min(rows.length, from + step); i++) { shift[i] = nudge(rows[i].x, cols, w); diffs.push((rows[i][y] - shift[i]) ** 2 - rows[i][y] ** 2); }
  }
  const plain = rows.slice(start).reduce((s, r) => s + r[y] ** 2, 0) / diffs.length, test = pairedBootstrapMeanDiff(diffs, { iterations: 1000 }), round = (v: number) => Number(((-v / plain) * 100).toFixed(2));
  const cols = useful(rows, all, y), final = fit(rows, cols, y, choose(rows)), pesos = new Array<number>(MEASURE_COUNT).fill(0);
  cols.forEach((c, i) => { pesos[c] = Number(final[i].toPrecision(4)); });
  if (!test) return { part: { ...none, pesos }, shift };
  return { part: { ativo: test.high < 0, n: diffs.length, ganho: round(test.mean), intervalo: [round(test.high), round(test.low)], pesos }, shift };
}
/** Aprende os pesos e devolve também a correção que cada jogo do teste teria tido, para medir as apostas com ela. */
export function learnCouncil(rows: CouncilRow[], sport: string): { conselho: SportCouncil; shifts: Array<[margem: number, total: number]> } {
  const m = learnPart(rows, sport, "margem"), t = learnPart(rows, sport, "total");
  return { conselho: { margem: m.part, total: t.part }, shifts: rows.map((_, i) => [m.part.ativo ? m.shift[i] : 0, t.part.ativo ? t.shift[i] : 0]) };
}

/** O que segue para o ecrã: a prova, os pesos e, só quando alguém está em uso, o estado das equipas que ainda jogam. */
export type PublishedCouncil = { sport: string; resultado: SportCouncil; sd: { margem: number; total: number }; elo: { k: number; home: number }; estado?: CouncilState };
export function publishCouncil(sport: string, resultado: SportCouncil, state: CouncilState, base: Pick<PublishedCouncil, "sd" | "elo">, oldest: number): PublishedCouncil {
  const out: PublishedCouncil = { sport, resultado, ...base };
  if (!resultado.margem.ativo && !resultado.total.ativo) return out;
  const r = (v: number) => Number(v.toFixed(2)), two = ([a, b]: [number, number]): [number, number] => [r(a), r(b)];
  const uses = (id: MeasureId) => { const i = MEASURES.findIndex((m) => m[0] === id); return resultado[MEASURES[i][1]].ativo && resultado[MEASURES[i][1]].pesos[i] !== 0; };
  const alive = Object.entries(state.equipas).filter(([, t]) => (t.j[t.j.length - 1]?.[0] ?? 0) >= oldest), names = new Set(alive.map(([k]) => k));
  const slim = (cal: CalendarNotes): CalendarNotes => ({ media: r(cal.media), casa: r(cal.casa), equipas: Object.fromEntries(Object.entries(cal.equipas).filter(([k]) => names.has(k)).map(([k, v]) => [k, two(v)])) });
  out.estado = {
    ...(state.calendario && (uses("calendario") || uses("calendario-t")) ? { calendario: slim(state.calendario) } : {}),
    ...(state.travado && uses("travado") ? { travado: slim(state.travado) } : {}),
    ...(state.titulares && (uses("titular") || uses("titular-t")) ? { titulares: Object.fromEntries(Object.entries(state.titulares).filter(([, [, n]]) => n >= 2).map(([k, v]) => [k, two(v)])) } : {}),
    liga: Object.fromEntries(Object.entries(state.liga).map(([k, v]) => [k, r(v)])),
    pares: uses("confrontos") || uses("confrontos-t") ? Object.fromEntries(Object.entries(state.pares).filter(([k, p]) => p[2] >= 2 && k.split("|").every((n) => names.has(n))).map(([k, [m, t, n]]) => [k, [r(m), r(t), n, 0]])) : {},
    equipas: Object.fromEntries(alive.map(([k, t]) => [k, { l: two(t.l), r: two(t.r), c: r(t.c), f: r(t.f), t: r(t.t), s: r(t.s), e: r(t.e), ...(t.y ? { y: Number(t.y.toFixed(3)) } : {}), j: t.j.map(([at, home, m, total, won]): Played => [at, home, r(m), r(total), won]) }])),
  };
  return out;
}

export type SportOpinion = SportExpert & { pontos: number };
/** O que cada especialista em uso acrescenta a um jogo, em pontos: a favor da casa na margem, a mais no total. */
export function councilOpinions(council: SportCouncil, sport: string, values: number[]): SportOpinion[] {
  return MEASURES.flatMap(([, tipo], i) => {
    const expert = expertAt(sport, i), part = council[tipo];
    return expert && part.ativo && part.pesos[i] ? [{ ...expert, pontos: part.pesos[i] * values[i] }] : [];
  });
}
