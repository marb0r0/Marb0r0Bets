/** Junta as ausências aos jogos. À parte da leitura, porque a recolha do dia corre sem os pacotes instalados. */
import { absenceSide, type AbsenceWeight, type Missing } from "../src/lib/baixas.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import { nameLikeness } from "./ao-vivo.ts";

/** Equipa, jogador, motivo, em dúvida, hora do jogo. */
export type AbsenceRow = [team: string, player: string, reason: string, doubt: 0 | 1, at: number];

const NEAR = 3 * 3_600_000;
/** Junta a cada jogo por disputar quem falta e volta a fazer as contas dele. */
export function withAbsentees(matches: MatchView[], faltas: readonly AbsenceRow[], profiles: Readonly<Record<string, TeamProfile>>, peso: AbsenceWeight | null, history: (leagueId: string) => HistoricalMatchResult[] = () => []): MatchView[] {
  if (!faltas.length) return matches;
  return matches.map((m) => {
    if (m.phase !== "pre" || !m.homeTeam?.id || !m.awayTeam?.id) return m;
    const close = faltas.filter((f) => Math.abs(f[4] - Date.parse(m.kickoff)) < NEAR);
    const side = (name: string, id: string) => {
      const missing = close.filter((f) => nameLikeness(f[0], name) >= 0.75).map((f): Missing => ({ nome: f[1], motivo: f[2], duvida: f[3] === 1 }));
      return absenceSide(profiles[id], missing);
    };
    const casa = side(m.home, m.homeTeam.id), fora = side(m.away, m.awayTeam.id), empty = { lista: [], ataque: 0, defesa: 0 };
    if (!casa?.lista.length && !fora?.lista.length) return m;
    const next = { ...m, baixas: { casa: casa ?? empty, fora: fora ?? empty, ...(peso ? { peso } : {}) } }, rows = history(m.leagueId);
    // Sem histórico nem Elo não há conta nossa para corrigir: fica só a informação.
    return m.season || m.clubElo || rows.length ? applyHistoricalStrengthToMatch(next, rows) : next;
  });
}
