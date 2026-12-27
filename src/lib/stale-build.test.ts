import assert from "node:assert/strict";
import test from "node:test";
import { isStaleBuildError, mayReload } from "./stale-build.ts";

test("reconhece ficheiros de uma versão antiga no Firefox, Chrome e Safari", () => {
  assert.ok(isStaleBuildError("error loading dynamically imported module: https://x/assets/MatchXRayModal-DcQwu6aY.js"));
  assert.ok(isStaleBuildError("Failed to fetch dynamically imported module: https://x/assets/a.js"));
  assert.ok(isStaleBuildError("Importing a module script failed."));
  assert.equal(isStaleBuildError("Cannot read properties of undefined (reading 'home')"), false);
});

test("a recarga automática não entra em ciclo", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  assert.equal(mayReload(storage, 1_000_000), true);
  assert.equal(mayReload(storage, 1_010_000), false);
  assert.equal(mayReload(storage, 1_070_000), true);
});

test("uma recarga automática volta à mesma página; abrir de novo começa em Hoje", async () => {
  const { herePlace, keepPlace, takePlace } = await import("./stale-build.ts"), kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  herePlace({ pagina: "As minhas apostas", separador: "scanner", desporto: "futebol", apostas: "performance", dia: -1, hoje: "20261227" });
  keepPlace(storage, 1000);
  assert.equal(takePlace(storage, "20261227", 5000)?.dia, -1);
  assert.equal(takePlace(storage, "20261227", 5000), null);
  keepPlace(storage, 1000);
  assert.equal(takePlace(storage, "20261228", 5000)?.dia, 0);
  keepPlace(storage, 1000);
  assert.equal(takePlace(storage, "20261227", 90_000), null);
});
