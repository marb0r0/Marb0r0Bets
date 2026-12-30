import assert from "node:assert/strict";
import test from "node:test";
import { API_SPORTS_LIGADA } from "../src/lib/fontes.ts";
import { apiFootballKey } from "./env.ts";

test("com a fonte desligada a chave não se usa, e ligá-la chega para voltar", () => {
  const before = process.env.API_FOOTBALL_KEY;
  process.env.API_FOOTBALL_KEY = " chave ";
  try {
    assert.equal(apiFootballKey(false), "");
    assert.equal(apiFootballKey(true), "chave");
    assert.equal(apiFootballKey(), API_SPORTS_LIGADA ? "chave" : "");
  } finally { if (before === undefined) delete process.env.API_FOOTBALL_KEY; else process.env.API_FOOTBALL_KEY = before; }
});
