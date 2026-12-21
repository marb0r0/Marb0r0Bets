// Internal feature flag registry (zero external services, safe defaults).
// Multi-sport stays strictly LOCKED by default until walk-forward proof meets P0 criteria.

export type FeatureFlagKey =
  | "multiSportUnlock"
  | "strictEntryGate"
  | "observationModeBanner"
  | "degradedFamilyKillSwitch"
  | "privacyMaskValues"
  | "experimentalPanels"
  | "compactMatchCards";

export interface FeatureFlagMeta {
  key: FeatureFlagKey;
  label: string;
  description: string;
  defaultValue: boolean;
  locked?: boolean;
}

export const FEATURE_FLAGS_META: Record<FeatureFlagKey, FeatureFlagMeta> = {
  multiSportUnlock: {
    key: "multiSportUnlock",
    label: "Desbloqueio multi-desporto",
    description: "Bloqueado por segurança até validação walk-forward com n≥100 e superioridade ao mercado.",
    defaultValue: false,
    locked: true,
  },
  strictEntryGate: {
    key: "strictEntryGate",
    label: "Gate único rigoroso",
    description: "Exige ≥30 jogos na liga, edge ≥3 pp, EV ≥2% e odd >1,40 para aceitar recomendações.",
    defaultValue: true,
  },
  observationModeBanner: {
    key: "observationModeBanner",
    label: "Aviso de modo só observação",
    description: "Mostra abstenção explícita quando amostra ou CLV rolling 30d são insuficientes.",
    defaultValue: true,
  },
  degradedFamilyKillSwitch: {
    key: "degradedFamilyKillSwitch",
    label: "Desativar famílias degradadas",
    description: "Suspende automaticamente contribuições de famílias de agentes com degradação confirmada.",
    defaultValue: true,
  },
  privacyMaskValues: {
    key: "privacyMaskValues",
    label: "Ocultar valores monetários",
    description: "Mascara valores de banca e P&L em ecrãs partilhados.",
    defaultValue: false,
  },
  experimentalPanels: {
    key: "experimentalPanels",
    label: "Painéis experimentais",
    description: "Ativa visualizações em fase de validação sem afetar decisões de stake.",
    defaultValue: false,
  },
  compactMatchCards: {
    key: "compactMatchCards",
    label: "Cards compactos",
    description: "Alterna a densidade dos cards de jogo entre modo confortável e compacto.",
    defaultValue: false,
  },
};

export type FeatureFlagState = Record<FeatureFlagKey, boolean>;

export const FEATURE_FLAGS_STORAGE_KEY = "marb0ro-bets:feature-flags:v1";

export function getDefaultFeatureFlags(): FeatureFlagState {
  return {
    multiSportUnlock: FEATURE_FLAGS_META.multiSportUnlock.defaultValue,
    strictEntryGate: FEATURE_FLAGS_META.strictEntryGate.defaultValue,
    observationModeBanner: FEATURE_FLAGS_META.observationModeBanner.defaultValue,
    degradedFamilyKillSwitch: FEATURE_FLAGS_META.degradedFamilyKillSwitch.defaultValue,
    privacyMaskValues: FEATURE_FLAGS_META.privacyMaskValues.defaultValue,
    experimentalPanels: FEATURE_FLAGS_META.experimentalPanels.defaultValue,
    compactMatchCards: FEATURE_FLAGS_META.compactMatchCards.defaultValue,
  };
}

export function resolveFeatureFlags(overrides?: Partial<FeatureFlagState> | null): FeatureFlagState {
  const base = getDefaultFeatureFlags();
  if (!overrides || typeof overrides !== "object") return base;
  for (const key of Object.keys(FEATURE_FLAGS_META) as FeatureFlagKey[]) {
    const meta = FEATURE_FLAGS_META[key];
    // Locked flags cannot be overridden via client preferences.
    if (meta.locked) {
      base[key] = meta.defaultValue;
      continue;
    }
    if (typeof overrides[key] === "boolean") {
      base[key] = overrides[key];
    }
  }
  return base;
}

export function loadFeatureFlags(storage?: Pick<Storage, "getItem"> | null): FeatureFlagState {
  if (!storage) return getDefaultFeatureFlags();
  try {
    const raw = storage.getItem(FEATURE_FLAGS_STORAGE_KEY);
    if (!raw) return getDefaultFeatureFlags();
    return resolveFeatureFlags(JSON.parse(raw) as Partial<FeatureFlagState>);
  } catch {
    return getDefaultFeatureFlags();
  }
}

export function saveFeatureFlags(
  storage: Pick<Storage, "setItem"> | null | undefined,
  next: Partial<FeatureFlagState>
): FeatureFlagState {
  const resolved = resolveFeatureFlags(next);
  if (storage) {
    try {
      storage.setItem(FEATURE_FLAGS_STORAGE_KEY, JSON.stringify(resolved));
    } catch {
      // ignore quota / private browsing errors
    }
  }
  return resolved;
}

export function formatMaybeMaskedCurrency(
  value: number,
  privacyMask: boolean,
  currency = "€"
): string {
  if (privacyMask) return `•••• ${currency}`;
  if (!Number.isFinite(value)) return `— ${currency}`;
  return `${value.toFixed(2)} ${currency}`;
}
