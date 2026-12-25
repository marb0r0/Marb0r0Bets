/**
 * O que as odds dos jogos anteriores sabem das equipas e o nosso modelo não.
 *
 * Parte de Wunderlich e Memmert (2018, "The Betting Odds Rating System", PLOS ONE): a odd de um jogo já junta lesões,
 * onzes e mercado, por isso diz mais sobre uma equipa do que o resultado. Aqui guarda-se o desvio: quantos golos as
 * casas deram a mais ou a menos do que o modelo, por equipa. Sem odds o desvio é zero e fica o modelo, por isso
 * ajuda desde o primeiro jogo.
 *
 * Só serve para jogos sem odds próprias: quando o jogo tem odds, são elas que mandam. Parâmetros escolhidos em
 * 37 147 jogos (2018 a 2023) e verificados em 22 716 posteriores; ver "Odds dos jogos anteriores" em docs/AGENT_ARCHITECTURE.md.
 */
const STEP_GAP = 0.45, STEP_TOTAL = 0.2;
/** Jogos imaginários sem desvio: o campeonato inteiro só se afasta do modelo com amostra. */
const LEAGUE_PRIOR = 20, LEAGUE_MEMORY = 400;
/** Parte do desvio que entra na previsão. */
const KEEP = 0.9;
export const MARKET_VERSION = 2;

/** Um jogo com odds convertidas em golos. `lido` = 1 quando já não volta a ser pedido. Sem odds, `gap` é nulo. */
export type PriceRow = [kickoff: string, home: string, away: string, gap: number | null, total: number | null, lido: 0 | 1];
/** Golos a somar à diferença e ao total do modelo. */
export type MarketView = { gap: number; total: number; jogos: [home: number, away: number] };
export type MarketGroup = "campeonatos" | "novos";
export type MarketTest = { ativa: boolean; jogos: number; antes: number; depois: number; de: number; a: number };
type SavedRatings = { base: [gap: number, total: number]; equipas: Record<string, [gap: number, total: number, jogos: number]> };
export type MarketFile = { v: number; em: string; odds: number; grupos: Record<MarketGroup, MarketTest>; ligas: Record<string, SavedRatings> };

type Note = { gap: number; total: number; games: number };
type Goals = { gap: number; total: number };
const short = (value: number) => Number(value.toFixed(3));

export class MarketRatings {
  private notes = new Map<string, Note>();
  private gap = 0;
  private total = 0;
  private rows = 0;
  private of = (team: string): Note => {
    let note = this.notes.get(team);
    if (!note) this.notes.set(team, (note = { gap: 0, total: 0, games: 0 }));
    return note;
  };
  get games(): number { return this.rows; }
  /** `null` enquanto uma das equipas não tiver nenhuma odd conhecida. */
  read(home: string, away: string): MarketView | null {
    const h = this.notes.get(home), a = this.notes.get(away);
    return h && a ? { gap: short(this.gap + h.gap - a.gap), total: short(this.total + h.total + a.total), jogos: [h.games, a.games] } : null;
  }
  /** Compara o que as odds diziam com o que o modelo dizia do mesmo jogo, só com o que se sabia antes dele. */
  add(home: string, away: string, odds: { gap: number; total: number | null }, model: Goals): void {
    const h = this.of(home), a = this.of(away);
    this.rows += 1;
    const base = 1 / Math.min(this.rows + LEAGUE_PRIOR, LEAGUE_MEMORY), error = odds.gap - model.gap - (this.gap + h.gap - a.gap);
    this.gap += error * base;
    h.gap += STEP_GAP * error / 2;
    a.gap -= STEP_GAP * error / 2;
    if (odds.total !== null) {
      const miss = odds.total - model.total - (this.total + h.total + a.total);
      this.total += miss * base;
      h.total += STEP_TOTAL * miss / 2;
      a.total += STEP_TOTAL * miss / 2;
    }
    h.games += 1; a.games += 1;
  }
  save(): SavedRatings {
    return { base: [short(this.gap), short(this.total)], equipas: Object.fromEntries([...this.notes].map(([team, n]) => [team, [short(n.gap), short(n.total), n.games]])) };
  }
}

/** Junta o desvio das odds aos golos esperados do modelo. */
export function blendMarket(homeXg: number, awayXg: number, view: MarketView): [number, number] {
  const gap = homeXg - awayXg + KEEP * view.gap;
  const total = Math.max(homeXg + awayXg + KEEP * view.total, Math.abs(gap) + 0.3, 0.8);
  return [(total + gap) / 2, (total - gap) / 2];
}

let current: MarketFile | null = null;
export function setMarketRatings(file: MarketFile | null): void {
  current = file?.v === MARKET_VERSION && file.ligas && typeof file.ligas === "object" && file.grupos ? file : null;
}
const own = <T>(record: Record<string, T>, key: string): T | undefined => (Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined);
/** Só devolve notas onde o teste com os jogos da app as mantém em uso. */
export function marketFor(leagueId: string, group: MarketGroup | "tacas", home: string, away: string): MarketView | null {
  if (!current || group === "tacas" || current.grupos[group]?.ativa !== true) return null;
  const league = own(current.ligas, leagueId);
  const h = league && own(league.equipas, home), a = league && own(league.equipas, away);
  if (!league || !h || !a) return null;
  const view = { gap: short(league.base[0] + h[0] - a[0]), total: short(league.base[1] + h[1] + a[1]), jogos: [h[2], a[2]] as [number, number] };
  return Number.isFinite(view.gap) && Number.isFinite(view.total) ? view : null;
}
