import { lisbonDay } from "./hora.ts";
/** As melhores apostas do dia, por nível de risco, e o registo de como correram. */
import { absenceLine } from "./baixas.ts";
import { buildBetTiers, finalScoreMatrix, MARKET_TITLES, tierOf, TIERS, type BetTiers, type TierBet, type TierId } from "./bet-tiers.ts";
import { canBoth } from "./coerencia.ts";
import { isClubCup } from "./club-elo.ts";
import type { MatchAgentReport } from "./agent-types.ts";
import { opinionsOf } from "./conselho.ts";
import type { DayBet } from "./aposta-dia.ts";
import type { BetclicOdds } from "./betclic-odds.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { marketCuts, suspended } from "./experiencia.ts";
import type { TypeState } from "./tipos.ts";
import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";
import { calibrateMarketProbability } from "./market-calibration.ts";
import { forecastProbabilities, impliedTotalGoals, type MatchView } from "./football.ts";

export type DayPick = { match: MatchView; bet: TierBet; tier: TierId; /** Odd de 2 a 4, à parte das três categorias. */ grande?: true };
export type DayPicks = Record<TierId, DayPick[]>;

export const PICKS_SHOWN = 5;
const MAX_CHANCE = 0.95;
/** Sem isto a coluna enchia-se com a mesma aposta em jogos diferentes. */
const SAME_MARKET = 2;

/** Jogos sem odds nem histórico ficam de fora: as percentagens deles valem pouco. */
export const hasSolidData = (match: MatchView) => Boolean(match.odds) || match.modelSource === "historical-strength";

type Input = { matches: MatchView[]; reports?: Map<string, MatchAgentReport>; betclic?: (matchId: string) => BetclicOdds | null; now?: number; /** Escolhas já fechadas: o que falhou a mais perde confiança ou fica de fora. */ past?: readonly SavedPick[]; /** Tipos em pausa, quando já se sabe quais são. */ pausados?: ReadonlySet<string> };
/** As apostas de resultado têm de bater certo com as percentagens do cartão: essas não se descontam. */
const RESULT = new Set(["1", "X", "2", "1X", "12", "X2"]);

/** As de odd de 2 a 4 aprendem, param e voltam sozinhas: não misturam os resultados com os das outras. */
export const marketKey = (p: Pick<SavedPick, "market" | "grande">): string => (p.grande ? `${p.market}++` : p.market);
const keyed = (p: SavedPick): SavedPick => (p.grande ? { ...p, market: marketKey(p) } : p);
/** Uma aposta por jogo em cada nível, da que assenta em melhores dados para a pior. */
export function buildDayPicks({ matches, reports, betclic, now = Date.now(), past = [], pausados }: Input): DayPicks {
  const own = past.map(keyed), out = pausados ?? suspended(own), cuts = marketCuts(own);
  const after = (bet: TierBet, tier: TierId): TierBet | null => {
    const cut = RESULT.has(bet.market) ? 0 : cuts.get(bet.market) ?? 0;
    if (out.has(bet.market)) return null;
    if (!cut) return bet;
    const probability = bet.probability - cut, fairOdds = 1 / probability;
    return probability > 0.05 && tierOf(bet.bookOdds ?? fairOdds) === tier ? { ...bet, probability, fairOdds, base: bet.base ?? bet.probability } : null;
  };
  const tiers = matches.flatMap((match) => {
    if (match.phase !== "pre" || !hasSolidData(match) || !(Date.parse(match.kickoff) > now)) return [];
    const built = buildBetTiers({ match, report: reports?.get(match.id) ?? null, betclic: betclic?.(match.id) ?? null });
    return built ? [{ match, built }] : [];
  });
  const pick = (id: TierId) => {
    const ranked = tiers.flatMap(({ match, built }: { match: MatchView; built: BetTiers }) =>
      built[id].flatMap((raw) => {
        const bet = after(raw, id);
        if (!bet) return [];
        // Quase certezas são quase sempre excesso de confiança, e a casa não as paga.
        if (bet.probability > MAX_CHANCE) return [];
        // Só apostas que o resultado final decide, para se poder dizer depois se acertaram.
        if (resolveBinaryMarketOutcome(bet.market, 0, 0) === null) return [];
        // O modelo foi medido nas grandes ligas: com dados iguais, são elas que aparecem primeiro.
        const data = (PRIORITY_LEAGUE_IDS.includes(match.leagueId) ? 0.5 : match.leagueId.startsWith("por.") ? 0.4 : 0) + (match.odds ? 0.4 : 0) + (match.modelSource === "historical-strength" ? 0.2 : 0);
        return [{ match, bet, tier: id, rank: bet.score + data }];
      })).sort((a, b) => b.rank - a.rank || b.bet.probability - a.bet.probability);
    const first: DayPick[] = [], later: DayPick[] = [];
    const used = new Set<string>(), markets = new Map<string, number>();
    for (const strict of [true, false]) {
      for (const { rank: _rank, ...item } of ranked) {
        const same = markets.get(item.bet.market) ?? 0;
        if (used.has(item.match.id) || (strict && (first.length >= PICKS_SHOWN || same >= SAME_MARKET))) continue;
        used.add(item.match.id);
        markets.set(item.bet.market, same + 1);
        (strict || first.length < PICKS_SHOWN ? first : later).push(item);
      }
    }
    return [...first, ...later];
  };
  return { cautelosas: pick("cautelosas"), normais: pick("normais"), arriscadas: pick("arriscadas") };
}

export const LONG_SHOWN = 8;
/** A hipótese que cada uma procura, da odd de 2,2 à de 3,6. */
const LONG_IDEALS = [0.46, 0.4, 0.33, 0.28, 0.44, 0.36, 0.3, 0.42];
/** Apostas do mesmo género no mesmo dia. */
const LONG_SAME = 2;
const LONG_PROOF = 100;
/** Quantas de odd alta cabem num dia. */
const longRoom = (past: readonly SavedPick[]) => (longBraked(past) ? LONG_SHOWN / 2 : LONG_SHOWN);
/** Ao fim de 100 apostas de odd alta, se acertarem claramente menos do que o prometido, saem metade até voltarem ao normal. */
export function longBraked(past: readonly SavedPick[]): boolean {
  const last = past.filter((p) => p.grande && p.won !== undefined).slice(-200);
  if (last.length < LONG_PROOF) return false;
  const miss = last.reduce((s, p) => s + p.probability - (p.won ? 1 : 0), 0), spread = Math.sqrt(last.reduce((s, p) => s + p.probability * (1 - p.probability), 0));
  return miss > 2 * spread;
}
/**
 * Mercados que, com odds de 2 a 4, cumpriram o prometido em 14 337 jogos já acabados. Ficam de fora o empate, "ambas não
 * marcam", "não sofre golos" fora de casa e mais de 4,5 golos.
 */
const LONG_MARKETS: ReadonlyArray<[market: string, group: string, side?: "home" | "away"]> = [
  ["Over 2,5", "golos"], ["Over 3,5", "golos"], ["BTTS — Sim", "ambas"], ["BTTS & Over 2,5", "ambas"], ["1X & BTTS", "combinada", "home"], ["X2 & BTTS", "combinada", "away"], ["Casa over 1,5", "equipa"], ["Fora over 1,5", "equipa"],
  ["Casa & Over 1,5", "combinada", "home"], ["Fora & Over 1,5", "combinada", "away"], ["Casa & Over 2,5", "combinada", "home"], ["Fora & Over 2,5", "combinada", "away"], ["Casa vence sem sofrer", "zero", "home"], ["AH Casa -1,5", "margem", "home"],
];
/** As de odd mais alta do dia, de jogos e tipos diferentes. Só jogos com odds publicadas: foi com esses que se mediu. */
export function buildLongPicks({ matches, reports, now = Date.now(), past = [], pausados }: Input): DayPick[] {
  const own = past.map(keyed), out = pausados ?? suspended(own), cuts = marketCuts(own);
  const pool = matches.flatMap((match) => {
    if (match.phase !== "pre" || !match.odds || !(Date.parse(match.kickoff) > now)) return [];
    const matrix = finalScoreMatrix(match, null), f = forecastProbabilities(match), side = f.home >= f.away ? "home" : "away", agents = new Set((reports?.get(match.id)?.preMatchStudy?.topOpportunities ?? []).map((o) => o.market)), total = match.marketTotal;
    const data = PRIORITY_LEAGUE_IDS.includes(match.leagueId) ? 0.12 : match.leagueId.startsWith("por.") ? 0.1 : 0;
    return LONG_MARKETS.flatMap(([market, group, only]) => {
      if ((only && only !== side) || out.has(`${market}++`)) return [];
      let raw = 0;
      matrix.forEach((row, h) => row.forEach((p, a) => { if (resolveBinaryMarketOutcome(market, h, a)) raw += p; }));
      const probability = (calibrateMarketProbability("core", market, raw, impliedTotalGoals(total) !== null) ?? raw) - (cuts.get(`${market}++`) ?? 0), fairOdds = 1 / probability;
      const book = total && market === `Over ${total.line.toFixed(1).replace(".", ",")}` ? total.over : null;
      // Com o preço à vista, só entra se ele chegar ao mínimo; muito acima, é a casa que sabe mais do que nós.
      if (!(probability >= 0.25 && probability <= 0.5) || (book !== null && (book < fairOdds - 1e-9 || book > fairOdds * 1.08))) return [];
      const title = MARKET_TITLES[market](match.home, match.away), fromAgents = agents.has(market);
      const bet: TierBet = { id: market, market, title, selection: title, probability, fairOdds, bookOdds: book, fromAgents, score: 0 };
      return [{ match, bet, group, value: data + (fromAgents ? 0.06 : 0) }];
    });
  });
  const picks: DayPick[] = [], groups = new Map<string, number>();
  for (const ideal of LONG_IDEALS.slice(0, longRoom(past))) {
    const best = pool.filter((x) => (groups.get(x.group) ?? 0) < LONG_SAME && !picks.some((p) => p.match.id === x.match.id)).sort((a, b) => b.value - Math.abs(b.bet.probability - ideal) - (a.value - Math.abs(a.bet.probability - ideal)) || a.match.id.localeCompare(b.match.id) || a.bet.market.localeCompare(b.bet.market))[0];
    if (!best) break;
    groups.set(best.group, (groups.get(best.group) ?? 0) + 1);
    picks.push({ match: best.match, bet: best.bet, tier: "arriscadas", grande: true });
  }
  return picks;
}

const form = (letters: string) => {
  const count = (letter: string) => [...letters.toUpperCase()].filter((l) => l === letter).length;
  const wins = count("W"), draws = count("D"), losses = count("L"), total = wins + draws + losses;
  const part = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  if (total < 3) return null;
  return `${[...part(wins, "vitória", "vitórias"), ...part(draws, "empate", "empates"), ...part(losses, "derrota", "derrotas")].join(", ")} nos últimos ${total} jogos`;
};
const comma = (value: number, digits = 2) => value.toFixed(digits).replace(".", ",");

/** Porque é que esta aposta aparece, só com factos do jogo. */
export function pickReasons({ match, bet }: Pick<DayPick, "match" | "bet">): string[] {
  const p = forecastProbabilities(match);
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const reasons = [
    `${match.home} vence em ${percent(p.home)}, empate ${percent(p.draw)}, ${match.away} vence em ${percent(p.away)}.`,
    `Esperamos ${comma(match.homeXg, 1)} golos de ${match.home} e ${comma(match.awayXg, 1)} de ${match.away}.`,
  ];
  const home = form(match.formHome), away = form(match.formAway);
  if (home) reasons.push(`${match.home}: ${home}.`);
  if (away) reasons.push(`${match.away}: ${away}.`);
  for (const [name, side] of [[match.home, match.baixas?.casa], [match.away, match.baixas?.fora]] as const) { const line = absenceLine(side); if (line) reasons.push(`${name}: ${line[0].toLowerCase()}${line.slice(1)}. A previsão já conta com isso.`); }
  if (match.baixas?.onze) reasons.push("Contas feitas já com os onzes oficiais.");
  if (match.clubElo && isClubCup(match.leagueId)) {
    const { gap } = match.clubElo;
    reasons.push(Math.abs(gap) < 0.35 ? "Contando todas as provas, as duas equipas estão ao mesmo nível." : `Contando todas as provas, ${gap > 0 ? match.home : match.away} é a equipa mais forte, já com o fator casa.`);
  }
  if (match.mercado && !match.odds && Math.abs(match.mercado.gap) >= 0.15) {
    reasons.push(`Nos jogos anteriores, as casas deram mais valor a ${match.mercado.gap > 0 ? match.home : match.away} do que o nosso modelo, e a previsão já conta com isso.`);
  }
  if (match.council) {
    const force = opinionsOf(match.council).filter((x) => x.tipo === "forca"), home = force.filter((x) => x.golos > 0.15).length, away = force.filter((x) => x.golos < -0.15).length;
    if (force.length && home !== away) reasons.push(`${Math.max(home, away)} dos ${force.length} especialistas veem vantagem de ${home > away ? match.home : match.away}.`);
  }
  if (bet.fromAgents) reasons.push("Os agentes também escolheram esta aposta.");
  if (bet.bookOdds !== null) {
    reasons.push(bet.bookOdds > bet.fairOdds
      ? `A casa paga ${comma(bet.bookOdds)}, acima da odd justa (${comma(bet.fairOdds)}).`
      : `A casa paga ${comma(bet.bookOdds)}, menos do que a odd justa (${comma(bet.fairOdds)}): a este preço não compensa.`);
  }
  if (!match.odds) reasons.push("Ainda não há odds publicadas para este jogo: a percentagem é do nosso modelo.");
  return reasons;
}

export const DAY_PICKS_KEY = "marb0ro-bets:day-picks:v1";
const KEEP_DAYS = 30;
export type SavedPick = {
  day: string; tier: TierId; matchId: string; match: string; kickoff: string; market: string; title: string;
  probability: number; odds: number; score?: string; won?: boolean;
  /** Emblemas das duas equipas, nas outras modalidades. */
  logos?: [string | null, string | null];
  /** A odd é de uma casa; sem isto é a odd justa. */
  casa?: true;
  /** Melhor odd da primeira vez que se compararam as casas, quando a escolha não nasceu já com uma. */
  melhor?: { casa: string; odd: number };
  /** Versão do modelo que fez a escolha. */
  v?: string;
  /** Hipótese antes da revisão da categoria, quando houve uma. */
  base?: number;
  /** Hipótese que as odds de fecho davam a esta aposta. */
  fechoP?: number;
  /** Odd de 2 a 4: conta nos resultados, mas não na categoria das arriscadas. */
  grande?: true;
};
/** Todas as apostas de futebol lançadas antes dos jogos: as três categorias e a aposta do dia, sem contar duas vezes a mesma. */
export function allFootball({ futebol, destaques = [] }: { futebol: readonly SavedPick[]; destaques?: readonly SavedPick[] }): SavedPick[] {
  const known = new Set(futebol.map((p) => `${p.matchId}|${p.market}`));
  return [...futebol, ...destaques.filter((p) => !known.has(`${p.matchId}|${p.market}`))];
}
type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export function loadSavedPicks(storage: Store): SavedPick[] {
  try {
    const list = JSON.parse(storage.getItem(DAY_PICKS_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((p) => p && typeof p.matchId === "string" && typeof p.market === "string" && TIERS.some((t) => t.id === p.tier)) : [];
  } catch {
    return [];
  }
}

/** Dia em Portugal, em AAAA-MM-DD. */
export const dayOf = (iso: string) => lisbonDay(iso);

export const toSavedPick = (match: MatchView, bet: TierBet, tier: TierId): SavedPick => ({
  day: dayOf(match.kickoff), tier, matchId: match.id, match: `${match.home} – ${match.away}`, kickoff: match.kickoff, market: bet.market, title: bet.title,
  probability: Number(bet.probability.toFixed(4)), odds: Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), ...(bet.bookOdds !== null ? { casa: true as const } : {}), ...(bet.base ? { base: Number(bet.base.toFixed(4)) } : {}),
});

/** Fecha uma escolha com o resultado do jogo, se já houver um que conte. */
export function settlePick<T extends SavedPick>(p: T, match: MatchView | undefined): T {
  if (p.won !== undefined || match?.phase !== "post" || match.homeScore === null || match.awayScore === null) return p;
  // As apostas valem para os 90 minutos e a ESPN só dá o resultado depois do prolongamento.
  if (/aet|pen|prolong|postp|canc|aband|adiad/i.test(match.detail)) return p;
  const won = resolveBinaryMarketOutcome(p.market, match.homeScore, match.awayScore);
  return won === null ? p : { ...p, won, score: `${match.homeScore}–${match.awayScore}` };
}

/**
 * Guarda o que a página mostrou e fecha os jogos que acabaram. No próprio dia uma escolha gravada já não muda nem sai:
 * só se completam os lugares vazios. As de amanhã ainda se podem trocar, porque falta saber quem joga.
 */
export function updateSavedPicks(saved: SavedPick[], shown: DayPick[], matches: MatchView[], now = Date.now(), keepDays = KEEP_DAYS): SavedPick[] {
  const byId = new Map(matches.map((m) => [m.id, m])), today = dayOf(new Date(now).toISOString());
  const open = new Set(matches.filter((m) => m.phase === "pre" && Date.parse(m.kickoff) > now).map((m) => m.id));
  // Um jogo adiado sai do registo em vez de ficar por fechar para sempre.
  const off = (p: SavedPick) => { const m = byId.get(p.matchId); return p.won === undefined && m?.phase === "post" && /postp|canc|adiad/i.test(m.detail); };
  const kept = saved.filter((p) => Date.parse(p.kickoff) > now - keepDays * 86_400_000 && !off(p) && (p.day <= today || !open.has(p.matchId))).map((p) => settlePick(p, byId.get(p.matchId)));
  const out = [...kept], room = longRoom(kept);
  for (const { match, bet, tier, grande } of shown) {
    if (!open.has(match.id)) continue;
    const pick: SavedPick = { ...toSavedPick(match, bet, tier), ...(grande ? { grande: true as const } : {}) }, own = out.filter((p) => p.day === pick.day && p.tier === tier && Boolean(p.grande) === Boolean(grande));
    if (own.length < (grande ? room : PICKS_SHOWN) && !own.some((p) => p.matchId === match.id) && !out.some((p) => p.matchId === match.id && (p.market === pick.market || (Boolean(p.grande) !== Boolean(grande) && !canBoth(p.market, pick.market))))) out.push(pick);
  }
  return out;
}

/** Nome do tipo de aposta sem o nome das equipas, para juntar jogos diferentes. */
export function betKind(market: string): string {
  if (market.endsWith("++")) return `${betKind(market.slice(0, -2))}, odd de 2 a 4`;
  const fixed: Record<string, string> = {
    "1": "Vitória da equipa da casa", "2": "Vitória da equipa de fora", "X": "Empate", "1X": "Casa ou empate", "X2": "Fora ou empate", "12": "Não há empate",
    "BTTS — Sim": "Ambas marcam", "BTTS — Não": "Pelo menos uma não marca", "Casa sem sofrer": "Casa sem sofrer golos", "Fora sem sofrer": "Fora sem sofrer golos",
  };
  if (fixed[market]) return fixed[market];
  const own = market.replace(/^Parciais · /, "");
  if (/^Vencedor · /.test(own)) return "Vencedor";
  if (/^Handicap /.test(own)) return "Handicap";
  if (/^Vence e total · /.test(own)) return "Combinadas";
  if (/^Pontos /.test(own)) return "Pontos ou golos de uma equipa";
  if (/^Sets? |sets$/.test(own)) return "Sets";
  if (/^(Mais|Menos) de /.test(own)) return `${own.startsWith("Mais") ? "Mais" : "Menos"} pontos ou golos no jogo`;
  const goals = /^(Casa |Fora )?(over|under) ([\d,]+)$/i.exec(market);
  if (goals) return `${goals[1] ? `${goals[1].trim()}: m` : "M"}${/over/i.test(goals[2]) ? "ais" : "enos"} de ${goals[3]} golos`;
  return /&/.test(market) ? "Combinadas" : /^AH/.test(market) ? "Handicap" : /golos$/.test(market) ? "Intervalo de golos" : market;
}

/** Escolhas fechadas, por dia (o mais recente primeiro) e por tipo de aposta. */
export function groupResults(picks: SavedPick[]) {
  const done = picks.filter((p) => p.won !== undefined), days = new Map<string, SavedPick[]>(), bets = new Map<string, SavedPick[]>();
  const push = (map: Map<string, SavedPick[]>, key: string, pick: SavedPick) => map.set(key, [...(map.get(key) ?? []), pick]);
  for (const pick of done) { push(days, pick.day, pick); push(bets, betKind(marketKey(pick)), pick); }
  return {
    byDay: [...days].sort((a, b) => b[0].localeCompare(a[0])).map(([day, list]) => ({ day, picks: list.sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)) })),
    byBet: [...bets].map(([name, list]) => ({ name, ...tally(list) })).sort((a, b) => b.done - a.done || a.name.localeCompare(b.name, "pt-PT")),
  };
}

/** Entre que valores anda a taxa de acerto real, com 95% de confiança (Wilson). */
export function hitRange(won: number, done: number): [number, number] {
  if (done <= 0) return [0, 1];
  const z = 1.96, p = won / done, base = 1 + z ** 2 / done, middle = p + z ** 2 / (2 * done), margin = z * Math.sqrt((p * (1 - p) + z ** 2 / (4 * done)) / done);
  return [Math.max(0, (middle - margin) / base), Math.min(1, (middle + margin) / base)];
}

/** Registo público, igual para todos: a recolha grava antes dos jogos o que a página mostra. */
export const PUBLIC_DAYS = 60;
/** `destaques`: a aposta de cada dia. `candidatas`: as que se comparam entre casas antes de a escolher. `pausa`: o administrador desligou as recomendações. */
export type PublicPicks = { em: string; desde: string; escolhas: SavedPick[]; destaques?: DayBet[]; candidatas?: DayBet[]; pausa?: true; /** Acerto por tipo de aposta e o que está em pausa. */ tipos?: TypeState[] };

/**
 * Os números a mostrar de uma escolha que ainda não começou, iguais em todas as páginas: nas apostas de resultado vale a
 * percentagem do cartão neste momento; nas outras, a que ficou gravada.
 */
export function currentNumbers(p: SavedPick, match: MatchView | undefined): { probability: number; odds: number } {
  // Sem odds nem histórico neste momento, a percentagem do cartão é fraca: fica a gravada.
  if (!match || match.phase !== "pre" || !RESULT.has(p.market) || !hasSolidData(match) || (p.casa && !match.odds)) return { probability: p.probability, odds: p.odds };
  const f = forecastProbabilities(match), probability = ({ "1": f.home, X: f.draw, "2": f.away, "1X": f.home + f.draw, X2: f.draw + f.away, "12": f.home + f.away } as Record<string, number>)[p.market];
  if (!(probability > 0 && probability < 1)) return { probability: p.probability, odds: p.odds };
  const book = match.odds ? ({ "1": match.odds.home, X: match.odds.draw, "2": match.odds.away } as Record<string, number | undefined>)[p.market] : undefined;
  return { probability, odds: p.casa ? book ?? p.odds : 1 / probability };
}

/** Põe à frente as escolhas já gravadas no registo público: a página, o bot e a prova mostram as mesmas. */
export function pinPublicPicks(live: DayPicks, saved: SavedPick[], matches: MatchView[], betsOf: (match: MatchView) => BetTiers | null, now = Date.now()): DayPicks {
  const byId = new Map(matches.map((m) => [m.id, m])), days = new Set(matches.map((m) => dayOf(m.kickoff)));
  const pin = (id: TierId): DayPick[] => {
    const fixed = saved.flatMap((p): DayPick[] => {
      const match = byId.get(p.matchId);
      if (p.tier !== id || p.grande || !match || match.phase !== "pre" || !(Date.parse(match.kickoff) > now)) return [];
      const same = live[id].find((x) => x.match.id === match.id && x.bet.market === p.market)?.bet ?? Object.values(betsOf(match) ?? {}).flat().find((b) => b.market === p.market);
      // Se entretanto mudou de categoria, mostram-se os números com que foi gravada.
      const found = same && tierOf(same.bookOdds ?? same.fairOdds) === id ? same : undefined;
      const { probability } = currentNumbers(p, match), fairOdds = 1 / probability;
      // As contas deste momento podem já preferir outra aposta no mesmo jogo: vale a que ficou gravada.
      const bet: TierBet = { ...(found ?? { id: p.market, market: p.market, title: p.title, selection: p.title, bookOdds: null, fromAgents: false, score: 0 }), probability, fairOdds };
      return [{ match, bet, tier: id }];
    });
    // Só se mostra o que conta nos resultados: havendo registo deste dia, vale ele e mais nada.
    return saved.some((p) => days.has(p.day)) ? fixed : live[id].slice(0, PICKS_SHOWN);
  };
  return { cautelosas: pin("cautelosas"), normais: pin("normais"), arriscadas: pin("arriscadas") };
}

/** As de odd de 2 a 4 deste dia, tal como ficaram gravadas. */
export function longPicks(saved: readonly SavedPick[], matches: readonly MatchView[], now = Date.now()): DayPick[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  return saved.flatMap((p): DayPick[] => {
    const match = byId.get(p.matchId);
    if (!p.grande || !match || match.phase !== "pre" || !(Date.parse(match.kickoff) > now)) return [];
    return [{ match, tier: p.tier, grande: true, bet: { id: p.market, market: p.market, title: p.title, selection: p.title, probability: p.probability, fairOdds: 1 / p.probability, bookOdds: p.casa ? p.odds : null, fromAgents: false, score: 0 } }];
  });
}
/** O registo público manda; o deste aparelho só completa o que lá não está. */
export function mergePicks(shared: SavedPick[], own: SavedPick[]): SavedPick[] {
  const key = (p: SavedPick) => `${p.tier}:${p.matchId}${p.grande ? ":g" : ""}`;
  const known = new Set(shared.map(key));
  return [...shared, ...own.filter((p) => !known.has(key(p)))];
}

/**
 * Acertos por cada 100 nas cinco escolhas do dia, em jogos que o modelo ainda não tinha visto (511 dias, 2555 apostas por
 * categoria, julho de 2024 a setembro de 2026).
 * Ver "Elo de clubes" em docs/AGENT_ARCHITECTURE.md.
 */
export const MEASURED_HITS: Record<TierId, number> = { cautelosas: 87, normais: 74, arriscadas: 57 };

/** Abaixo disto uma percentagem de acerto diz pouco. */
export const FEW = 30;
/** Desde quando há registo, para não dizer "60 dias" quando só há três. */
export function sinceText(picks: readonly { day: string }[], today: string): string {
  const first = picks.reduce((a, p) => (p.day < a ? p.day : a), today), days = (Date.parse(today) - Date.parse(first)) / 86_400_000;
  return days >= PUBLIC_DAYS - 2 ? `Últimos ${PUBLIC_DAYS} dias` : `Desde ${new Date(`${first}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" })}`;
}
/** A odd de casa a que a escolha se podia fazer; `null` quando nunca se viu nenhuma. */
export const realOdd = (p: SavedPick): number | null => p.melhor?.odd ?? (p.casa ? p.odds : null);
/** Quanto se tinha ganho por euro apostado, só nas que tinham odd de uma casa: a odd mínima não é um preço a sério. */
export function realReturn(picks: readonly SavedPick[]): { casos: number; semOdd: number; porEuro: number } {
  const done = picks.filter((p) => p.won !== undefined), booked = done.filter((p) => realOdd(p) !== null);
  return { casos: booked.length, semOdd: done.length - booked.length, porEuro: booked.length ? booked.reduce((s, p) => s + (p.won ? realOdd(p)! - 1 : -1), 0) / booked.length : 0 };
}
/** As que alguma casa pagava pelo menos ao preço justo: é a essas que a app diz "compensa". */
export const fairPriced = <T extends SavedPick>(picks: readonly T[]): T[] => picks.filter((p) => { const odd = realOdd(p); return odd !== null && Math.round(odd * 100) >= Math.round(100 / p.probability); });
/** Quem dava percentagens mais certas, nós ou as casas, nas apostas em que se conhecem as duas. Menos erro é melhor. */
export function againstBooks(picks: ReadonlyArray<SavedPick & { mercado?: number }>): { casos: number; nosso: number; casas: number; /** A diferença é grande demais para ser acaso. */ claro: boolean } {
  const both = picks.flatMap((p) => { const house = p.mercado ?? p.fechoP; return p.won === undefined || house === undefined ? [] : [{ hit: p.won ? 1 : 0, own: p.probability, house }]; });
  const mean = (key: "own" | "house") => (both.length ? both.reduce((s, r) => s + (r[key] - r.hit) ** 2, 0) / both.length : 0);
  const gaps = both.map((r) => (r.own - r.hit) ** 2 - (r.house - r.hit) ** 2), gap = mean("own") - mean("house"), error = both.length > 1 ? Math.sqrt(gaps.reduce((s, g) => s + (g - gap) ** 2, 0) / (both.length - 1) / both.length) : Infinity;
  return { casos: both.length, nosso: mean("own"), casas: mean("house"), claro: Math.abs(gap) > 1.96 * error };
}

export function tally(picks: SavedPick[]) {
  const done = picks.filter((p) => p.won !== undefined);
  return { done: done.length, won: done.filter((p) => p.won).length, expected: done.reduce((sum, p) => sum + p.probability, 0) };
}
