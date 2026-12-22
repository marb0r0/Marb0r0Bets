import { ODDS_LEAGUES, type SharpLeague } from "./sharp-odds";
import { timeoutSignal } from "./timeout-signal";

export type OddsProblem = "sem chave" | "sem pedidos" | "sem resposta" | "liga sem odds";
export type OddsAnswer = { data: SharpLeague; problem: null } | { data: null; problem: OddsProblem };

const KEEP_MS = 3 * 60 * 60_000;
const known = new Map<string, { at: number; answer: Promise<OddsAnswer> }>();

async function request(league: string): Promise<OddsAnswer> {
  try {
    const response = await fetch(`/api/odds?liga=${encodeURIComponent(league)}`, { credentials: "same-origin", signal: timeoutSignal(12_000) });
    if (response.ok) return { data: await response.json() as SharpLeague, problem: null };
    const body = await response.json().catch(() => null) as { error?: string } | null;
    return { data: null, problem: body?.error === "missing_free_key" ? "sem chave" : response.status === 429 ? "sem pedidos" : "sem resposta" };
  } catch {
    return { data: null, problem: "sem resposta" };
  }
}

export function fetchSharpOdds(league: string): Promise<OddsAnswer> {
  if (!ODDS_LEAGUES[league]) return Promise.resolve({ data: null, problem: "liga sem odds" });
  const entry = known.get(league);
  if (entry && Date.now() - entry.at < KEEP_MS) return entry.answer;
  const answer = request(league).then((value) => {
    // Uma falha não fica guardada muito tempo: volta a tentar daqui a um minuto.
    if (value.problem === "sem resposta") known.set(league, { at: Date.now() - KEEP_MS + 60_000, answer: Promise.resolve(value) });
    return value;
  });
  known.set(league, { at: Date.now(), answer });
  return answer;
}
