

export const CALIBRATION_CHART_MARGIN = { top: 10, right: 16, left: -12, bottom: 0 };

export const CALIBRATION_Y_DOMAIN: [number, number] = [0, 100];

export const CALIBRATION_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  borderRadius: 8,
  color: "var(--text)",
  fontSize: 12,
};

export const CALIBRATION_DOT = { r: 4 };

export const EVOLUTION_CHART_MARGIN = { top: 8, right: 12, left: -14, bottom: 2 };

export const EVOLUTION_HIT_DOMAIN: [number, number] = [0, 100];

export const EVOLUTION_BRIER_DOMAIN: [number, number] = [0, 0.45];

export const EVOLUTION_TOOLTIP_STYLE = {
  background: "var(--surface-raised)",
  border: "1px solid var(--line-strong)",
  color: "var(--text)",
  borderRadius: "8px",
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums" as const,
};

export const EVOLUTION_DOT = { r: 3 };

export const EVOLUTION_ACTIVE_DOT = { r: 5 };

export const formatEvolutionHitTick = (v: unknown) => `${v}%`;

export const formatEvolutionBrierTick = (v: unknown) => Number(v).toFixed(2);

export const formatEvolutionTooltip = (value: unknown, name: unknown): [string, string] => {
  const label = String(name ?? "");
  if (label === "Acerto") return [`${Number(value).toFixed(1)}%`, label];
  return [Number(value).toFixed(4), label];
};

export type CalibSubTab = "overview" | "leagues" | "health" | "live";
