import test from "node:test";
import assert from "node:assert/strict";
import { matchApiFootballOdds, parseApiFootballOdds } from "./api-football.ts";

test("parses pre-match odds grouped by bookmaker", () => {
  const records = parseApiFootballOdds({
    response: [{
      fixture: { id: 123, date: "2026-12-20T19:00:00+00:00" },
      league: { name: "Primeira Liga" },
      teams: { home: { name: "FC Porto" }, away: { name: "Sporting CP" } },
      update: "2026-12-19T15:00:00+00:00",
      bookmakers: [{
        name: "Pinnacle",
        bets: [{
          name: "Match Winner",
          values: [
            { value: "Home", odd: "2.10" },
            { value: "Draw", odd: "3.40" },
            { value: "Away", odd: "3.60" },
          ],
        }],
      }],
    }],
  });
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].odds, { home: 2.1, draw: 3.4, away: 3.6 });
  assert.equal(records[0].bookmaker, "Pinnacle");
});

test("parses live odds where bets are returned directly in odds array", () => {
  const records = parseApiFootballOdds({
    response: [{
      fixture: { id: 456, date: "2026-12-20T20:00:00+00:00" },
      league: { name: "Premier League" },
      teams: { home: { name: "Arsenal" }, away: { name: "Chelsea" } },
      odds: [{
        name: "Match Winner",
        values: [
          { value: "Home", odd: "1.90" },
          { value: "Draw", odd: "3.50" },
          { value: "Away", odd: "4.20" },
        ],
      }],
    }],
  });
  assert.equal(records.length, 1);
  assert.deepEqual(records[0].odds, { home: 1.9, draw: 3.5, away: 4.2 });
});

test("matches API odds to app fixtures using team names and kickoff", () => {
  const [record] = parseApiFootballOdds({
    response: [{
      fixture: { id: 789, date: "2026-12-20T19:00:00+00:00" },
      league: { name: "Primeira Liga" },
      teams: { home: { name: "FC Porto" }, away: { name: "Sporting CP" } },
      bookmakers: [{
        name: "Bookmaker",
        bets: [{
          name: "1X2",
          values: [
            { value: "Home", odd: "2.0" },
            { value: "Draw", odd: "3.0" },
            { value: "Away", odd: "4.0" },
          ],
        }],
      }],
    }],
  });
  assert.ok(record);
  const match = matchApiFootballOdds({
    home: "Porto",
    away: "Sporting",
    kickoff: "2026-12-20T19:05:00+00:00",
  }, [record]);
  assert.equal(match?.fixtureId, "789");
});
