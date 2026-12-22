import assert from "node:assert/strict";
import test from "node:test";
import { espnDateOf } from "./multi-sport-ledger.ts";
import { handicapTitle } from "./sport-card.ts";
import { settlePendingSportTips, sportTipOutcome } from "./sport-settle.ts";
import { addTipEntry, loadTipJournal } from "./tip-journal.ts";

const event = (homeScore: string | null, awayScore: string | null, phase = "post") => ({ id: "401", home: "Lakers", away: "Celtics", phase, homeScore, awayScore }) as never;
const result = (market: string, selection = "", home = "110", away = "104") => sportTipOutcome({ market, selection }, event(home, away));

test("vencedor, total e handicap das outras modalidades", () => {
  assert.equal(result("1"), "won");
  assert.equal(result("2"), "lost");
  assert.equal(result("Vencedor · Celtics"), "lost");
  assert.equal(result("Mais de 213.5"), "won");
  assert.equal(result("Menos de 214"), "void");
  assert.equal(result("Mais de 2,5 sets", "", "2", "0"), "lost");
  const handicap = (team: string, line: number) => result(`Handicap ${team}`, handicapTitle(team, line, "pontos"));
  assert.deepEqual([-5.5, -6, -6.5].map((line) => handicap("Lakers", line)), ["won", "void", "lost"]);
  assert.deepEqual([5.5, 6, 6.5, 0].map((line) => handicap("Celtics", line)), ["lost", "void", "won", "lost"]);
  assert.equal(result("Outra coisa"), null);
  assert.equal(sportTipOutcome({ market: "1", selection: "" }, event("50", "40", "in")), null);
  assert.equal(sportTipOutcome({ market: "1", selection: "" }, event(null, null)), null);
});

test("um jogo da madrugada procura-se no dia americano e a aposta fecha-se uma vez", async () => {
  assert.equal(espnDateOf("2026-12-23T00:30:00Z"), "2026-12-22");
  assert.equal(espnDateOf("2026-12-22T19:00:00Z"), "2026-12-22");
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
  addTipEntry(storage, { id: "tip:401:1", matchId: "401", match: "Lakers vs Celtics", league: "NBA", market: "1", selection: "Lakers", grade: "B", probability: 0.6, odds: 1.8, edge: 0, expectedValue: 0, stakePct: 0, reasons: [], cautions: [], capturedAt: "2026-12-22T20:00:00Z", kickoff: "2026-12-23T00:30:00Z" });
  const asked: string[] = [];
  const load = async (date: string) => { asked.push(date); return [event("110", "104")]; };
  const run = (now: string) => settlePendingSportTips(storage, new Set(["NBA"]), load, Date.parse(now));
  assert.equal(await run("2026-12-23T01:00:00Z"), 0);
  assert.equal(await run("2026-12-23T04:00:00Z"), 1);
  assert.equal(await run("2026-12-23T05:00:00Z"), 0);
  assert.deepEqual(asked, ["2026-12-22"]);
  assert.equal(loadTipJournal(storage)[0].outcome, "won");
});
