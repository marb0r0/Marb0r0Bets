/**
 * Resultados que a fonte habitual não deu: postos pelo administrador ou encontrados noutra fonte. Só contas, sem rede.
 * Ficam marcados com a origem e só fecham o que estava por decidir. Um resultado já conhecido só se troca com uma correção
 * expressa do administrador, e o que lá estava fica guardado em `antes`.
 */
import { betOutcome } from "./apostas-modalidades.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { closeMulti, isOpenMulti, type Multi } from "./multiplas.ts";

export type Manual = { chave: string; won?: boolean; nula?: true; score?: string; em: string; /** Troca um resultado que já se conhecia. Só certa ou errada: tirar da conta uma aposta já decidida apagava-a do registo. */ corrige?: true; /** `dono`: o administrador. `fonte`: outra fonte de resultados. */ de: "dono" | "fonte" };
export type ManualFile = { em: string; lista: Manual[] };
type Pick_ = { matchId: string; title: string; won?: boolean; nula?: boolean; score?: string; posto?: Manual["de"]; antes?: Before };
/** O que a fonte tinha dado antes de ser corrigido à mão. */
export type Before = { won?: boolean; nula?: true; score?: string };
/** A mesma aposta pode estar no registo, numa múltipla e na conversa: o jogo e o nome dela são iguais em todo o lado. */
export const manualKey = (p: Pick<Pick_, "matchId" | "title">): string => `${p.matchId}|${p.title}`;
export const MOST_MANUAL = 600;
const HOUR = 3_600_000;
/** Depois disto o jogo já devia ter resultado. */
export const OVERDUE = 3.5 * HOUR;
const FOOTBALL_OVERDUE = (2 + 20 / 60) * HOUR;
/** No futebol sabe-se mais cedo; nas taças pode haver prolongamento, e os números de jogadores e cantos demoram mais. */
export const overdueOf = (p: { sport?: string; fonte?: string; ligaId?: string; matchId: string }): number =>
  p.sport && p.sport !== "football" ? (/^(tennis|baseball|american-football)$/.test(p.sport) ? 5 * HOUR : OVERDUE) : p.fonte || /cup|taca|uefa|fifa/.test(`${p.ligaId ?? ""}${p.matchId}`) || !p.matchId.startsWith("om-") ? OVERDUE : FOOTBALL_OVERDUE;

export function isManual(raw: unknown): raw is Manual {
  const m = raw as Partial<Manual> | null;
  return Boolean(m && typeof m.chave === "string" && m.chave.length > 2 && m.chave.length <= 260 && m.chave.includes("|") && (typeof m.won === "boolean") !== (m.nula === true) && (m.score === undefined || (typeof m.score === "string" && /^[\d–\- ]{1,12}$/.test(m.score))) && typeof m.em === "string" && Number.isFinite(Date.parse(m.em)) && (m.de === "dono" || m.de === "fonte") && (m.corrige === undefined || (m.corrige === true && m.de === "dono" && typeof m.won === "boolean")));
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
    const known_ = p.won !== undefined || Boolean(p.nula);
    if (!m || (known_ && !p.posto && !m.corrige)) return [p];
    const antes: Before | undefined = p.antes ?? (m.corrige && known_ && p.won !== m.won ? { ...(p.won === undefined ? {} : { won: p.won }), ...(p.nula ? { nula: true } : {}), ...(p.score ? { score: p.score } : {}) } : undefined);
    const { won: _won, nula: _nula, antes: _antes, posto: _posto, ...rest } = p;
    // Voltar ao que a fonte tinha dado desfaz a correção.
    if (antes && antes.won === m.won && (!m.score || m.score === antes.score)) return [{ ...rest, ...antes } as unknown as T];
    const base = { ...rest, ...(antes ? { antes } : {}) };
    if (m.nula) return sai ? [] : [{ ...base, nula: true, posto: m.de } as unknown as T];
    return [{ ...base, won: m.won, ...(m.score ? { score: m.score } : {}), posto: m.de } as unknown as T];
  });
}
export const manualMultis = (list: readonly Multi[], manual: readonly Manual[], now: number): Multi[] => list.map((m) => {
  if (!manual.length) return m;
  if (!isOpenMulti(m)) {
    // Só uma correção mexe numa múltipla já fechada, e só se mudar mesmo o resultado de uma perna.
    const pernas = applyManual(m.pernas, manual.filter((x) => x.corrige)), { won: _won, nula: _nula, ...open } = m;
    if (!pernas.some((l, i) => l.won !== m.pernas[i].won || Boolean(l.nula) !== Boolean(m.pernas[i].nula))) return m;
    const next = closeMulti({ ...open, pernas }, now);
    return isOpenMulti(next) || !m.fim ? next : { ...next, fim: m.fim };
  }
  // "Falta" ao vivo: o resultado de uma perna em aberto não se perde.
  const pernas = applyManual(m.pernas, manual);
  return pernas.some((l, i) => l !== m.pernas[i]) ? closeMulti({ ...m, pernas: pernas.map((l, i) => (l === m.pernas[i] ? l : { ...l, score: l.score ?? (l.won ? "certa" : "errada") })) }, now) : m;
});
export type Missing = { chave: string; matchId: string; match: string; title: string; kickoff: string; sport?: string; market?: string; selection?: string; fonte?: string };
/**
 * O que um resultado final decide. `null` quando não chega: cantos, remates e jogadores. No ténis e no voleibol também não,
 * porque um "3-1" em sets não diz os pontos.
 */
export function outcomeFromScore(bet: Pick<Missing, "match" | "title" | "sport" | "market" | "selection" | "fonte">, hs: number, as: number): boolean | null {
  if (!bet.market || bet.fonte || bet.sport === "tennis" || bet.sport === "volleyball") return null;
  if (!bet.sport || bet.sport === "football") return resolveBinaryMarketOutcome(bet.market, hs, as);
  const [home = "", away = ""] = bet.match.split(" – ");
  return betOutcome({ market: bet.market, selection: bet.selection ?? bet.title }, { home, away, hs, as });
}
export const readScore = (text: string): [number, number] | null => { const m = /^\s*(\d{1,3})\s*[-–]\s*(\d{1,3})\s*$/.exec(text); return m ? [Number(m[1]), Number(m[2])] : null; };
/** Junta por jogo as apostas que o resultado final fecha; as outras ficam para pôr uma a uma. */
export function groupMissing(list: readonly Missing[]): { jogos: Array<{ matchId: string; match: string; kickoff: string; futebol: boolean; apostas: Missing[] }>; soltas: Missing[] } {
  const jogos = new Map<string, { matchId: string; match: string; kickoff: string; futebol: boolean; apostas: Missing[] }>(), soltas: Missing[] = [];
  for (const m of list) {
    // Um empate pode não decidir ("vencedor" com prolongamento): basta que um resultado normal decida.
    if (outcomeFromScore(m, 1, 0) === null && outcomeFromScore(m, 0, 1) === null) { soltas.push(m); continue; }
    const own = jogos.get(m.matchId) ?? { matchId: m.matchId, match: m.match, kickoff: m.kickoff, futebol: !m.sport || m.sport === "football", apostas: [] };
    own.apostas.push(m); jogos.set(m.matchId, own);
  }
  return { jogos: [...jogos.values()], soltas };
}
const FORGET = 12 * HOUR;
/** Os jogos em falta das últimas horas, um por linha, para avisar o administrador. */
export function lateGames(list: Parameters<typeof missingResults>[0], now: number): Array<{ matchId: string; match: string; kickoff: string }> {
  const out = new Map<string, { matchId: string; match: string; kickoff: string }>();
  for (const { matchId, match, kickoff } of missingResults(list, now)) if (now - Date.parse(kickoff) < FORGET) out.set(matchId, { matchId, match, kickoff });
  return [...out.values()];
}
/** O que já devia estar decidido e não está, do mais antigo para o mais recente e sem repetir a mesma aposta. */
export function missingResults(list: ReadonlyArray<Pick_ & { match: string; kickoff: string; sport?: string; market?: string; selection?: string; fonte?: string }>, now: number, after: (p: { matchId: string; sport?: string }) => number = overdueOf): Missing[] {
  const out = new Map<string, Missing>();
  for (const p of list) if (p.won === undefined && !p.nula && now - Date.parse(p.kickoff) > after(p) && !(p as { agora?: unknown }).agora && !out.has(manualKey(p))) out.set(manualKey(p), { chave: manualKey(p), matchId: p.matchId, match: p.match, title: p.title, kickoff: p.kickoff, ...(p.sport ? { sport: p.sport } : {}), ...(p.market ? { market: p.market } : {}), ...(p.selection ? { selection: p.selection } : {}), ...(p.fonte ? { fonte: p.fonte } : {}) });
  return [...out.values()].sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}
