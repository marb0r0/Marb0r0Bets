import test from "node:test";
import assert from "node:assert/strict";
import { collectLineAlerts, detectLineAlerts } from "./line-alerts.ts";

test("detectLineAlerts flags significant steam odds moves and ignores flat lines", () => {
  const flat = detectLineAlerts({
    matchId: "m1",
    match: "A vs B",
    openHomeOdds: 2.0,
    closeHomeOdds: 2.0,
    openDrawOdds: 3.4,
    closeDrawOdds: 3.4,
    openAwayOdds: 3.8,
    closeAwayOdds: 3.8,
  });
  assert.equal(flat.length, 0);

  const steam = detectLineAlerts({
    matchId: "m2",
    match: "C vs D",
    openHomeOdds: 2.5,
    closeHomeOdds: 1.9,
    openDrawOdds: 3.3,
    closeDrawOdds: 3.5,
    openAwayOdds: 2.9,
    closeAwayOdds: 4.1,
    tippedSide: "1",
    tippedOdds: 2.4,
  });
  assert.ok(steam.length >= 1);

  const batch = collectLineAlerts([
    {
      matchId: "m2",
      match: "C vs D",
      openHomeOdds: 2.5,
      closeHomeOdds: 1.9,
      openDrawOdds: 3.3,
      closeDrawOdds: 3.5,
      openAwayOdds: 2.9,
      closeAwayOdds: 4.1,
      tippedSide: "1",
      tippedOdds: 2.4,
    },
  ]);
  assert.equal(batch.length, steam.length);
});
