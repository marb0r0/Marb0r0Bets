/** As melhores apostas do dia, por nível de risco, e o registo de como correram. */
import { absenceLine } from "./baixas.ts";
import { buildBetTiers, tierOf, TIERS, type BetTiers, type TierBet, type TierId } from "./bet-tiers.ts";
import { isClubCup } from "./club-elo.ts";
import type { MatchAgentReport } from "./agent-types.ts";
import { opinionsOf } from "./conselho.ts";
import type { DayBet } from "./aposta-dia.ts";
import type { BetclicOdds } from "./betclic-odds.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";

export type DayPick = { match: MatchView; bet: TierBet; tier: TierId };
export type DayPicks = Record<TierId, DayPick[]>;

export const PICKS_SHOWN = 5;
const MAX_CHANCE = 0.95;
/** Sem isto a coluna enchia-se com a mesma aposta em jogos diferentes. */
const SAME_MARKET = 2;

/** Jogos sem odds nem histórico ficam de fora: as percentagens deles valem pouco. */
export const hasSolidData = (match: MatchView) => Boolean(match.odds) || match.modelSource === "historical-strength";

type Input = { matches: MatchView[]; reports?: Map<string, MatchAgentReport>; betclic?: (matchId: string) => BetclicOdds | null; now?: number };

/** Uma aposta por jogo em cada nível, da que assenta em melhores dados para a pior. */
export function buildDayPicks({ matches, reports, betclic, now = Date.now() }: Input): DayPicks {
  const tiers = matches.flatMap((match) => {
    if (match.phase !== "pre" || !hasSolidData(match) || !(Date.parse(match.kickoff) > now)) return [];
    const built = buildBetTiers({ match, report: reports?.get(match.id) ?? null, betclic: betclic?.(match.id) ?? null });
    return built ? [{ match, built }] : [];
  });
  const pick = (id: TierId) => {
    const ranked = tiers.flatMap(({ match, built }: { match: MatchView; built: BetTiers }) =>
      built[id].flatMap((bet) => {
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
  /** A odd é de uma casa; sem isto é a odd justa. */
  casa?: true;
  /** Versão do modelo que fez a escolha. */
  v?: string;
  /** Hipótese antes da revisão da categoria, quando houve uma. */
  base?: number;
  /** Hipótese que as odds de fecho davam a esta aposta. */
  fechoP?: number;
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
export const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });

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
  const out = [...kept];
  for (const { match, bet, tier } of shown) {
    if (!open.has(match.id)) continue;
    const pick = toSavedPick(match, bet, tier), own = out.filter((p) => p.day === pick.day && p.tier === tier);
    if (own.length < PICKS_SHOWN && !own.some((p) => p.matchId === match.id)) out.push(pick);
  }
  return out;
}

/** Nome do tipo de aposta sem o nome das equipas, para juntar jogos diferentes. */
export function betKind(market: string): string {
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
  for (const pick of done) { push(days, pick.day, pick); push(bets, betKind(pick.market), pick); }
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
/** `destaques`: a aposta de cada dia. `pausa`: o administrador desligou as recomendações. */
export type PublicPicks = { em: string; desde: string; escolhas: SavedPick[]; destaques?: DayBet[]; pausa?: true };

/** Põe à frente as escolhas já gravadas no registo público: a página, o bot e a prova mostram as mesmas. */
export function pinPublicPicks(live: DayPicks, saved: SavedPick[], matches: MatchView[], betsOf: (match: MatchView) => BetTiers | null, now = Date.now()): DayPicks {
  const byId = new Map(matches.map((m) => [m.id, m])), days = new Set(matches.map((m) => dayOf(m.kickoff)));
  const pin = (id: TierId): DayPick[] => {
    const fixed = saved.flatMap((p): DayPick[] => {
      const match = byId.get(p.matchId);
      if (p.tier !== id || !match || match.phase !== "pre" || !(Date.parse(match.kickoff) > now)) return [];
      const same = live[id].find((x) => x.match.id === match.id && x.bet.market === p.market)?.bet ?? Object.values(betsOf(match) ?? {}).flat().find((b) => b.market === p.market);
      // Se entretanto mudou de categoria, mostram-se os números com que foi gravada.
      const found = same && tierOf(same.bookOdds ?? same.fairOdds) === id ? same : undefined;
      const fairOdds = 1 / p.probability;
      // As contas deste momento podem já preferir outra aposta no mesmo jogo: vale a que ficou gravada.
      const bet: TierBet = found ?? { id: p.market, market: p.market, title: p.title, selection: p.title, probability: p.probability, fairOdds, bookOdds: null, fromAgents: false, score: 0 };
      return [{ match, bet, tier: id }];
    });
    // Só se mostra o que conta nos resultados: havendo registo deste dia, vale ele e mais nada.
    return saved.some((p) => days.has(p.day)) ? fixed : live[id].slice(0, PICKS_SHOWN);
  };
  return { cautelosas: pin("cautelosas"), normais: pin("normais"), arriscadas: pin("arriscadas") };
}

/** O registo público manda; o deste aparelho só completa o que lá não está. */
export function mergePicks(shared: SavedPick[], own: SavedPick[]): SavedPick[] {
  const key = (p: SavedPick) => `${p.tier}:${p.matchId}`;
  const known = new Set(shared.map(key));
  return [...shared, ...own.filter((p) => !known.has(key(p)))];
}

/**
 * Acertos por cada 100 nas cinco escolhas do dia, em jogos que o modelo ainda não tinha visto (511 dias, 2555 apostas por
 * categoria, julho de 2024 a setembro de 2026).
 * Ver "Elo de clubes" em docs/AGENT_ARCHITECTURE.md.
 */
export const MEASURED_HITS: Record<TierId, number> = { cautelosas: 87, normais: 74, arriscadas: 57 };

export function tally(picks: SavedPick[]) {
  const done = picks.filter((p) => p.won !== undefined);
  return { done: done.length, won: done.filter((p) => p.won).length, expected: done.reduce((sum, p) => sum + p.probability, 0) };
}
