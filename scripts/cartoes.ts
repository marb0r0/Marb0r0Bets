/** Guarda aos poucos o minuto de cada cartão amarelo nos campeonatos principais (`cartoes/`). Corre dentro de recolher.ts. */
import { parseMonth } from "../src/lib/espn-month.ts";

export type CardRow = [kickoff: string, home: string, away: string, marks: number[]];
type State = { meses: Record<string, string> };
type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: number; log: (line: string) => void; pause: () => Promise<unknown>; leagues: readonly string[]; fetcher?: typeof fetch };
const BUDGET = 70, MONTHS = 26, DAY = 86_400_000;
export async function collectCards({ read, write, now, log, pause, leagues, fetcher = fetch }: Tools): Promise<void> {
  const state = read<State>("cartoes/estado.json", { meses: {} }), today = new Date(now), wanted: Array<{ id: string; month: string; key: string }> = [];
  for (let back = 0; back < MONTHS; back++) for (const id of leagues) {
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1)), month = first.toISOString().slice(0, 7).replace("-", ""), key = `${id}|${month}`, seen = state.meses[key];
    // O mês corrente e o anterior ainda mudam; os outros só se leem uma vez.
    if (!seen || (back < 2 && now - Date.parse(seen) > (back ? 7 : 0.4) * DAY)) wanted.push({ id, month, key });
  }
  let failed = 0, read_ = 0;
  const touched = new Map<string, Map<string, CardRow>>();
  for (const { id, month, key } of wanted.slice(0, BUDGET)) {
    if (failed >= 5) break;
    try {
      const y = Number(month.slice(0, 4)), m = Number(month.slice(4)), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const response = await fetcher(`https://site.api.espn.com/apis/site/v2/sports/soccer/${id}/scoreboard?dates=${month}01-${month}${last}&limit=500`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(25_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = touched.get(id) ?? new Map(read<CardRow[]>(`cartoes/${id}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
      for (const g of parseMonth(await response.json(), id).jogos) if (!g.prolongamento && g.lances) rows.set(`${g.kickoff}|${g.home}|${g.away}`, [g.kickoff, g.home, g.away, g.amarelos.map(([min, side]) => min * 2 + side).sort((a, b) => a - b)]);
      touched.set(id, rows); state.meses[key] = new Date(now).toISOString(); read_ += 1;
    } catch { failed += 1; }
    await pause();
  }
  for (const [id, rows] of touched) write(`cartoes/${id}.json`, [...rows.values()].sort((a, b) => a[0].localeCompare(b[0])));
  if (read_) write("cartoes/estado.json", state);
  const fresh = [...touched.values()].flatMap((r) => [...r.values()]);
  log(`cartões: ${read_} meses lidos, faltam ${Math.max(0, wanted.length - read_)}; ${fresh.length} jogos, média ${(fresh.reduce((s, r) => s + r[3].length, 0) / Math.max(1, fresh.length)).toFixed(2)}${failed ? `, ${failed} falhas` : ""}`);
}
