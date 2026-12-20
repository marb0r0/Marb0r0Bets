import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_AGENT_FAMILIES,
  createEmptyProAgentsState,
  normalizeProAgentsState,
  selectHighAccuracyLine,
  updateProAgentsHedge,
  wilsonLowerBound,
} from "./pro-agents.ts";

test("updateProAgentsHedge shifts weight toward better-calibrated agent families while staying bounded", () => {
  const state = createEmptyProAgentsState("2026-12-20T12:00:00Z");
  for (let i = 0; i < 12; i++) {
    updateProAgentsHedge(state, "GREEN", 0.65, {
      mercado: 0.85,
      forca_xg: 0.8,
      contexto: 0.25,
    });
  }
  const sum = ALL_AGENT_FAMILIES.reduce((s, f) => s + state.families[f].weight, 0);
  assert.ok(Math.abs(sum - 1) < 0.01);
  assert.ok(state.families.mercado.weight > state.families.contexto.weight);
  for (const fam of ALL_AGENT_FAMILIES) {
    assert.ok(state.families[fam].weight >= 0.05 && state.families[fam].weight <= 0.35);
  }
});

test("updateProAgentsHedge preserves configured weight bounds under prolonged feedback", () => {
  const state = createEmptyProAgentsState("2026-12-20T12:00:00Z");
  for (let i = 0; i < 2_000; i++) {
    const outcome = i % 2 === 0 ? "GREEN" : "RED";
    const predictsOutcome = outcome === "GREEN" ? 0.99 : 0.01;
    updateProAgentsHedge(state, outcome, 0.5, {
      mercado: predictsOutcome,
      forca_xg: 1 - predictsOutcome,
      dixon_coles: 1 - predictsOutcome,
      contexto: 1 - predictsOutcome,
      ao_vivo: 1 - predictsOutcome,
      disciplina: 1 - predictsOutcome,
      meta_aprendizagem: 1 - predictsOutcome,
    });
  }
  const sum = ALL_AGENT_FAMILIES.reduce((total, family) => total + state.families[family].weight, 0);
  assert.ok(Math.abs(sum - 1) < 0.001);
  for (const family of ALL_AGENT_FAMILIES) {
    assert.ok(state.families[family].weight >= 0.06);
    assert.ok(state.families[family].weight <= 0.3);
  }
});

test("normalizeProAgentsState restores normalized bounded weights from persisted data", () => {
  const raw = {
    families: Object.fromEntries(ALL_AGENT_FAMILIES.map((family) => [family, { weight: 0.3 }])),
  };
  const state = normalizeProAgentsState(raw, "2026-12-20T12:00:00Z");
  const sum = ALL_AGENT_FAMILIES.reduce((total, family) => total + state.families[family].weight, 0);
  assert.ok(Math.abs(sum - 1) < 0.001);
  for (const family of ALL_AGENT_FAMILIES) {
    assert.ok(state.families[family].weight >= 0.06);
    assert.ok(state.families[family].weight <= 0.3);
  }
});

test("wilsonLowerBound is conservative on small samples and converges on large samples", () => {
  assert.equal(wilsonLowerBound(0, 0), 0);
  const small = wilsonLowerBound(7, 10);
  const large = wilsonLowerBound(70, 100);
  assert.ok(small < 0.5);
  assert.ok(large > small);
  assert.ok(large > 0.6);
});

test("selectHighAccuracyLine escalates borderline 1X2 favorites to 1X/X2 targeting >=65% probability", () => {
  const strong = selectHighAccuracyLine({
    home: "Benfica",
    away: "Estoril",
    bestKey: "1",
    modelTriple: { home: 0.72, draw: 0.18, away: 0.1 },
    odds1x2: { home: 1.4, draw: 4.5, away: 8.0 },
    targetProb: 0.65,
  });
  assert.equal(strong.market, "1");
  assert.equal(strong.escalatedToProtected, false);
  assert.equal(strong.meetsTarget65, true);

  const borderline = selectHighAccuracyLine({
    home: "Braga",
    away: "Vitória",
    bestKey: "1",
    modelTriple: { home: 0.52, draw: 0.28, away: 0.2 },
    odds1x2: { home: 1.95, draw: 3.3, away: 4.2 },
    targetProb: 0.65,
  });
  assert.equal(borderline.market, "1X");
  assert.equal(borderline.escalatedToProtected, true);
  assert.ok(borderline.estimatedProb >= 0.79);
  assert.equal(borderline.meetsTarget65, true);
  assert.ok(borderline.estimatedOdd !== null && borderline.estimatedOdd > 1);
});
