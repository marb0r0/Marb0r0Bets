// Explainability and counterfactual audit engine:
// identifies positive/negative contributors, market influence, top driver by weight,
// and what-if probability perturbations to detect fragile spurious edges.
// Pure browser + Node 22 TypeScript module.

export interface FeatureContribution {
  key: string;
  label: string;
  /** Signed contribution in logit / probability percentage points (positive supports pick) */
  deltaPp: number;
  /** Relative importance weight (0..1 or raw positive weight) */
  weight: number;
  /** Optional perturbation delta used in linear counterfactual fallback */
  perturbDeltaPp?: number;
  category?: "form" | "xg" | "absences" | "tactics" | "market" | "fatigue" | "context" | "other";
}

export interface CounterfactualScenario {
  variable: string;
  label: string;
  direction: "worse" | "better";
  originalProb: number;
  perturbedProb: number;
  deltaPp: number;
  originalEv: number | null;
  perturbedEv: number | null;
  flipsAction: boolean;
}

export interface CounterfactualAuditReport {
  baseProb: number;
  marketFairProb: number | null;
  marketInfluencePp: number;
  positiveFactors: FeatureContribution[];
  negativeFactors: FeatureContribution[];
  dominantDriver: FeatureContribution | null;
  counterfactuals: CounterfactualScenario[];
  anySmallPerturbationFlipsAction: boolean;
  fragilityScore: number; // 0..100
  summary: string;
}

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.max(0.001, Math.min(0.999, p));
}

export function buildCounterfactualAudit(input: {
  baseProb: number;
  marketFairProb?: number | null;
  offeredOdds?: number | null;
  minActionEv?: number;
  features: FeatureContribution[];
  /** Optional exact model perturbation callback: returns new probability for a feature shift */
  customCounterfactuals?: Array<{
    variable: string;
    label: string;
    direction: "worse" | "better";
    perturbedProb: number;
  }>;
}): CounterfactualAuditReport {
  const baseProb = clampProb(input.baseProb);
  const marketFairProb =
    typeof input.marketFairProb === "number" && Number.isFinite(input.marketFairProb)
      ? clampProb(input.marketFairProb)
      : null;
  const odds =
    typeof input.offeredOdds === "number" && Number.isFinite(input.offeredOdds) && input.offeredOdds > 1
      ? input.offeredOdds
      : null;
  const minActionEv = input.minActionEv ?? 0.02;

  const features = (input.features ?? []).filter((f) => Number.isFinite(f.deltaPp) && Number.isFinite(f.weight));

  const positiveFactors = features
    .filter((f) => f.deltaPp > 0)
    .sort((a, b) => b.deltaPp - a.deltaPp);
  const negativeFactors = features
    .filter((f) => f.deltaPp < 0)
    .sort((a, b) => a.deltaPp - b.deltaPp);

  const marketFeature = features.find((f) => f.category === "market");
  const marketInfluencePp = marketFeature
    ? round(marketFeature.deltaPp, 2)
    : marketFairProb !== null
      ? round((baseProb - marketFairProb) * 100, 2)
      : 0;

  const dominantDriver =
    features.length > 0
      ? [...features].sort((a, b) => Math.abs(b.deltaPp) * Math.max(0.1, b.weight) - Math.abs(a.deltaPp) * Math.max(0.1, a.weight))[0]
      : null;

  const originalEv = odds !== null ? baseProb * odds - 1 : null;
  const originallyActionable = originalEv !== null ? originalEv >= minActionEv : baseProb >= 0.55;

  const counterfactuals: CounterfactualScenario[] = [];

  if (input.customCounterfactuals && input.customCounterfactuals.length > 0) {
    for (const cc of input.customCounterfactuals) {
      const pProb = clampProb(cc.perturbedProb);
      const pEv = odds !== null ? pProb * odds - 1 : null;
      const nowActionable = pEv !== null ? pEv >= minActionEv : pProb >= 0.55;
      counterfactuals.push({
        variable: cc.variable,
        label: cc.label,
        direction: cc.direction,
        originalProb: round(baseProb),
        perturbedProb: round(pProb),
        deltaPp: round((pProb - baseProb) * 100, 2),
        originalEv: originalEv !== null ? round(originalEv) : null,
        perturbedEv: pEv !== null ? round(pEv) : null,
        flipsAction: nowActionable !== originallyActionable,
      });
    }
  } else {
    // Generate automatic counterfactual perturbations for the top positive drivers (removing 50% of their boost)
    const topPos = positiveFactors.slice(0, 4);
    for (const f of topPos) {
      const dropPp = f.perturbDeltaPp !== undefined ? -Math.abs(f.perturbDeltaPp) : -Math.max(1.5, Math.abs(f.deltaPp) * 0.5);
      const pProb = clampProb(baseProb + dropPp / 100);
      const pEv = odds !== null ? pProb * odds - 1 : null;
      const nowActionable = pEv !== null ? pEv >= minActionEv : pProb >= 0.55;
      counterfactuals.push({
        variable: f.key,
        label: `Se "${f.label}" recuar ${Math.abs(dropPp).toFixed(1)} pp`,
        direction: "worse",
        originalProb: round(baseProb),
        perturbedProb: round(pProb),
        deltaPp: round((pProb - baseProb) * 100, 2),
        originalEv: originalEv !== null ? round(originalEv) : null,
        perturbedEv: pEv !== null ? round(pEv) : null,
        flipsAction: nowActionable !== originallyActionable,
      });
    }
  }

  const flips = counterfactuals.filter((c) => c.flipsAction && c.direction === "worse");
  const anySmallPerturbationFlipsAction = flips.some((c) => Math.abs(c.deltaPp) <= 5.0);

  let fragilityScore = 0;
  if (flips.length > 0) fragilityScore += 30 + flips.length * 15;
  if (anySmallPerturbationFlipsAction) fragilityScore += 25;
  if (dominantDriver && positiveFactors.length > 0) {
    const totalPos = positiveFactors.reduce((s, f) => s + f.deltaPp, 0);
    if (totalPos > 0 && dominantDriver.deltaPp / totalPos > 0.65) {
      fragilityScore += 20;
    }
  }
  fragilityScore = Math.max(0, Math.min(100, Math.round(fragilityScore)));

  const summary = dominantDriver
    ? `Motor principal: ${dominantDriver.label} (${dominantDriver.deltaPp >= 0 ? "+" : ""}${dominantDriver.deltaPp.toFixed(1)} pp). ${
        anySmallPerturbationFlipsAction
          ? "Atenção: pequena alteração de uma variável anula a recomendação."
          : "Recomendação mantém-se estável perante pequenas perturbações."
      }`
    : "Sem fatores de explicabilidade suficientes.";

  return {
    baseProb: round(baseProb),
    marketFairProb: marketFairProb !== null ? round(marketFairProb) : null,
    marketInfluencePp,
    positiveFactors,
    negativeFactors,
    dominantDriver,
    counterfactuals,
    anySmallPerturbationFlipsAction,
    fragilityScore,
    summary,
  };
}
