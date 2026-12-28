/** Vai buscar a tabela dos jogos da NBA e da NHL, só nas pausas e no fim, quando há alguma coisa para fechar ou propor. */
import { breakOf, isNbaTip, sportOfEvent, type LiveModels, type NbaBox } from "../src/lib/conversa-nba.ts";
import type { LiveTip } from "../src/lib/conversa.ts";
import { readBox, readStatus } from "../src/lib/especiais-leitura.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";

const MOST = 4;
export async function nbaBoxes(events: readonly MultiSportEvent[], tips: readonly LiveTip[], models: LiveModels, fetcher: typeof fetch = fetch): Promise<Map<string, NbaBox>> {
  const open = new Set(tips.filter((t) => isNbaTip(t) && t.won === undefined && !t.nula).map((t) => t.matchId)), out = new Map<string, NbaBox>();
  const due = events.filter((e) => sportOfEvent(e) !== null && /^\d+$/.test(e.id) && (e.phase === "post" ? open.has(e.id) : e.phase === "in" && breakOf(e.detail, sportOfEvent(e)!) !== null && (open.has(e.id) || Boolean(models[sportOfEvent(e)!]?.medias[e.id])))).sort((a, b) => Number(open.has(b.id)) - Number(open.has(a.id))).slice(0, MOST);
  await Promise.all(due.map(async (e) => {
    const sport = sportOfEvent(e)!;
    try {
      const r = await fetcher(`https://site.api.espn.com/apis/site/v2/sports/${sport === "nba" ? "basketball" : "hockey"}/${sport}/summary?event=${e.id}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
      if (!r.ok) return;
      const raw: unknown = await r.json(), box = readBox(sport, raw, Date.parse(e.start)), { fim } = readStatus(raw);
      // A tabela e o marcador têm de estar no mesmo momento do jogo.
      if (box && fim === (e.phase === "post")) out.set(e.id, { pausa: fim ? null : breakOf(e.detail, sport), fim, j: new Map(box.lados.flatMap((s) => s.j.map(([id, , , , v]) => [id, v] as const))) });
    } catch { /* tenta-se na volta seguinte */ }
  }));
  return out;
}
