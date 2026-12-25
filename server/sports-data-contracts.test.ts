import test from "node:test";
import assert from "node:assert/strict";
import {
  validateCanonicalSportsEvent,
  validateOddsSnapshot,
  type CanonicalSportsEvent,
  type OddsSnapshot,
} from "./sports-data-contracts.ts";

const validEvent: CanonicalSportsEvent = {
  eventId: "11111111-1111-4111-8111-111111111111",
  sport: "football",
  scheduledAt: "2026-12-26T18:00:00Z",
  status: "scheduled",
  participants: [
    { participantId: "22222222-2222-4222-8222-222222222222", role: "home", position: 0 },
    { participantId: "33333333-3333-4333-8333-333333333333", role: "away", position: 1 },
  ],
  sources: [{ provider: "espn", providerEntityId: "401234567" }],
  metadata: {},
};

test("canonical event contract accepts a valid provider-neutral event", () => {
  assert.deepEqual(validateCanonicalSportsEvent(validEvent), { ok: true });
});

test("canonical event contract rejects missing identity, invalid sport and timezone-less dates", () => {
  const result = validateCanonicalSportsEvent({
    ...validEvent,
    eventId: "not-a-uuid",
    sport: "made-up-sport",
    scheduledAt: "2026-12-26T18:00:00",
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes("eventId must be a UUID"));
    assert.ok(result.errors.includes("sport is not supported"));
    assert.ok(result.errors.includes("scheduledAt must be an ISO-8601 instant with timezone"));
  }
});

test("canonical event contract rejects malformed participants and missing provider provenance", () => {
  const result = validateCanonicalSportsEvent({
    ...validEvent,
    participants: [{ participantId: "bad", role: " " }],
    sources: [{ provider: "espn", providerEntityId: "" }],
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.some((error) => error.includes("participants[0]")));
    assert.ok(result.errors.includes("sources must be an array of valid provider references"));
  }
});

const validOdds: OddsSnapshot = {
  oddsSnapshotId: "44444444-4444-4444-8444-444444444444",
  eventId: validEvent.eventId,
  provider: "odds-api",
  bookmaker: "example-book",
  marketKey: "match-winner",
  selectionKey: "home",
  decimalOdds: 2.15,
  capturedAt: "2026-12-26T17:45:00Z",
  isLive: false,
};

test("odds snapshot contract accepts valid decimal odds and timestamp", () => {
  assert.deepEqual(validateOddsSnapshot(validOdds), { ok: true });
});

test("odds snapshot contract rejects invalid prices and missing timestamps", () => {
  const result = validateOddsSnapshot({ ...validOdds, decimalOdds: 1, capturedAt: "yesterday" });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.errors.includes("decimalOdds must be a finite number greater than 1"));
    assert.ok(result.errors.includes("capturedAt must be an ISO-8601 instant with timezone"));
  }
});
