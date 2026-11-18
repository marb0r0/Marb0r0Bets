import test from "node:test";
import assert from "node:assert/strict";
import { safeCsvCell, toSafeCsv } from "./csv.ts";

test("quotes cells and escapes embedded quotes", () => {
  assert.equal(safeCsvCell('Benfica "B"'), '"Benfica ""B"""');
});

test("neutralizes spreadsheet formula prefixes after whitespace", () => {
  for (const value of ["=1+1", "+SUM(A1:A2)", "-1+2", "@SUM(A1)", "  =cmd"]) {
    assert.equal(safeCsvCell(value).startsWith('"\''), true);
  }
});

test("keeps numeric cells numeric-looking and serializes UTF-8 CSV rows", () => {
  assert.equal(safeCsvCell(-1), '"-1"');
  assert.equal(toSafeCsv([["Jogo", "Odd"], ["Casa;Fora", 1.75]]), '\uFEFF"Jogo";"Odd"\r\n"Casa;Fora";"1.75"');
});
