import test from "node:test";
import assert from "node:assert/strict";
import {
  brierTriple,
  logLossTriple,
  rpsTriple,
  logPool,
  fitBlendWeight,
  pairedBootstrapMeanDiff,
  sampleShrinkFactor,
  scoreForecasts,
  seededRandom,
  type ScoredForecast,
  type OutcomeIndex,
} from "./forecast-metrics.ts";

test("Brier, Log Loss e RPS de previsão perfeita e uniforme", () => {
  const perfect = { home: 1, draw: 0, away: 0 };
  assert.equal(brierTriple(perfect, 0), 0);
  assert.ok(logLossTriple(perfect, 0) < 1e-6);
  assert.equal(rpsTriple(perfect, 0), 0);
  const uniform = { home: 1 / 3, draw: 1 / 3, away: 1 / 3 };
  assert.ok(Math.abs(brierTriple(uniform, 1) - 2 / 3) < 1e-9);
  assert.ok(Math.abs(logLossTriple(uniform, 2) - Math.log(3)) < 1e-9);
});

test("RPS penaliza mais um erro distante do que um próximo", () => {
  const confidentHome = { home: 0.8, draw: 0.15, away: 0.05 };
  assert.ok(rpsTriple(confidentHome, 2) > rpsTriple(confidentHome, 1));
});

test("logPool com w=1 devolve o modelo e com w=0 o mercado", () => {
  const model = { home: 0.5, draw: 0.3, away: 0.2 };
  const market = { home: 0.4, draw: 0.3, away: 0.3 };
  const a = logPool(model, market, 1);
  const b = logPool(model, market, 0);
  assert.ok(Math.abs(a.home - 0.5) < 1e-9 && Math.abs(b.away - 0.3) < 1e-9);
  assert.throws(() => logPool(model, market, 1.5), RangeError);
});

test("scoreForecasts devolve null sem dados", () => {
  assert.equal(scoreForecasts([]), null);
});

test("fitBlendWeight favorece o mercado quando o modelo é ruído e o modelo quando é o verdadeiro", () => {
  const rand = seededRandom(7);
  const noisy: ScoredForecast[] = [];
  const informed: ScoredForecast[] = [];
  for (let i = 0; i < 600; i++) {
    const truth = { home: 0.2 + rand() * 0.5, draw: 0.25, away: 0 };
    truth.away = 1 - truth.home - truth.draw;
    const r = rand();
    const outcome: OutcomeIndex = r < truth.home ? 0 : r < truth.home + truth.draw ? 1 : 2;
    const wrong = { home: 0.8 - truth.home * 0.5, draw: 0.25, away: 0 };
    wrong.away = 1 - wrong.home - wrong.draw;
    noisy.push({ model: wrong, market: truth, outcome });
    informed.push({ model: truth, market: { home: 1 / 3, draw: 1 / 3, away: 1 / 3 }, outcome });
  }
  const a = fitBlendWeight(noisy)!;
  const b = fitBlendWeight(informed)!;
  assert.ok(a.weight <= 0.2, `peso do modelo ruidoso deveria ser baixo, foi ${a.weight}`);
  assert.ok(b.weight >= 0.8, `peso do modelo informado deveria ser alto, foi ${b.weight}`);
});

test("fitBlendWeight devolve null com amostra insuficiente", () => {
  assert.equal(fitBlendWeight([]), null);
});

test("pairedBootstrapMeanDiff é determinístico e inclui a média", () => {
  const diffs = Array.from({ length: 200 }, (_, i) => (i % 2 === 0 ? -0.02 : 0.01));
  const a = pairedBootstrapMeanDiff(diffs, { seed: 1 })!;
  const b = pairedBootstrapMeanDiff(diffs, { seed: 1 })!;
  assert.deepEqual(a, b);
  assert.ok(a.low <= a.mean && a.mean <= a.high);
  assert.equal(pairedBootstrapMeanDiff([1]), null);
});

test("sampleShrinkFactor limita entre 0 e 1", () => {
  assert.equal(sampleShrinkFactor(0), 0);
  assert.equal(sampleShrinkFactor(30, 60), 0.5);
  assert.equal(sampleShrinkFactor(500, 60), 1);
});
