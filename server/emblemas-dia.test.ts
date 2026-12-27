import assert from "node:assert/strict";
import test from "node:test";
import { databaseState, forgetDatabaseState } from "./handlers/health.ts";
import { dayCrests } from "./handlers/casas.ts";
import type { Store } from "./memoria.ts";

test("emblemas do dia: vêm do jogo certo e só da fonte conhecida", async () => {
  const at = Date.parse("2026-12-27T15:00:00Z"), logo = "https://media.api-sports.io/football/teams/1.png";
  const store = { get: async () => [[1, at, "Al Khalidiyah", "Al Hidd", logo, "https://exemplo.pt/x.png"]], set: async () => undefined } as unknown as Store, find = await dayCrests("2026-12-27", store);
  assert.deepEqual(find("Al Khalidiyah", "Al-Hidd", at + 60_000), [logo, null]);
  assert.deepEqual(find("Al Khalidiyah", "Al-Hidd", at + 5 * 3_600_000), [null, null]);
});

test("base de dados: diz sempre porque não funciona, sem mostrar segredos", async () => {
  const before = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL; forgetDatabaseState();
  const state = await databaseState();
  assert.equal(JSON.stringify(state).includes("falta"), true, JSON.stringify(state));
  if (before !== undefined) process.env.DATABASE_URL = before;
  forgetDatabaseState();
});
