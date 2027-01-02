/**
 * Mercados especiais: cantos e remates das equipas, remates dos jogadores, e pontos, triplos, ressaltos e assistências na
 * NBA. Só contas, sem rede: `scripts/especiais.ts` recolhe os números. Cada tipo só se publica depois de cumprir o
 * prometido em jogos que ainda não conhecia; essa prova repete-se sozinha em cada recolha.
 */
import type { SavedPick } from "./day-picks.ts";
import { lisbonDay } from "./hora.ts";
import { paceTitle } from "./lances-nome.ts";
import type { OtherSport } from "./multi-sport-types.ts";

export type SpecialSource = "equipas" | "futebol" | "nba" | "nhl" | "nfl";
export type Stat = "cantos" | "remates" | "alvo" | "pontos" | "triplos" | "ressaltos" | "assistencias" | "passe" | "corrida" | "rececao" | "rececoes" | "td" | "cedo" | "amarelos";
export type SpecialPick = SavedPick & {
  fonte: SpecialSource; estat: Stat; /** Quantos tem de fazer, no mínimo (mais) ou no máximo (menos). */ meta: number; lado: "mais" | "menos";
  /** Identificador do jogador; nas equipas, "casa", "fora" ou "jogo". */ quem: string;
  liga: string; /** Campeonato na ESPN, para ir buscar os números logo que o jogo acaba. */ ligaId?: string; porque: string;
  /** Soube-se antes do jogo que não joga, ou não entra de início. */ fora?: true;
  /** Entrou no lugar de um jogador que ficou de fora: a chave da aposta que substitui. */ troca?: string;
  /** Quanto fez, depois de acabar. */ fez?: number;
  /** O jogador não entrou, ou não há números do jogo: não conta. */ nula?: true;
};
export type Cell = { n: number; previsto: number; certo: number };
export type SpecialFile = { em: string; desde: string; escolhas: SpecialPick[]; /** Outras apostas dos mesmos jogos, para trocar se um jogador ficar de fora. */ reservas?: SpecialPick[]; prova: Record<string, Cell>; jogos: Partial<Record<SpecialSource, number>> };

/** Hipótese de chegar a `k` ou mais, com média `mean` e uma dispersão `spread` vezes a média. */
export function atLeast(mean: number, k: number, spread: number): number {
  if (k <= 0) return 1;
  if (!(mean > 0)) return 0;
  let term: number, sum = 0;
  if (spread <= 1.01) { term = Math.exp(-mean); for (let i = 0; i < k; i++) { sum += term; term *= mean / (i + 1); } return Math.max(0, 1 - sum); }
  const size = mean / (spread - 1), p = 1 / spread;
  term = p ** size;
  for (let i = 0; i < k; i++) { sum += term; term *= ((size + i) / (i + 1)) * (1 - p); }
  return Math.max(0, 1 - sum);
}

/** Faixas: seguras, normais e odds mais altas. */
export const BANDS = [{ id: "s", low: 0.68, high: 0.84, ideal: 0.77 }, { id: "n", low: 0.52, high: 0.68, ideal: 0.6 }, { id: "a", low: 0.27, high: 0.5, ideal: 0.4 }] as const;
export type BandId = (typeof BANDS)[number]["id"];
export const bandOf = (p: number): BandId | null => BANDS.find((b) => p >= b.low && p < b.high)?.id ?? null;
const tierFor = (p: number): SavedPick["tier"] => (1 / p <= 1.25 ? "cautelosas" : 1 / p <= 1.6 ? "normais" : "arriscadas");

export const PROOF_MIN = 250;
/** Cumpre o prometido, com a folga que o acaso explica. */
export function proven(cell: Cell | undefined): boolean {
  if (!cell || cell.n < PROOF_MIN) return false;
  const noise = 1.3 * Math.sqrt((cell.previsto * (1 - cell.previsto)) / cell.n);
  return cell.previsto - cell.certo <= Math.max(0.02, Math.min(0.035, noise));
}
export type Cells = Record<string, Cell>;
export const note = (cells: Cells, key: string, p: number, won: boolean) => { const c = (cells[key] ??= { n: 0, previsto: 0, certo: 0 }); c.n += 1; c.previsto += p; c.certo += won ? 1 : 0; };
export const closed = (cells: Cells): Cells => Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, { n: c.n, previsto: Number((c.previsto / c.n).toFixed(4)), certo: Number((c.certo / c.n).toFixed(4)) }]));
export const proofKey = (fonte: SpecialSource, estat: Stat, lado: "mais" | "menos", band: BandId, scope = ""): string => `${fonte}|${estat}${scope ? `|${scope}` : ""}|${lado}|${band}`;

/* ---------- Jogadores ---------- */
/** Uma linha por jogador e jogo: `v` são os números, pela ordem de `PLAYER_STATS`. */
export type PlayerLine = [id: string, nome: string, titular: 0 | 1, minutos: number, v: number[]];
export type PlayerGame = { at: number; liga: string; lados: [casa: { eq: string; j: PlayerLine[] }, fora: { eq: string; j: PlayerLine[] }] };
export type PlayerFile = Record<string, PlayerGame>;
type PlayerSource = Exclude<SpecialSource, "equipas">;
const YARDS = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100];
/** Nas jardas, quem faz mais também varia mais: a dispersão cresce com a média. */
const WIDE: ReadonlySet<Stat> = new Set(["passe", "corrida", "rececao"]);
export const PLAYER_STATS: Record<PlayerSource, Array<{ estat: Stat; metas: number[] }>> = {
  nba: [{ estat: "pontos", metas: [8, 10, 12, 15, 18, 20, 22, 25, 28, 30, 35] }, { estat: "triplos", metas: [1, 2, 3, 4, 5] }, { estat: "ressaltos", metas: [4, 5, 6, 8, 10, 12] }, { estat: "assistencias", metas: [2, 3, 4, 5, 6, 8, 10] }],
  nhl: [{ estat: "remates", metas: [1, 2, 3, 4, 5] }],
  nfl: [{ estat: "passe", metas: [150, 175, 200, 225, 250, 275, 300, 325] }, { estat: "corrida", metas: YARDS }, { estat: "rececao", metas: YARDS }, { estat: "rececoes", metas: [2, 3, 4, 5, 6, 7, 8] }, { estat: "td", metas: [1, 2] }],
  futebol: [{ estat: "remates", metas: [1, 2, 3, 4] }, { estat: "alvo", metas: [1, 2] }],
};
/** Quem joga pouco muda demais de jogo para jogo. */
const MIN_MINUTES: Record<PlayerSource, number> = { nba: 20, nhl: 0, nfl: 0, futebol: 0 };
/** Um touchdown é raro: uma boa série recua para o que é normal num titular. */
const RARE = 14, USUAL_TD = 0.25;
const MIN_GAMES = 7, RECENT = 5, FAST = 0.88, SLOW = 0.985, PULL = 5, RIVAL = 12;

type Form = { fast: [sum: number, weight: number]; slow: [sum: number, weight: number]; };
type Person = { nome: string; eq: string; jogos: number; stats: Form[]; minutos: number; ultimos: Array<{ jogo: string; titular: boolean }> };
export class PlayerModel {
  readonly pessoas = new Map<string, Person>();
  private readonly allowed = new Map<string, Array<[sum: number, weight: number]>>();
  private readonly league: Array<[sum: number, games: number]>;
  private readonly off: Array<{ seen: number; said: number; gap: number; wide: number; n: number }>;
  readonly lastGame = new Map<string, string>();
  readonly fonte: PlayerSource;
  constructor(fonte: PlayerSource) {
    this.fonte = fonte;
    this.league = PLAYER_STATS[fonte].map(() => [0, 0]);
    this.off = PLAYER_STATS[fonte].map(() => ({ seen: 0, said: 0, gap: 0, wide: 0, n: 0 }));
  }
  /** Média esperada deste jogador contra este adversário; `null` quando ainda não se sabe o bastante. */
  mean(id: string, stat: number, rival: string): number | null {
    const p = this.pessoas.get(id);
    if (!p || p.jogos < MIN_GAMES || p.minutos < MIN_MINUTES[this.fonte]) return null;
    const { fast, slow } = p.stats[stat], rare = PLAYER_STATS[this.fonte][stat].estat === "td" ? RARE : 0, long = (slow[0] + rare * USUAL_TD) / (slow[1] + rare), pull = rare ? PULL * 2 : PULL, now = (fast[0] + pull * long) / (fast[1] + pull), own = this.allowed.get(rival)?.[stat], [sum, games] = this.league[stat], usual = games ? sum / games : 0;
    const factor = own && usual > 0 ? (own[0] + RIVAL * usual) / (own[1] + RIVAL) / usual : 1, miss = this.off[stat];
    // Se nos últimos jogos se previu sempre a mais ou a menos, corrige-se por igual.
    return now * factor * (miss.n > 400 && miss.said > 150 ? Math.min(1.08, Math.max(0.92, miss.seen / miss.said)) : 1);
  }
  spread(stat: number, mean: number): number {
    const m = this.off[stat];
    if (WIDE.has(PLAYER_STATS[this.fonte][stat].estat)) return 1 + mean * (m.n > 300 ? Math.max(0, m.gap - m.said) / m.wide : 0.45);
    return m.said > 300 ? Math.max(1, m.gap / m.said) : 1.3;
  }
  /** Titular quase sempre e no último jogo da equipa: sem isto não se sabe se joga. */
  steady(id: string): boolean {
    const p = this.pessoas.get(id);
    return Boolean(p && p.ultimos.length >= RECENT && p.ultimos.filter((g) => g.titular).length >= RECENT - 1 && p.ultimos[p.ultimos.length - 1].jogo === this.lastGame.get(p.eq));
  }
  learn(id: string, game: PlayerGame): void {
    // Tudo o que se esperava é calculado antes de este jogo mexer em qualquer média.
    const before = new Map(game.lados.flatMap((side, i) => side.j.filter((j) => j[3] > 0 && this.steady(j[0])).map((j) => [j[0], PLAYER_STATS[this.fonte].map((_, s) => this.mean(j[0], s, game.lados[1 - i].eq))] as const)));
    for (const [i, side] of game.lados.entries()) {
      const rival = game.lados[1 - i].eq, played = side.j.filter((j) => j[3] > 0);
      if (!played.length) continue;
      const totals = PLAYER_STATS[this.fonte].map((_, s) => played.reduce((sum, j) => sum + (j[4][s] ?? 0), 0)), given = this.allowed.get(rival) ?? totals.map((): [number, number] => [0, 0]);
      totals.forEach((total, s) => { given[s] = [given[s][0] * 0.97 + total, given[s][1] * 0.97 + 1]; this.league[s][0] += total; this.league[s][1] += 1; });
      this.allowed.set(rival, given);
      this.lastGame.set(side.eq, id);
      for (const [pid, nome, titular, minutos, v] of played) {
        const p = this.pessoas.get(pid) ?? { nome, eq: side.eq, jogos: 0, minutos, stats: v.map((): Form => ({ fast: [0, 0], slow: [0, 0] })), ultimos: [] };
        v.forEach((value, s) => {
          const said = before.get(pid)?.[s] ?? null;
          if (said !== null) { const m = this.off[s]; m.seen = m.seen * 0.9995 + value; m.said = m.said * 0.9995 + said; m.gap = m.gap * 0.9995 + (value - said) ** 2; m.wide = m.wide * 0.9995 + said ** 2; m.n += 1; }
        });
        v.forEach((value, s) => { const f = p.stats[s]; f.fast = [f.fast[0] * FAST + value, f.fast[1] * FAST + 1]; f.slow = [f.slow[0] * SLOW + value, f.slow[1] * SLOW + 1]; });
        this.pessoas.set(pid, { ...p, nome, eq: side.eq, jogos: p.jogos + 1, minutos: p.minutos * 0.85 + minutos * 0.15, ultimos: [...p.ultimos, { jogo: id, titular: titular === 1 }].slice(-RECENT) });
      }
    }
  }
}
/** A melhor meta de cada faixa para esta média, ou nenhuma. Com `under`, a meta é o máximo que pode haver. */
export function ladder(mean: number, spread: number, metas: readonly number[], under = false): Array<{ meta: number; p: number; band: BandId }> {
  const all = metas.map((k) => { const p = atLeast(mean, k, spread); return under ? { meta: k - 1, p: 1 - p } : { meta: k, p }; });
  return BANDS.flatMap((band) => {
    const best = all.map((x) => ({ ...x, band: band.id })).filter((x) => x.p >= band.low && x.p < band.high).sort((a, b) => Math.abs(a.p - band.ideal) - Math.abs(b.p - band.ideal))[0];
    return best ? [best] : [];
  });
}
/** Aprende jogo a jogo, pela ordem em que se jogaram, e mede cada previsão feita antes de conhecer o jogo. */
export function learnPlayers(fonte: PlayerSource, file: PlayerFile): { model: PlayerModel; prova: Cells } {
  const model = new PlayerModel(fonte), cells: Cells = {};
  for (const [id, game] of Object.entries(file).sort((a, b) => a[1].at - b[1].at || a[0].localeCompare(b[0]))) {
    for (const [i, side] of game.lados.entries()) for (const [pid, , , minutos, v] of side.j) {
      if (!(minutos > 0) || !model.steady(pid)) continue;
      PLAYER_STATS[fonte].forEach(({ estat, metas }, s) => {
        const mean = model.mean(pid, s, game.lados[1 - i].eq);
        if (mean !== null) for (const x of ladder(mean, model.spread(s, mean), metas)) note(cells, proofKey(fonte, estat, "mais", x.band), x.p, (v[s] ?? 0) >= x.meta);
      });
    }
    model.learn(id, game);
  }
  return { model, prova: closed(cells) };
}
const WHAT: Record<Stat, [one: string, many: string]> = { cantos: ["canto", "cantos"], remates: ["remate", "remates"], alvo: ["remate à baliza", "remates à baliza"], pontos: ["ponto", "pontos"], triplos: ["triplo", "triplos"], ressaltos: ["ressalto", "ressaltos"], assistencias: ["assistência", "assistências"], passe: ["jarda de passe", "jardas de passe"], corrida: ["jarda de corrida", "jardas de corrida"], rececao: ["jarda de receção", "jardas de receção"], rececoes: ["receção", "receções"], td: ["touchdown", "touchdowns"], cedo: ["canto", "cantos"], amarelos: ["cartão amarelo", "cartões amarelos"] };
const comma = (v: number) => v.toFixed(1).replace(".", ",");
const orMore = (estat: Stat, meta: number) => (meta === 1 ? `pelo menos 1 ${WHAT[estat][0]}` : `${meta} ou mais ${WHAT[estat][1]}`);
export const playerTitle = (nome: string, estat: Stat, meta: number): string => `${nome} ${estat === "pontos" || estat === "td" ? "marca" : "faz"} ${orMore(estat, meta)}`;

export type NextGame = { id: string; inicio: string; casa: string; fora: string; casaId: string; foraId: string; liga: string; ligaId?: string; logos?: [string | null, string | null]; /** Diferença de golos que as odds preveem. */ dif?: number };
export type Candidate = SpecialPick & { band: BandId; rank: number };
export function playerCandidates(model: PlayerModel, games: readonly NextGame[], prova: Cells): Candidate[] {
  const { fonte } = model;
  return games.flatMap((g) => [...model.pessoas].flatMap(([id, person]): Candidate[] => {
    const home = person.eq === g.casaId;
    if ((!home && person.eq !== g.foraId) || !model.steady(id)) return [];
    return PLAYER_STATS[fonte].flatMap(({ estat, metas }, s) => {
      const mean = model.mean(id, s, home ? g.foraId : g.casaId);
      return mean === null ? [] : ladder(mean, model.spread(s, mean), metas).flatMap(({ meta, p, band }): Candidate[] => {
        const cell = prova[proofKey(fonte, estat, "mais", band)];
        if (!proven(cell)) return [];
        return [{
          day: lisbonDay(g.inicio), tier: tierFor(p), matchId: g.id, match: `${g.casa} – ${g.fora}`, kickoff: g.inicio, market: `${estat} · ${id} · ${meta}`, title: playerTitle(person.nome, estat, meta), probability: Number(p.toFixed(4)), odds: Math.ceil(100 / p - 1e-6) / 100,
          ...(g.logos ? { logos: g.logos } : {}), fonte, estat, meta, lado: "mais", quem: id, liga: g.liga, ...(g.ligaId ? { ligaId: g.ligaId } : {}), porque: `Contamos com ${comma(mean)} ${WHAT[estat][1]}, em ${person.jogos} jogos vistos.`, band, rank: mean / meta + (cell.certo - cell.previsto),
        }];
      });
    });
  }));
}

/* ---------- Equipas de futebol ---------- */
/** Início, casa, fora, golos (2), remates à baliza (2), remates (2) e cantos (2), como no histórico. */
export type TeamRow = readonly [at: string, home: string, away: string, ...numbers: Array<number | null>];
type TeamStat = { estat: Stat; at: number; pull: number; metas: number[]; juntos: number[]; /** Zero para os dois lados é um resultado possível, e não falta de dados. */ zero?: true };
const TEAM_STATS: readonly TeamStat[] = [
  { estat: "alvo", at: 5, pull: 0.17, metas: [2, 3, 4, 5, 6, 7], juntos: [6, 7, 8, 9, 10, 11] },
  { estat: "remates", at: 7, pull: 0.13, metas: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16], juntos: [18, 20, 22, 24, 26, 28] },
  { estat: "cantos", at: 9, pull: 0.11, metas: [2, 3, 4, 5, 6, 7], juntos: [7, 8, 9, 10, 11, 12] },
];
/** Os amarelos vêm de outra recolha (`cartoes/`), com as colunas nos lugares dos golos. A equipa mais forte vê menos. */
export const CARD_STATS: readonly TeamStat[] = [{ estat: "amarelos", at: 3, pull: -0.08, metas: [1, 2, 3, 4, 5], juntos: [3, 4, 5, 6, 7, 8], zero: true }];
const TEAM_GAMES = 8, TEAM_PULL = 10;
type Side = [seen: number, weight: number, games: number];
type Watch = { seen: number; said: number; gap: number };
const watch = (): Watch => ({ seen: 0, said: 0, gap: 0 });
export class TeamModel {
  private readonly attack = new Map<string, Side>();
  private readonly defence = new Map<string, Side>();
  private readonly usual: [home: number, away: number, weight: number][];
  readonly stats: readonly TeamStat[];
  private readonly off: Array<{ equipa: Watch; jogo: Watch }>;
  constructor(off?: Array<{ equipa: Watch; jogo: Watch }>, stats = TEAM_STATS) { this.stats = stats; this.off = off ?? stats.map(() => ({ equipa: watch(), jogo: watch() })); this.usual = stats.map(() => [0, 0, 0]); }
  private rate(map: Map<string, Side>, key: string): number | null { const s = map.get(key); return s && s[2] >= TEAM_GAMES ? (s[0] + TEAM_PULL) / (s[1] + TEAM_PULL) : null; }
  means(stat: number, home: string, away: string, dif = 0.3): [number, number] | null {
    const [h, a, n] = this.usual[stat], ah = this.rate(this.attack, `${stat}|${home}`), dh = this.rate(this.defence, `${stat}|${home}`), aa = this.rate(this.attack, `${stat}|${away}`), da = this.rate(this.defence, `${stat}|${away}`);
    if (n < 40 || ah === null || dh === null || aa === null || da === null) return null;
    const tilt = Math.exp(this.stats[stat].pull * (dif - 0.3)), m = this.off[stat].equipa, fix = m.said > 2000 ? Math.min(1.08, Math.max(0.92, m.seen / m.said)) : 1;
    return [(h / n) * ah * da * tilt * fix, (a / n) * aa * dh / tilt * fix];
  }
  spread(stat: number, scope: "equipa" | "jogo"): number { const m = this.off[stat][scope]; return m.said > 1000 ? Math.max(1, m.gap / m.said) : 1.4; }
  learn(row: TeamRow, dif?: number): void {
    this.stats.forEach(({ at, zero }, s) => {
      const x = row[at], y = row[at + 1], [, home, away] = row;
      if ((!zero && unknown(x, y)) || typeof x !== "number" || typeof y !== "number") return;
      const said = this.means(s, home, away, dif);
      if (said) {
        for (const [m, seen, mean] of [[this.off[s].equipa, x, said[0]], [this.off[s].equipa, y, said[1]], [this.off[s].jogo, x + y, said[0] + said[1]]] as const) { m.seen = m.seen * 0.9998 + seen; m.said = m.said * 0.9998 + mean; m.gap = m.gap * 0.9998 + (seen - mean) ** 2; }
      }
      const u = this.usual[s], [h, a, n] = u, mh = n > 10 ? h / n : x || 1, ma = n > 10 ? a / n : y || 1;
      const put = (map: Map<string, Side>, key: string, value: number) => { const own = map.get(key) ?? [0, 0, 0]; map.set(key, [own[0] * 0.965 + value, own[1] * 0.965 + 1, own[2] + 1]); };
      put(this.attack, `${s}|${home}`, x / mh); put(this.defence, `${s}|${away}`, x / mh); put(this.attack, `${s}|${away}`, y / ma); put(this.defence, `${s}|${home}`, y / ma);
      this.usual[s] = [h * 0.996 + x, a * 0.996 + y, n * 0.996 + 1];
    });
  }
}
type TeamBet = { estat: Stat; quem: "casa" | "fora" | "jogo"; lado: "mais" | "menos"; meta: number; p: number; band: BandId; mean: number };
/** Todas as apostas possíveis num jogo, uma por faixa em cada estatística e lado. `menos` 5 quer dizer "no máximo 5". */
export function teamBets(model: TeamModel, home: string, away: string, dif?: number): TeamBet[] {
  return model.stats.flatMap(({ estat, metas, juntos }, s) => {
    const means = model.means(s, home, away, dif);
    if (!means) return [];
    return ([["casa", means[0], metas, "equipa"], ["fora", means[1], metas, "equipa"], ["jogo", means[0] + means[1], juntos, "jogo"]] as const).flatMap(([quem, mean, lines, scope]) => {
      const spread = model.spread(s, scope), up = ladder(mean, spread, lines).map((x): TeamBet => ({ estat, quem, lado: "mais", mean, ...x }));
      const down = ladder(mean, spread, lines, true).map((x): TeamBet => ({ estat, quem, lado: "menos", mean, ...x }));
      return [...up, ...down];
    });
  });
}
/** Zero para os dois lados não é um jogo sem remates nem cantos: é a fonte que não os publicou. */
const unknown = (x: TeamRow[number] | undefined, y: TeamRow[number] | undefined) => typeof x !== "number" || typeof y !== "number" || x + y === 0;
const scopeOf = (quem: string) => (quem === "jogo" ? "jogo" : "equipa");
const holds = (lado: "mais" | "menos", meta: number, seen: number) => (lado === "mais" ? seen >= meta : seen <= meta);
/** O que cada estatística deu neste jogo; `null` se a fonte não a publicou. */
export function teamSeen(row: TeamRow, estat: Stat, quem: string): number | null {
  const stat = [...TEAM_STATS, ...CARD_STATS].find((t) => t.estat === estat), at = stat?.at, x = at === undefined ? null : row[at], y = at === undefined ? null : row[at + 1];
  return (!stat?.zero && unknown(x, y)) || typeof x !== "number" || typeof y !== "number" ? null : quem === "casa" ? x : quem === "fora" ? y : x + y;
}
/** Um modelo por campeonato, com o acerto medido em conjunto. `difs`: diferença de golos das odds, por jogo. */
export function learnTeams(leagues: ReadonlyMap<string, readonly TeamRow[]>, difs: ReadonlyMap<string, number> = new Map(), before: (liga: string, row: TeamRow, model: TeamModel, dif?: number) => void = () => undefined, stats: readonly TeamStat[] = TEAM_STATS): { models: Map<string, TeamModel>; prova: Cells; jogos: number } {
  const models = new Map<string, TeamModel>(), cells: Cells = {}, shared = stats.map(() => ({ equipa: watch(), jogo: watch() }));
  const all = [...leagues].flatMap(([liga, rows]) => rows.map((row) => ({ liga, row }))).sort((a, b) => a.row[0].localeCompare(b.row[0]));
  let jogos = 0;
  for (const { liga, row } of all) {
    const model = models.get(liga) ?? new TeamModel(shared, stats), dif = difs.get(`${row[0]}|${row[1]}|${row[2]}`), bets = teamBets(model, row[1], row[2], dif);
    models.set(liga, model);
    before(liga, row, model, dif);
    if (bets.length) jogos += 1;
    for (const b of bets) { const seen = teamSeen(row, b.estat, b.quem); if (seen !== null) note(cells, proofKey("equipas", b.estat, b.lado, b.band, scopeOf(b.quem)), b.p, holds(b.lado, b.meta, seen)); }
    model.learn(row, dif);
  }
  return { models, prova: closed(cells), jogos };
}
export const teamTitle = (g: Pick<NextGame, "casa" | "fora">, bet: Pick<TeamBet, "estat" | "quem" | "lado" | "meta">): string => paceTitle(g.casa, g.fora, bet);
/** Uma aposta de equipas pronta a publicar. */
export const candidateOf = (g: NextGame, b: TeamBet, cell: Cell, porque = `Contamos com ${comma(b.mean)} ${WHAT[b.estat][1]}${b.quem === "jogo" ? " no jogo" : ""}.`): Candidate => ({
  day: lisbonDay(g.inicio), tier: tierFor(b.p), matchId: g.id, match: `${g.casa} – ${g.fora}`, kickoff: g.inicio, market: `${b.estat} · ${b.quem} · ${b.lado} · ${b.meta}`, title: teamTitle(g, b), probability: Number(b.p.toFixed(4)), odds: Math.ceil(100 / b.p - 1e-6) / 100,
  ...(g.logos ? { logos: g.logos } : {}), fonte: "equipas", estat: b.estat, meta: b.meta, lado: b.lado, quem: b.quem, liga: g.liga, ...(g.ligaId ? { ligaId: g.ligaId } : {}), porque, band: b.band, rank: cell.certo - cell.previsto,
});
export function teamCandidates(models: ReadonlyMap<string, TeamModel>, games: readonly NextGame[], prova: Cells, ligaDe: (g: NextGame) => string): Candidate[] {
  return games.flatMap((g) => {
    const model = models.get(ligaDe(g));
    return model ? teamBets(model, g.casa, g.fora, g.dif).flatMap((b): Candidate[] => { const cell = prova[proofKey("equipas", b.estat, b.lado, b.band, scopeOf(b.quem))]; return proven(cell) ? [candidateOf(g, b, cell)] : []; }) : [];
  });
}

/* ---------- Escolha e fecho ---------- */
export const PER_SOURCE: Record<SpecialSource, number> = { equipas: 14, futebol: 14, nba: 12, nhl: 8, nfl: 12 };
const ORDER: readonly BandId[] = ["s", "n", "s", "a", "s", "n", "a", "s"];
/** Depois das primeiras, só de odd 1,50 para cima. */
const EXTRA: readonly BandId[] = ["n", "a", "n"], FIRST: Record<SpecialSource, number> = { equipas: 8, futebol: 8, nba: 8, nhl: 4, nfl: 8 }, EXTRA_MAX = 1 / 1.5;
/** Uma por jogador, duas por jogo, e as três faixas de odd à vez. O que já foi publicado não muda nem sai. */
export function chooseSpecials(saved: readonly SpecialPick[], pool: readonly Candidate[], now: number, big: (liga: string) => boolean = () => false): SpecialPick[] {
  const out: SpecialPick[] = [];
  for (const fonte of Object.keys(PER_SOURCE) as SpecialSource[]) for (const day of [...new Set(pool.filter((p) => p.fonte === fonte).map((p) => p.day))].sort()) {
    const own = saved.filter((p) => p.fonte === fonte && p.day === day), mine: SpecialPick[] = [...own], kinds = new Map<string, number>();
    for (const p of own) kinds.set(`${p.estat}|${p.lado}`, (kinds.get(`${p.estat}|${p.lado}`) ?? 0) + 1);
    const others = saved.filter((p) => p.fonte === fonte && p.day !== day && isOpenSpecial(p)), taken = (id: string) => [...mine, ...others].filter((m) => m.matchId === id);
    const options = pool.filter((p) => p.fonte === fonte && p.day === day && Date.parse(p.kickoff) - now > 30 * 60_000), ideal = new Map(BANDS.map((b) => [b.id, b.ideal]));
    for (let at = mine.length; at < PER_SOURCE[fonte]; at++) {
      const extra = at >= FIRST[fonte], free = options.filter((p) => { if (extra && p.probability > EXTRA_MAX) return false; const same = taken(p.matchId); return same.length < (fonte === "nfl" ? 4 : 2) && !same.some((m) => m.quem === p.quem || fonte === "equipas"); });
      const value = (p: Candidate) => (big(p.liga) ? 0.1 : 0) - Math.abs(p.probability - ideal.get(p.band)!) - 0.06 * (kinds.get(`${p.estat}|${p.lado}`) ?? 0) + Math.min(0.02, p.rank > 0.02 ? 0.02 : 0);
      const band = extra ? EXTRA[(at - FIRST[fonte]) % EXTRA.length] : ORDER[at % ORDER.length], best = [...(free.some((p) => p.band === band) ? free.filter((p) => p.band === band) : free)].sort((a, b) => value(b) - value(a) || a.matchId.localeCompare(b.matchId) || a.market.localeCompare(b.market))[0];
      if (!best) break;
      const { band: _band, rank: _rank, ...pick } = best;
      kinds.set(`${pick.estat}|${pick.lado}`, (kinds.get(`${pick.estat}|${pick.lado}`) ?? 0) + 1);
      mine.push(pick); out.push(pick);
    }
  }
  return out;
}
/** `seen`: quanto fez; "fora" se não jogou; `null` se ainda não se sabe. */
export function settleSpecial(p: SpecialPick, seen: number | "fora" | null, now: number): SpecialPick {
  if (p.won !== undefined || p.nula) return p;
  if (seen === "fora") return { ...p, nula: true };
  if (seen === null) return now - Date.parse(p.kickoff) > 3 * 86_400_000 ? { ...p, nula: true } : p;
  return { ...p, fez: seen, won: holds(p.lado, p.meta, seen), score: String(seen) };
}
export const isOpenSpecial = (p: SpecialPick): boolean => p.won === undefined && !p.nula;
/** O que o jogador fez neste jogo. */
export function playerSeen(file: PlayerFile, p: Pick<SpecialPick, "matchId" | "quem" | "estat" | "fonte">): number | "fora" | null {
  const game = Object.prototype.hasOwnProperty.call(file, p.matchId) ? file[p.matchId] : null;
  if (!game || p.fonte === "equipas") return null;
  const line = game.lados.flatMap((s) => s.j).find((j) => j[0] === p.quem), at = PLAYER_STATS[p.fonte].findIndex((s) => s.estat === p.estat);
  return !line || !(line[3] > 0) ? "fora" : line[4][at] ?? 0;
}
export const SOURCE_NAME: Record<SpecialSource, string> = { equipas: "Cantos, remates e cartões das equipas", futebol: "Remates dos jogadores", nba: "Jogadores da NBA", nhl: "Jogadores da NHL", nfl: "Jogadores da NFL" };
/** O que quer dizer "ficou de fora" em cada desporto. */
export const outText = (p: { fonte?: string }): string => (p.fonte === "futebol" ? "Não está no onze inicial." : "Está dado como ausente.");
export const SPECIAL_SPORT: Record<SpecialSource, "football" | OtherSport> = { equipas: "football", futebol: "football", nba: "basketball", nhl: "hockey", nfl: "american-football" };
const KIND: Record<Stat, string> = { cantos: "Cantos", remates: "Remates", alvo: "Remates à baliza", cedo: "Cantos antes do minuto 10", amarelos: "Cartões amarelos", pontos: "Pontos", triplos: "Triplos", ressaltos: "Ressaltos", assistencias: "Assistências", passe: "Jardas de passe", corrida: "Jardas de corrida", rececao: "Jardas de receção", rececoes: "Receções", td: "Touchdowns" };
export const specialName = (p: Pick<SpecialPick, "fonte" | "estat">): string => `${KIND[p.estat]}, ${{ equipas: "equipas", futebol: "jogadores", nba: "NBA", nhl: "NHL", nfl: "NFL" }[p.fonte]}`;
/** Como correu cada tipo de aposta, dos mais jogados para os menos. O que não contou não entra. */
export function specialRecord(list: readonly SpecialPick[]): Array<{ id: string; nome: string; n: number; certas: number; previstas: number }> {
  const rows = new Map<string, { id: string; nome: string; n: number; certas: number; previstas: number }>();
  for (const p of list) if (p.won !== undefined && !p.nula) {
    const id = `${p.fonte}|${p.estat}`, row = rows.get(id) ?? { id, nome: specialName(p), n: 0, certas: 0, previstas: 0 };
    rows.set(id, { ...row, n: row.n + 1, certas: row.certas + (p.won ? 1 : 0), previstas: row.previstas + p.probability });
  }
  return [...rows.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "pt-PT"));
}
/**
 * Os tipos (cantos das equipas, pontos na NBA…) que já provaram em apostas a sério que acertam pelo menos o prometido.
 * Só esses entram nas múltiplas; um tipo bom não abre a porta a outro.
 */
export const TRUSTED_MIN = 60;
export const kindOf = (p: Pick<SpecialPick, "fonte" | "estat">): string => `${p.fonte}|${p.estat}`;
export function trustedKinds(list: readonly SpecialPick[]): Set<string> {
  const rows = new Map<string, SpecialPick[]>();
  for (const p of list) if (p.won !== undefined && !p.nula && p.probability >= BANDS[0].low) rows.set(kindOf(p), [...(rows.get(kindOf(p)) ?? []), p]);
  return new Set([...rows].filter(([, own]) => { const last = own.sort((a, b) => a.kickoff.localeCompare(b.kickoff)).slice(-120); return last.length >= TRUSTED_MIN && last.filter((p) => p.won).length >= last.reduce((s, p) => s + p.probability, 0); }).map(([kind]) => kind));
}
export const specialKey = (p: Pick<SpecialPick, "matchId" | "market">): string => `${p.matchId}|${p.market}`;
const RESERVES = 6;
/** Para cada jogo com jogadores escolhidos, mais alguns do mesmo jogo, um por jogador, dos que ficam mais perto das faixas ideais. */
export function reserveSpecials(chosen: readonly SpecialPick[], pool: readonly Candidate[], now: number): SpecialPick[] {
  const games = new Map<string, Set<string>>();
  for (const p of chosen) if (p.fonte !== "equipas" && isOpenSpecial(p) && Date.parse(p.kickoff) > now) games.set(p.matchId, (games.get(p.matchId) ?? new Set()).add(p.quem));
  const far = (c: Candidate) => Math.abs(c.probability - BANDS.find((b) => b.id === c.band)!.ideal);
  return [...games].flatMap(([id, used]) => {
    const taken = new Set(used), out: SpecialPick[] = [];
    for (const c of pool.filter((p) => p.matchId === id && p.fonte !== "equipas" && !used.has(p.quem)).sort((a, b) => far(a) - far(b) || b.rank - a.rank)) {
      if (out.length >= RESERVES) break;
      if (taken.has(c.quem)) continue;
      taken.add(c.quem);
      const { band: _band, rank: _rank, ...pick } = c;
      out.push(pick);
    }
    return out;
  });
}
