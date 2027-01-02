/**
 * Especialista de calendário: resolve o ataque e a defesa de todas as equipas em conjunto.
 *
 * O modelo jogo a jogo nunca volta atrás: quem ganhou a uma equipa que afinal era fraca fica com a nota. Aqui, todos os
 * dias, cada resultado é lido outra vez à luz do que o adversário vale hoje. Ideia de Massey (1997), com peso a menos
 * nos jogos antigos. Os números da prova estão em docs/AGENT_ARCHITECTURE.md.
 */
import type { CalendarNotes } from "../src/lib/conselho-modalidades.ts";

const DAY = 86_400_000, SWEEPS = 3;
/** `metade`: dias até um jogo valer metade. `travao`: jogos médios imaginários. `parado`: dias sem jogar até a nota ficar quieta. */
type Pace = { metade: number; travao: number; parado: number };
const TEAMS: Pace = { metade: 150, travao: 3, parado: 60 };
/** O ténis joga-se o ano inteiro e com lesões longas: a memória é maior. */
export const TENNIS_PACE: Pace = { metade: 365, travao: 4, parado: 120 };
type Game = [rival: string, scored: number, allowed: number, side: 1 | 0 | -1, at: number];
type Team = { o: number; d: number; games: Game[] };

export class Calendar {
  private teams = new Map<string, Team>();
  private mean = 0;
  private edge = 0;
  private rows = 0;
  private day = -1;
  private pace: Pace;
  constructor(pace: Pace = TEAMS) { this.pace = pace; }
  private of(key: string): Team {
    let team = this.teams.get(key);
    if (!team) this.teams.set(key, (team = { o: 0, d: 0, games: [] }));
    return team;
  }
  private solve(at: number): void {
    for (let sweep = 0; sweep < SWEEPS; sweep++) for (const team of this.teams.values()) {
      if (!team.games.length || at - team.games[team.games.length - 1][4] > this.pace.parado * DAY) continue;
      let weight = this.pace.travao, o = 0, d = 0;
      for (const [rival, scored, allowed, side, when] of team.games) {
        const w = 0.5 ** ((at - when) / DAY / this.pace.metade), other = this.teams.get(rival)!, home = (side * this.edge) / 2;
        weight += w; o += w * (scored - this.mean - other.d - home); d += w * (allowed - this.mean - other.o + home);
      }
      team.o = o / weight; team.d = d / weight;
    }
  }
  /** Notas para os jogos deste dia, só com os resultados de dias anteriores. Uma vez por dia chega. */
  notes(at: number, into: CalendarNotes): void {
    const day = Math.floor(at / DAY);
    if (day === this.day) return;
    this.day = day;
    this.solve(at);
    into.media = this.mean; into.casa = this.edge;
    for (const [key, { o, d }] of this.teams) into.equipas[key] = [o, d];
  }
  add(home: string, away: string, hs: number, as: number, at: number, neutral = false): void {
    this.rows += 1;
    const rate = 1 / Math.min(this.rows, 1500), side = neutral ? 0 : 1;
    this.mean += rate * ((hs + as) / 2 - this.mean);
    if (!neutral) this.edge += rate * (hs - as - this.edge);
    this.of(home).games.push([away, hs, as, side, at]);
    this.of(away).games.push([home, as, hs, side ? -1 : 0, at]);
    for (const key of [home, away]) { const { games } = this.of(key); while (games.length && at - games[0][4] > 4 * this.pace.metade * DAY) games.shift(); }
  }
}
