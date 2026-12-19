import test from "node:test";
import assert from "node:assert/strict";
import {
  computeProviderCalibrationBias,
  estimateBonusProbabilityLayered,
  matchSlotMetadata,
  normalizeSlotName,
  slotMatchSimilarity,
  toSlotSlug,
  type ExternalSlotRecord,
} from "./slot-enrichment.ts";

test("Fase 1: normalizeSlotName and toSlotSlug strip punctuation, accents, and trademarks", () => {
  assert.equal(normalizeSlotName("  Gates of Olympus™  1000! "), "gates of olympus 1000");
  assert.equal(normalizeSlotName("Play’n GO — São João"), "playn go sao joao");
  assert.equal(toSlotSlug("Gates of Olympus™ 1000"), "gates-of-olympus-1000");
  assert.equal(toSlotSlug("Book of Dead"), "book-of-dead");
});

test("Fase 2: matchSlotMetadata finds exact matches and rejects misleading variants", () => {
  const catalog: ExternalSlotRecord[] = [
    { name: "Gates of Olympus Roulette Live Casino", provider: "Pragmatic Play", source: "slreport/slot-database (Hugging Face)" },
    { name: "Gates of Olympus 1000 Dice", provider: "Pragmatic Play", source: "slreport/slot-database (Hugging Face)" },
    { name: "Gates of Olympus 1000", provider: "Pragmatic Play", source: "slreport/slot-database (Hugging Face)" },
    { name: "Book of Dead", provider: "Play'n GO", source: "slreport/slot-database (Hugging Face)" },
  ];

  const exact = matchSlotMetadata("Gates of Olympus™ 1000", "Pragmatic Play", catalog);
  assert.equal(exact.matchType, "exact");
  assert.equal(exact.record?.name, "Gates of Olympus 1000");
  assert.equal(exact.confidence, 1);

  assert.ok(
    slotMatchSimilarity("Gates of Olympus 1000", "Gates of Olympus 1000") >
      slotMatchSimilarity("Gates of Olympus 1000", "Gates of Olympus 1000 Dice"),
  );

  const fuzzy = matchSlotMetadata("Book of Dead Slot", "Play'n GO", catalog);
  assert.equal(fuzzy.matchType, "fuzzy");
  assert.equal(fuzzy.record?.name, "Book of Dead");

  const miss = matchSlotMetadata("Completely Unknown Quantum Reels 999", null, catalog);
  assert.equal(miss.matchType, "none");
  assert.equal(miss.record, null);
});

test("Fase 3: estimateBonusProbabilityLayered applies volatility priors, metadata, and Bayesian updates", () => {
  const low = estimateBonusProbabilityLayered({ name: "Low Slot", volatility: "Low" });
  const med = estimateBonusProbabilityLayered({ name: "Med Slot", volatility: "Medium" });
  const high = estimateBonusProbabilityLayered({ name: "High Slot", volatility: "High" });
  const ext = estimateBonusProbabilityLayered({ name: "Ext Slot", volatility: "Extreme" });
  const fallback = estimateBonusProbabilityLayered({ name: "Unknown Slot" });

  assert.equal(low.um_em_n_spins, 120);
  assert.equal(med.um_em_n_spins, 180);
  assert.equal(high.um_em_n_spins, 250);
  assert.equal(ext.um_em_n_spins, 350);
  assert.equal(fallback.um_em_n_spins, 200);
  assert.equal(low.nivel_confianca, "Baixa");

  const enriched = estimateBonusProbabilityLayered({
    name: "Big Demo",
    volatility: "High",
    rtp: 96.5,
    hitFrequencyPct: 30,
    hasBonusBuy: true,
    maxWin: 20000,
    sourceLabel: "slreport/slot-database (Hugging Face)",
  });
  assert.equal(enriched.nivel_confianca, "Média");
  assert.ok(enriched.fatores.length >= 4);

  const bayesian = estimateBonusProbabilityLayered({
    name: "Tracked Slot",
    volatility: "High",
    empirical: { spins: 300, bonuses: 4 },
  });
  assert.equal(bayesian.nivel_confianca, "Alta");
  assert.ok(bayesian.probabilidade_bonus_estimada > high.probabilidade_bonus_estimada);
});

test("Fase 5: computeProviderCalibrationBias requires minimum sample and applies shrinkage", () => {
  const tooSmall = computeProviderCalibrationBias([
    { estimatedProbPerSpin: 1 / 200, spins: 50, bonuses: 2 },
  ]);
  assert.equal(tooSmall.eligible, false);
  assert.equal(tooSmall.multiplier, 1);

  const larger = computeProviderCalibrationBias([
    { estimatedProbPerSpin: 1 / 200, spins: 800, bonuses: 8 },
  ]);
  assert.equal(larger.eligible, true);
  assert.ok(larger.multiplier < 1 && larger.multiplier >= 0.7);
});
