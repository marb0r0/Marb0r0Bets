import assert from "node:assert/strict";
import test from "node:test";
import { addDays, dayOffset, monthWeeks, shiftMonth } from "./calendar-month.ts";
import type { MatchView } from "./football.ts";
import { footballTicker, orderTicker, otherSportsTicker } from "./ticker.ts";

test("o calendário não salta dias nas mudanças de hora nem nos fins de mês", () => {
  assert.equal(addDays("20270327", 1), "20270328");
  assert.equal(addDays("20270328", 1), "20270329");
  assert.equal(addDays("20261231", 1), "20270101");
  assert.equal(dayOffset("20271101", "20271030"), 2);
  assert.equal(shiftMonth("20270131", 1), "20270201");
  const december = monthWeeks("20261222");
  assert.equal(december[0][1], "20261201", "1 de dezembro de 2026 é terça");
  assert.equal(december.flat().filter(Boolean).length, 31);
  assert.equal(monthWeeks("20270201").length, 4, "fevereiro de 2027 começa à segunda e tem quatro semanas");
});

test("a barra mostra só os jogos de hoje em Portugal e põe os em direto primeiro", () => {
  const league = { sport: "basketball", espn: "basketball", slug: "nba", name: "NBA", period: "Q" } as const;
  const event = (id: string, date: string, state: string, period = 0, name = "STATUS") => ({
    id, date, status: { period, type: { state, name } },
    competitions: [{ competitors: [{ homeAway: "away", score: "96", team: { shortDisplayName: "76ers", logo: "https://a.espncdn.com/x.png" } }, { homeAway: "home", score: "107", team: { shortDisplayName: "Hornets", logo: "https://mau.example/x.png" } }] }],
  });
  const items = otherSportsTicker({ events: [
    event("fim", "2026-12-22T00:30Z", "post"), event("ontem", "2026-12-21T20:00Z", "post"), event("adiado", "2026-12-22T01:00Z", "post", 0, "STATUS_POSTPONED"),
    event("vivo", "2026-12-22T18:00Z", "in", 4), event("prol", "2026-12-22T17:00Z", "in", 5), event("logo", "2026-12-22T20:00Z", "pre"),
  ] }, league, "20261222", 0);
  assert.deepEqual(items.map((i) => [i.id, i.label]), [["fim", "Fim"], ["vivo", "Q4"], ["prol", "Prol."], ["logo", "20:00"]]);
  assert.deepEqual([items[0].home.score, items[0].away.score, items[0].home.logo], ["107", "96", null]);
  assert.equal(items[3].home.score, null);

  const match = (id: string, phase: string, kickoff: string, detail = "", score: number | null = 0) =>
    ({ id, phase, kickoff, detail, league: "Liga Portugal", leagueId: "por.1", home: "Braga", away: "Viseu", homeScore: score, awayScore: score }) as unknown as MatchView;
  const football = footballTicker([match("a", "pre", "2026-12-22T18:45Z"), match("b", "in", "2026-12-22T18:30Z", "HT"), match("c", "post", "2026-12-22T15:00Z", "Adiado", null)]);
  assert.deepEqual(football.map((i) => i.label), ["18:45", "Intervalo", "Adiado"]);
  assert.deepEqual(orderTicker([...items, ...football, football[0]]).map((i) => i.id), ["prol", "vivo", "b", "a", "logo", "c", "fim"]);
});
