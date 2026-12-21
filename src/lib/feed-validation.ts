// Pure feed boundary validation, freshness grading, schema drift detection,
// and unavailable-vs-zero numeric semantics.

export type FeedErrorKind =
  | "network"
  | "quota"
  | "timeout"
  | "invalid_json"
  | "empty_feed"
  | "schema_drift"
  | "unknown";

export type FreshnessLevel = "live" | "fresh" | "stale" | "expired" | "unavailable";

export interface FreshnessResult {
  level: FreshnessLevel;
  ageSec: number | null;
  label: string;
  isUsableForLiveSignal: boolean;
}

export type StatValue =
  | { kind: "value"; value: number }
  | { kind: "unavailable"; reason: string };

/** Explicitly separates unavailable statistics from real numeric zero. */
export function parseStatValue(raw: unknown, unavailableReason = "Sem dado do fornecedor"): StatValue {
  if (raw === null || raw === undefined || raw === "" || raw === "-" || raw === "N/A") {
    return { kind: "unavailable", reason: unavailableReason };
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).replace("%", "").trim());
  if (!Number.isFinite(num)) {
    return { kind: "unavailable", reason: "Valor não numérico" };
  }
  return { kind: "value", value: num };
}

export function classifyFeedError(input: {
  status?: number | null;
  isTimeout?: boolean;
  isInvalidJson?: boolean;
  isEmpty?: boolean;
  hasSchemaDrift?: boolean;
  message?: string;
}): FeedErrorKind {
  if (input.isTimeout) return "timeout";
  if (input.hasSchemaDrift) return "schema_drift";
  if (input.isInvalidJson) return "invalid_json";
  if (input.isEmpty) return "empty_feed";
  if (input.status === 429 || input.status === 403 || /quota|rate.?limit/i.test(input.message ?? "")) {
    return "quota";
  }
  if (input.status === 0 || (input.status !== undefined && input.status !== null && input.status >= 500)) {
    return "network";
  }
  return "unknown";
}

export function evaluateFeedFreshness(
  cachedAt: string | number | null | undefined,
  options?: { phase?: "pre" | "in" | "post"; maxLiveAgeSec?: number; maxPreAgeSec?: number; nowMs?: number }
): FreshnessResult {
  if (cachedAt === null || cachedAt === undefined) {
    return {
      level: "unavailable",
      ageSec: null,
      label: "Indisponível",
      isUsableForLiveSignal: false,
    };
  }
  const ts = typeof cachedAt === "number" ? cachedAt : Date.parse(cachedAt);
  if (!Number.isFinite(ts)) {
    return {
      level: "unavailable",
      ageSec: null,
      label: "Timestamp inválido",
      isUsableForLiveSignal: false,
    };
  }
  const nowMs = options?.nowMs ?? Date.now();
  const ageSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  const phase = options?.phase ?? "pre";
  const maxLiveAgeSec = options?.maxLiveAgeSec ?? 60;
  const maxPreAgeSec = options?.maxPreAgeSec ?? 600;

  if (phase === "in") {
    if (ageSec <= maxLiveAgeSec) {
      return {
        level: "live",
        ageSec,
        label: `Live (${ageSec}s)`,
        isUsableForLiveSignal: true,
      };
    }
    if (ageSec <= maxLiveAgeSec * 4) {
      return {
        level: "stale",
        ageSec,
        label: `Atrasado (${ageSec}s)`,
        isUsableForLiveSignal: false,
      };
    }
    return {
      level: "expired",
      ageSec,
      label: `Expirado (${ageSec}s)`,
      isUsableForLiveSignal: false,
    };
  }

  if (ageSec <= maxPreAgeSec) {
    return {
      level: "fresh",
      ageSec,
      label: ageSec < 60 ? `Atual (${ageSec}s)` : `Atual (${Math.floor(ageSec / 60)}m)`,
      isUsableForLiveSignal: phase === "pre",
    };
  }
  if (ageSec <= maxPreAgeSec * 6) {
    return {
      level: "stale",
      ageSec,
      label: `Atrasado (${Math.floor(ageSec / 60)}m)`,
      isUsableForLiveSignal: false,
    };
  }
  return {
    level: "expired",
    ageSec,
    label: `Expirado (${Math.floor(ageSec / 60)}m)`,
    isUsableForLiveSignal: false,
  };
}

export interface BoundaryMatchValidation {
  ok: boolean;
  errors: string[];
  canSettle: boolean;
}

/** Rejects negative scores, malformed IDs/timestamps, and contradictory states before settlement. */
export function validateMatchBoundary(match: {
  id?: string | null;
  phase?: string | null;
  kickoff?: string | null;
  homeScore?: number | null;
  awayScore?: number | null;
  minute?: number | null;
}): BoundaryMatchValidation {
  const errors: string[] = [];
  if (!match.id || typeof match.id !== "string" || !match.id.trim()) {
    errors.push("ID de encontro inválido.");
  }
  if (match.phase && !["pre", "in", "post"].includes(match.phase)) {
    errors.push(`Fase desconhecida: ${match.phase}.`);
  }
  if (match.kickoff) {
    const ko = Date.parse(match.kickoff);
    if (!Number.isFinite(ko)) errors.push("Timestamp de início inválido.");
  }
  const hasHome = match.homeScore !== null && match.homeScore !== undefined;
  const hasAway = match.awayScore !== null && match.awayScore !== undefined;
  if (hasHome && (!Number.isInteger(match.homeScore) || (match.homeScore as number) < 0)) {
    errors.push("Placar da casa negativo ou não inteiro.");
  }
  if (hasAway && (!Number.isInteger(match.awayScore) || (match.awayScore as number) < 0)) {
    errors.push("Placar visitante negativo ou não inteiro.");
  }
  if (match.phase === "pre" && ((hasHome && (match.homeScore as number) > 0) || (hasAway && (match.awayScore as number) > 0))) {
    errors.push("Estado contraditório: encontro pré-jogo com golos registados.");
  }
  if (match.phase === "post" && (!hasHome || !hasAway)) {
    errors.push("Encontro terminado sem placar completo.");
  }
  if (typeof match.minute === "number" && (!Number.isFinite(match.minute) || match.minute < 0 || match.minute > 150)) {
    errors.push("Minuto live fora do intervalo permitido (0–150).");
  }
  const canSettle = errors.length === 0 && match.phase === "post" && hasHome && hasAway;
  return { ok: errors.length === 0, errors, canSettle };
}

/** Lightweight schema drift detector for external provider payloads. */
export function detectSchemaDrift(
  payload: unknown,
  requiredTopLevelKeys: string[]
): { drifted: boolean; missingKeys: string[]; reason: string | null } {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { drifted: true, missingKeys: requiredTopLevelKeys, reason: "Payload não é um objeto JSON válido." };
  }
  const record = payload as Record<string, unknown>;
  const missingKeys = requiredTopLevelKeys.filter((k) => !(k in record));
  return {
    drifted: missingKeys.length > 0,
    missingKeys,
    reason: missingKeys.length > 0 ? `Chaves obrigatórias em falta: ${missingKeys.join(", ")}.` : null,
  };
}
