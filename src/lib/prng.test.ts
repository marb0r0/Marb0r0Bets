import test from "node:test";
import assert from "node:assert/strict";
import { generateUniqueId, hashSeed, mulberry32 } from "./prng.ts";

test("mulberry32 produces identical sequences for the same seed", () => {
  const r1 = mulberry32(hashSeed("marb0ro"));
  const r2 = mulberry32(hashSeed("marb0ro"));
  for (let i = 0; i < 20; i++) {
    const v1 = r1();
    const v2 = r2();
    assert.equal(v1, v2);
    assert.ok(v1 >= 0 && v1 < 1);
  }
});

test("generateUniqueId returns distinct non-empty IDs", () => {
  const ids = new Set(Array.from({ length: 50 }, () => generateUniqueId("bet")));
  assert.equal(ids.size, 50);
});
