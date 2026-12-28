import assert from "node:assert/strict";
import test from "node:test";
import { footballLive, liveNow } from "./jogos-ao-vivo.ts";
import type { MatchView } from "./football.ts";
import { tidyName } from "./nome-equipa.ts";

test("arranja maiúsculas com acento a meio do nome e deixa o resto como está", () => {
  assert.deepEqual(["Chalon/SaÔne", "São Paulo", "KK Zadar", "Élan Béarnais"].map(tidyName), ["Chalon/Saône", "São Paulo", "KK Zadar", "Élan Béarnais"]);
});
test("ao vivo: a Liga Portugal vem antes das ligas menos seguidas", () => {
  const game = (id: string, leagueId: string, league: string) => ({ id, leagueId, league, home: "A", away: "B", kickoff: "2026-12-28T18:00:00Z", phase: "in", detail: "5'", homeScore: 0, awayScore: 0 }) as unknown as MatchView;
  const live = liveNow([game("1", "egy.1", "Liga do Egito"), game("2", "eng.1", "Premier League"), game("3", "por.1", "Liga Portugal")], [], Date.parse("2026-12-28T18:10:00Z")).live;
  assert.deepEqual(live.map((g) => g.id), ["3", "2", "1"]);
  assert.equal(footballLive(game("1", "egy.1", "x")).ligaId, "egy.1");
});
