import assert from "node:assert/strict";
import test from "node:test";
import { liveOdds, liveTotal, preMatchPrices } from "./football.ts";

// Braga–Académico de Viseu, 22/12/2026, aos 27 minutos, tal como a ESPN publicou.
const side = (open: string, close: string, current: string) => ({ open: { odds: open }, close: { odds: close }, current: { odds: current } });
const braga = {
  moneyline: { home: side("-310", "-230", "-205"), draw: side("+390", "+380", "+280"), away: side("+700", "+550", "+650") },
  total: {
    over: { close: { line: "o3.5", odds: "+135" }, current: { line: "o2.5", odds: "+129" } },
    under: { close: { line: "u3.5", odds: "-180" }, current: { line: "u2.5", odds: "-187" } },
  },
};

test("com o jogo a decorrer, o ponto de partida é a odd de fecho e não a de abertura", () => {
  const before = preMatchPrices("braga-1", "in", braga);
  assert.equal(before?.odds?.home.toFixed(2), "1.43");
  assert.equal(before?.odds?.draw.toFixed(2), "4.80");
  assert.equal(before?.odds?.away.toFixed(2), "6.50");
  assert.equal(before?.total?.line, 3.5);
});

test("a odd ao vivo é a atual, nunca a de antes do jogo", () => {
  assert.equal(liveOdds(braga)?.home.toFixed(2), "1.49");
  assert.equal(liveTotal(braga.total)?.line, 2.5);
  const semAtual = { moneyline: { home: { close: { odds: "-230" } }, draw: { close: { odds: "+380" } }, away: { close: { odds: "+550" } } } };
  assert.equal(liveOdds(semAtual), null);
});

test("sem preço atual não se sabe se o fecho já mexeu: fica a abertura", () => {
  const { home, draw, away } = braga.moneyline;
  const semAtual = { moneyline: { home: { ...home, current: undefined }, draw: { ...draw, current: undefined }, away: { ...away, current: undefined } } };
  assert.equal(preMatchPrices("braga-2", "in", semAtual)?.odds?.home.toFixed(2), "1.32");
});
