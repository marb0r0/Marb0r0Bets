import assert from "node:assert/strict";
import test from "node:test";
import { collectLive } from "./vivo.ts";
import { hallRows } from "./pavilhoes.ts";
import type { MatchView } from "../src/lib/football.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";

test("a recolha guarda as apostas ao vivo, fecha-as e não as deixa mudar", async () => {
  const files = new Map<string, unknown>(), now = new Date("2026-12-27T22:00:00Z");
  const tip = { day: "2026-12-27", tier: "normais", matchId: "1", match: "A – B", kickoff: "2026-12-27T19:00:00Z", market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.75, odds: 1.34, vivo: true, em: "2026-12-27T19:30:00Z", minuto: "30'", ao: [0, 0], liga: "L", casa_: { nome: "A", logo: null }, fora_: { nome: "B", logo: null }, porque: "" };
  const run = (apostas: unknown[], ended: MatchView[] = []) => collectLive({ now, ended, log: () => undefined, read: <T,>(n: string, f: T) => (files.get(n) as T) ?? f, write: (n, v) => void files.set(n, v), fetcher: (async () => new Response(JSON.stringify({ conversa: { apostas } }))) as typeof fetch });
  assert.equal((await run([tip, { ...tip, market: "inventado" }, { ...tip, matchId: "2", em: "2026-12-27T10:00:00Z" }])).length, 1, "só entra o que tem a forma certa e foi enviado com o jogo a decorrer");
  const [closed] = await run([{ ...tip, odds: 5 }], [{ id: "1", phase: "post", detail: "FT", homeScore: 2, awayScore: 0 } as MatchView]);
  assert.deepEqual([closed.odds, closed.won, closed.score], [1.34, true, "2–0"]);
  assert.equal((await run([]))[0].won, true);
});
test("andebol e voleibol: só entram jogos acabados", () => {
  const e = (part: object) => ({ id: "as-handball-1", leagueKey: "andebol", start: "2026-12-26T18:00:00Z", home: "Porto", away: "Benfica", phase: "post", detail: "FT", homeScore: "30", awayScore: "27", ...part }) as unknown as MultiSportEvent;
  const rows = hallRows([e({}), e({ id: "2", phase: "in" }), e({ id: "3", detail: "Adiado", homeScore: null })]);
  assert.deepEqual(rows.get("andebol"), [["as-handball-1", Date.parse("2026-12-26T18:00:00Z"), "Porto", "Benfica", 30, 27, "2026", 0]]);
});
