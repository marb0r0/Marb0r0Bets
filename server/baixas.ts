/** Lesões e castigos do dia (API-Sports, com a chave que a app já tem) cruzados com quem costuma ser titular. */
import { absenceSide, type AbsenceWeight, type Missing } from "../src/lib/baixas.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import { askApi, type ApiError, type Reach } from "./api-sports.ts";
import { nameLikeness } from "./ao-vivo.ts";
import { DAY, sharedStore } from "./memoria.ts";

type Raw = { player?: { name?: string; type?: string; reason?: string }; team?: { name?: string }; fixture?: { date?: string } };
/** Equipa, jogador, motivo, em dúvida, hora do jogo. */
export type AbsenceRow = [team: string, player: string, reason: string, doubt: 0 | 1, at: number];
export type AbsenceDay = { em: number; faltas: AbsenceRow[] };

export function reasonText(raw: string): string {
  const r = raw.toLowerCase();
  if (/red card|yellow|suspen|ban/.test(r)) return "castigo";
  if (/illness|virus|flu/.test(r)) return "doença";
  if (/national|international/.test(r)) return "seleção";
  if (/coach|rest/.test(r)) return "opção do treinador";
  if (/personal|family/.test(r)) return "motivos pessoais";
  if (/knee|cruciate/.test(r)) return "lesão no joelho";
  if (/hamstring|thigh|muscle|groin|calf/.test(r)) return "lesão muscular";
  if (/ankle|foot|achilles|toe/.test(r)) return "lesão no pé";
  return /inactive|loan|agreement|registr/.test(r) ? "fora dos convocados" : "lesão";
}
export const readAbsences = (rows: Raw[]): AbsenceRow[] => rows.flatMap((r): AbsenceRow[] => {
  const at = Date.parse(r.fixture?.date ?? "");
  return r.team?.name && r.player?.name && Number.isFinite(at) ? [[r.team.name, r.player.name, reasonText(r.player.reason ?? ""), /question|doubt/i.test(r.player.type ?? "") ? 1 : 0, at]] : [];
});

const AGE = 3 * 3_600_000, CAP = 30;
export async function absencesOf(day: string, options: Reach): Promise<AbsenceDay | { error: ApiError }> {
  const store = options.store ?? sharedStore("baixas-v1"), now = options.now ?? Date.now(), kept = await store.get<AbsenceDay>(day).catch(() => null);
  if (kept && now - kept.em < AGE) return kept;
  const reply = await askApi<Raw>("football", `injuries?date=${day}`, CAP, { ...options, store: options.store });
  if ("error" in reply) return kept ?? reply;
  const fresh = { em: now, faltas: readAbsences(reply.rows) };
  await store.set(day, fresh, 2 * DAY).catch(() => undefined);
  return fresh;
}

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
