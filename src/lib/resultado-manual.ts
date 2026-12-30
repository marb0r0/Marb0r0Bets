/**
 * Resultados que a fonte habitual não deu: postos pelo administrador ou encontrados noutra fonte. Só contas, sem rede.
 * Ficam marcados com a origem e só fecham o que estava por decidir: um resultado já conhecido não se troca.
 */
import { closeMulti, type Multi } from "./multiplas.ts";

export type Manual = { chave: string; won?: boolean; nula?: true; score?: string; em: string; /** `dono`: o administrador. `fonte`: outra fonte de resultados. */ de: "dono" | "fonte" };
export type ManualFile = { em: string; lista: Manual[] };
type Pick_ = { matchId: string; title: string; won?: boolean; nula?: boolean; posto?: Manual["de"] };
/** A mesma aposta pode estar no registo, numa múltipla e na conversa: o jogo e o nome dela são iguais em todo o lado. */
export const manualKey = (p: Pick<Pick_, "matchId" | "title">): string => `${p.matchId}|${p.title}`;
export const MOST_MANUAL = 600;
const HOUR = 3_600_000;
/** Depois disto o jogo já devia ter resultado. */
export const OVERDUE = 3.5 * HOUR;

export function isManual(raw: unknown): raw is Manual {
  const m = raw as Partial<Manual> | null;
  return Boolean(m && typeof m.chave === "string" && m.chave.length > 2 && m.chave.length <= 260 && m.chave.includes("|") && (typeof m.won === "boolean") !== (m.nula === true) && (m.score === undefined || (typeof m.score === "string" && /^[\d–\- ]{1,12}$/.test(m.score))) && typeof m.em === "string" && Number.isFinite(Date.parse(m.em)) && (m.de === "dono" || m.de === "fonte"));
}
/** Junta listas; o que o administrador pôs vale mais, e entre iguais vale o mais recente. */
export function mergeManual(...lists: ReadonlyArray<readonly Manual[]>): Manual[] {
  const out = new Map<string, Manual>();
  for (const m of lists.flat()) { const old = out.get(m.chave); if (!old || (m.de === old.de ? m.em >= old.em : m.de === "dono")) out.set(m.chave, m); }
  return [...out.values()].sort((a, b) => a.em.localeCompare(b.em)).slice(-MOST_MANUAL);
}
/** `sai`: neste registo uma aposta que não conta sai da lista, como um jogo adiado. */
export function applyManual<T extends Pick_>(list: readonly T[], manual: readonly Manual[], sai = false): T[] {
  if (!manual.length) return [...list];
  const known = new Map(manual.map((m) => [m.chave, m]));
  return list.flatMap((p): T[] => {
    const m = known.get(manualKey(p));
    if (!m || ((p.won !== undefined || p.nula) && !p.posto)) return [p];
    const { won: _won, nula: _nula, ...base } = p;
    if (m.nula) return sai ? [] : [{ ...base, nula: true, posto: m.de } as unknown as T];
    return [{ ...base, won: m.won, ...(m.score ? { score: m.score } : {}), posto: m.de } as unknown as T];
  });
}
export const manualMultis = (list: readonly Multi[], manual: readonly Manual[], now: number): Multi[] => list.map((m) => {
  if (m.won !== undefined || m.nula || !manual.length) return m;
  // "Falta" ao vivo: o resultado de uma perna em aberto não se perde.
  const pernas = applyManual(m.pernas, manual);
  return pernas.some((l, i) => l !== m.pernas[i]) ? closeMulti({ ...m, pernas: pernas.map((l, i) => (l === m.pernas[i] ? l : { ...l, score: l.score ?? (l.won ? "certa" : "errada") })) }, now) : m;
});
export type Missing = { chave: string; matchId: string; match: string; title: string; kickoff: string; sport?: string };
/** O que já devia estar decidido e não está, do mais antigo para o mais recente e sem repetir a mesma aposta. */
export function missingResults(list: ReadonlyArray<Pick_ & { match: string; kickoff: string; sport?: string }>, now: number, after = OVERDUE): Missing[] {
  const out = new Map<string, Missing>();
  for (const p of list) if (p.won === undefined && !p.nula && now - Date.parse(p.kickoff) > after && !out.has(manualKey(p))) out.set(manualKey(p), { chave: manualKey(p), matchId: p.matchId, match: p.match, title: p.title, kickoff: p.kickoff, ...(p.sport ? { sport: p.sport } : {}) });
  return [...out.values()].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}
