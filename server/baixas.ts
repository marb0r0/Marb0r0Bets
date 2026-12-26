/** Lesões e castigos do dia (API-Sports, com a chave que a app já tem) cruzados com quem costuma ser titular. */
import { askApi, type ApiError, type Reach } from "./api-sports.ts";
import type { AbsenceRow } from "./baixas-jogo.ts";
import { DAY, sharedStore } from "./memoria.ts";

type Raw = { player?: { name?: string; type?: string; reason?: string }; team?: { name?: string }; fixture?: { date?: string } };
export type AbsenceDay = { em: number; faltas: AbsenceRow[] };

export function reasonText(raw: string): string {
  const r = raw.toLowerCase();
  if (/red card|yellow|suspen|\bban(?:ned)?\b/.test(r)) return "castigo";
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
