/**
 * Notas das equipas tiradas das odds dos jogos anteriores.
 *
 * Ideia de Wunderlich e Memmert (2018, "The Betting Odds Rating System", PLOS ONE): a odd de um jogo já junta lesões,
 * onzes e mercado, por isso diz mais sobre uma equipa do que o resultado. Aqui cada odd passada vira diferença e total
 * de golos, e a nota de cada equipa aproxima-se deles. O que aconteceu em campo ainda corrige um pouco.
 *
 * Só serve para jogos sem odds próprias: quando o jogo tem odds, são elas que mandam. Parâmetros escolhidos em
 * 37 147 jogos (2018 a 2023) e verificados em 22 716 posteriores; ver "Notas pelas odds" em docs/AGENT_ARCHITECTURE.md.
 */
const STEP_GAP = 0.6, SURPRISE_GAP = 0.035, STEP_TOTAL = 0.2, SURPRISE_TOTAL = 0.01;
const START_GAP = 0.3, START_TOTAL = 2.65;
/** Quanto a nota das odds pesa face ao modelo de remates e golos. */
const GAP_WEIGHT = 0.85, TOTAL_WEIGHT = 0.6;
export const MARKET_VERSION = 1;

/** Um jogo com odds convertidas em golos. `lido` = 1 quando já não volta a ser pedido. Sem odds, `gap` é nulo. */
export type PriceRow = [kickoff: string, home: string, away: string, gap: number | null, total: number | null, lido: 0 | 1];
export type MarketView = { gap: number; total: number; jogos: [home: number, away: number] };
export type MarketGroup = "campeonatos" | "novos";
export type MarketTest = { ativa: boolean; jogos: number; antes: number; depois: number; de: number; a: number };
type SavedRatings = { base: [gap: number, total: number]; equipas: Record<string, [gap: number, total: number, jogos: number]> };
export type MarketFile = { v: number; em: string; odds: number; grupos: Record<MarketGroup, MarketTest>; ligas: Record<string, SavedRatings> };

type Note = { gap: number; total: number; games: number; totals: number };
const short = (value: number) => Number(value.toFixed(3));

export class MarketRatings {
  private notes = new Map<string, Note>();
  private gap = START_GAP;
  private total = START_TOTAL;
  private rows = 0;
  private of = (team: string): Note => {
    let note = this.notes.get(team);
    if (!note) this.notes.set(team, (note = { gap: 0, total: 0, games: 0, totals: 0 }));
    return note;
  };
  /** `null` enquanto uma das equipas não tiver nenhuma odd conhecida. */
  read(home: string, away: string): MarketView | null {
    const h = this.notes.get(home), a = this.notes.get(away);
    if (!h?.games || !a?.games) return null;
    return { gap: short(this.gap + h.gap - a.gap), total: short(this.total + h.total + a.total), jogos: [h.games, a.games] };
  }
  /** `seen` é o que as equipas mereceram em campo (golos e remates); falta nos jogos por disputar. */
  add(home: string, away: string, gap: number, total: number | null, seen: { gap: number; total: number } | null): void {
    const h = this.of(home), a = this.of(away);
    this.rows += 1;
    const base = 1 / Math.max(20, Math.min(this.rows, 400)), error = gap - (this.gap + h.gap - a.gap);
    this.gap += error * base;
    h.gap += Math.max(STEP_GAP, 1 / (h.games + 1.5)) * error / 2;
    a.gap -= Math.max(STEP_GAP, 1 / (a.games + 1.5)) * error / 2;
    if (total !== null) {
      const miss = total - (this.total + h.total + a.total);
      this.total += miss * base;
      h.total += Math.max(STEP_TOTAL, 1 / (h.totals + 3)) * miss / 2;
      a.total += Math.max(STEP_TOTAL, 1 / (a.totals + 3)) * miss / 2;
      h.totals += 1; a.totals += 1;
    }
    if (seen) {
      const surprise = SURPRISE_GAP * (seen.gap - gap), goals = total === null ? 0 : SURPRISE_TOTAL * (seen.total - total);
      h.gap += surprise; a.gap -= surprise;
      h.total += goals; a.total += goals;
    }
    h.games += 1; a.games += 1;
  }
  save(): SavedRatings {
    return { base: [short(this.gap), short(this.total)], equipas: Object.fromEntries([...this.notes].filter(([, n]) => n.games > 0).map(([team, n]) => [team, [short(n.gap), short(n.total), n.games]])) };
  }
}

/** Junta a nota das odds aos golos esperados do modelo. */
export function blendMarket(homeXg: number, awayXg: number, view: MarketView): [number, number] {
  const gap = GAP_WEIGHT * view.gap + (1 - GAP_WEIGHT) * (homeXg - awayXg);
  const total = Math.max(TOTAL_WEIGHT * view.total + (1 - TOTAL_WEIGHT) * (homeXg + awayXg), Math.abs(gap) + 0.3, 0.8);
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
