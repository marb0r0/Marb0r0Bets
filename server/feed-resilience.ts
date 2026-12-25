// Pure server-side feed resilience primitives: per-provider circuit breaker,
// exponential backoff with jitter, max data age tracking, and ops alert formatter.

export type FeedProviderId = "espn" | "sportsapi" | "ggscore";
export type CircuitState = "closed" | "open" | "half_open";

export interface CircuitBreakerConfig {
  failureThreshold: number;
  cooldownMs: number;
  maxCooldownMs: number;
  halfOpenSuccessThreshold: number;
}

export interface FeedProviderStats {
  provider: FeedProviderId;
  state: CircuitState;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  totalRequests: number;
  totalErrors: number;
  totalTimeouts: number;
  totalRateLimits: number;
  totalHits: number;
  totalStales: number;
  hitRate: number | null;
  lastErrorCode: string | null;
  lastErrorAt: string | null;
  lastSuccessAt: string | null;
  cooldownRemainingSec: number;
  maxDataAgeSec: number | null;
}

export interface OpsAlert {
  level: "warning" | "critical";
  code:
    | "collection_late" | "db_unreachable"
    | "prod_env_incomplete"
    | "feed_circuit_open"
    | "feed_rate_limited"
    | "feed_data_stale";
  provider?: FeedProviderId;
  message: string;
}

const DEFAULT_CONFIG: CircuitBreakerConfig = {
  failureThreshold: 5,
  cooldownMs: 30_000,
  maxCooldownMs: 10 * 60_000,
  halfOpenSuccessThreshold: 2,
};

interface InternalProviderState {
  state: CircuitState;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  openUntilMs: number;
  openCount: number;
  totalRequests: number;
  totalErrors: number;
  totalTimeouts: number;
  totalRateLimits: number;
  totalHits: number;
  totalStales: number;
  lastErrorCode: string | null;
  lastErrorAtMs: number | null;
  lastSuccessAtMs: number | null;
}

export function computeBackoffDelayMs(
  attempt: number,
  options?: { baseMs?: number; maxMs?: number; jitterRatio?: number; randomValue?: number }
): number {
  const baseMs = Math.max(100, options?.baseMs ?? 500);
  const maxMs = Math.max(baseMs, options?.maxMs ?? 30_000);
  const jitterRatio = Math.min(0.5, Math.max(0, options?.jitterRatio ?? 0.25));
  const rnd = options?.randomValue ?? Math.random();
  const safeRnd = Number.isFinite(rnd) ? Math.min(1, Math.max(0, rnd)) : 0.5;
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  const jitter = exp * jitterRatio * (safeRnd * 2 - 1);
  return Math.max(0, Math.round(exp + jitter));
}

export class FeedResilienceRegistry {
  private readonly config: CircuitBreakerConfig;
  private readonly providers = new Map<FeedProviderId, InternalProviderState>();

  constructor(config?: Partial<CircuitBreakerConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    for (const id of ["espn", "sportsapi", "ggscore"] as FeedProviderId[]) {
      this.providers.set(id, this.emptyState());
    }
  }

  private emptyState(): InternalProviderState {
    return {
      state: "closed",
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      openUntilMs: 0,
      openCount: 0,
      totalRequests: 0,
      totalErrors: 0,
      totalTimeouts: 0,
      totalRateLimits: 0,
      totalHits: 0,
      totalStales: 0,
      lastErrorCode: null,
      lastErrorAtMs: null,
      lastSuccessAtMs: null,
    };
  }

  private getState(provider: FeedProviderId): InternalProviderState {
    let st = this.providers.get(provider);
    if (!st) {
      st = this.emptyState();
      this.providers.set(provider, st);
    }
    return st;
  }

  canRequest(provider: FeedProviderId, nowMs = Date.now()): boolean {
    const st = this.getState(provider);
    if (st.state === "closed" || st.state === "half_open") return true;
    if (nowMs >= st.openUntilMs) {
      st.state = "half_open";
      st.consecutiveSuccesses = 0;
      return true;
    }
    return false;
  }

  recordCacheHit(provider: FeedProviderId): void {
    const st = this.getState(provider);
    st.totalRequests += 1;
    st.totalHits += 1;
  }

  recordStaleServed(provider: FeedProviderId): void {
    const st = this.getState(provider);
    st.totalRequests += 1;
    st.totalStales += 1;
  }

  recordSuccess(provider: FeedProviderId, nowMs = Date.now()): void {
    const st = this.getState(provider);
    st.totalRequests += 1;
    st.lastSuccessAtMs = nowMs;
    st.consecutiveFailures = 0;
    if (st.state === "half_open") {
      st.consecutiveSuccesses += 1;
      if (st.consecutiveSuccesses >= this.config.halfOpenSuccessThreshold) {
        st.state = "closed";
        st.openCount = 0;
        st.openUntilMs = 0;
        st.consecutiveSuccesses = 0;
      }
    } else {
      st.state = "closed";
      st.openCount = 0;
    }
  }

  recordFailure(
    provider: FeedProviderId,
    reason: { code: string; isTimeout?: boolean; isRateLimit?: boolean; retryAfterMs?: number },
    nowMs = Date.now()
  ): void {
    const st = this.getState(provider);
    st.totalRequests += 1;
    st.totalErrors += 1;
    if (reason.isTimeout) st.totalTimeouts += 1;
    if (reason.isRateLimit) st.totalRateLimits += 1;
    st.lastErrorCode = reason.code;
    st.lastErrorAtMs = nowMs;
    st.consecutiveFailures += 1;
    st.consecutiveSuccesses = 0;

    const shouldTripOpen =
      st.state === "half_open" ||
      Boolean(reason.isRateLimit) ||
      st.consecutiveFailures >= this.config.failureThreshold;

    if (shouldTripOpen) {
      st.state = "open";
      st.openCount += 1;
      const baseCooldown = reason.retryAfterMs
        ? Math.max(this.config.cooldownMs, reason.retryAfterMs)
        : Math.min(this.config.maxCooldownMs, this.config.cooldownMs * Math.pow(2, st.openCount - 1));
      st.openUntilMs = nowMs + Math.min(this.config.maxCooldownMs, baseCooldown);
    }
  }

  getSnapshot(
    provider: FeedProviderId,
    options?: { nowMs?: number; maxDataAgeSec?: number | null }
  ): FeedProviderStats {
    const nowMs = options?.nowMs ?? Date.now();
    const st = this.getState(provider);
    const effectiveState: CircuitState =
      st.state === "open" && nowMs >= st.openUntilMs ? "half_open" : st.state;
    const cooldownRemainingSec =
      effectiveState === "open" ? Math.max(0, Math.ceil((st.openUntilMs - nowMs) / 1000)) : 0;
    const hitDenominator = st.totalHits + st.totalStales + Math.max(0, st.totalRequests - st.totalHits - st.totalStales);
    return {
      provider,
      state: effectiveState,
      consecutiveFailures: st.consecutiveFailures,
      consecutiveSuccesses: st.consecutiveSuccesses,
      totalRequests: st.totalRequests,
      totalErrors: st.totalErrors,
      totalTimeouts: st.totalTimeouts,
      totalRateLimits: st.totalRateLimits,
      totalHits: st.totalHits,
      totalStales: st.totalStales,
      hitRate: hitDenominator > 0 ? Number((st.totalHits / hitDenominator).toFixed(4)) : null,
      lastErrorCode: st.lastErrorCode,
      lastErrorAt: st.lastErrorAtMs !== null ? new Date(st.lastErrorAtMs).toISOString() : null,
      lastSuccessAt: st.lastSuccessAtMs !== null ? new Date(st.lastSuccessAtMs).toISOString() : null,
      cooldownRemainingSec,
      maxDataAgeSec: options?.maxDataAgeSec ?? null,
    };
  }

  getAllSnapshots(
    nowMs = Date.now(),
    maxDataAgeByProvider?: Partial<Record<FeedProviderId, number | null>>
  ): Record<FeedProviderId, FeedProviderStats> {
    return {
      espn: this.getSnapshot("espn", { nowMs, maxDataAgeSec: maxDataAgeByProvider?.espn ?? null }),
      sportsapi: this.getSnapshot("sportsapi", { nowMs, maxDataAgeSec: maxDataAgeByProvider?.sportsapi ?? null }),
      ggscore: this.getSnapshot("ggscore", { nowMs, maxDataAgeSec: maxDataAgeByProvider?.ggscore ?? null }),
    };
  }

  reset(): void {
    for (const id of ["espn", "sportsapi", "ggscore"] as FeedProviderId[]) {
      this.providers.set(id, this.emptyState());
    }
  }
}

export const feedResilience = new FeedResilienceRegistry();

/** O GitHub salta horários nos repositórios gratuitos: até meio dia é normal. */
export const MAX_COLLECTION_HOURS = 12;
export function buildOpsAlerts(input: {
  dbOk: boolean;
  envEnvironment: string;
  productionReady: boolean;
  feeds: Record<FeedProviderId, FeedProviderStats>;
  staleThresholdSec?: number;
  /** Horas desde a última recolha; `null` se não se conseguiu ler. */
  collectionHours?: number | null;
}): OpsAlert[] {
  const alerts: OpsAlert[] = [];
  const staleThresholdSec = input.staleThresholdSec ?? 900;

  if (!input.dbOk) {
    alerts.push({
      level: "critical",
      code: "db_unreachable",
      message: "Base de dados Neon inacessível durante o health check profundo.",
    });
  }
  if (input.collectionHours === null || (input.collectionHours ?? 0) > MAX_COLLECTION_HOURS) {
    alerts.push({
      level: "warning",
      code: "collection_late",
      message: input.collectionHours === null ? "Não consegui ler os dados da recolha automática." : `A recolha automática não corre há ${Math.round(input.collectionHours!)} horas.`,
    });
  }
  if (input.envEnvironment === "production" && !input.productionReady) {
    alerts.push({
      level: "critical",
      code: "prod_env_incomplete",
      message: "Configuração obrigatória de produção incompleta.",
    });
  }
  for (const stats of Object.values(input.feeds)) {
    if (stats.state === "open") {
      alerts.push({
        level: stats.totalRateLimits > 0 ? "critical" : "warning",
        code: stats.totalRateLimits > 0 ? "feed_rate_limited" : "feed_circuit_open",
        provider: stats.provider,
        message: `Fornecedor ${stats.provider.toUpperCase()} com circuito aberto (${stats.cooldownRemainingSec}s de arrefecimento).`,
      });
    }
    if (stats.maxDataAgeSec !== null && stats.maxDataAgeSec > staleThresholdSec) {
      alerts.push({
        level: "warning",
        code: "feed_data_stale",
        provider: stats.provider,
        message: `Idade máxima da cache em ${stats.provider.toUpperCase()} atingiu ${stats.maxDataAgeSec}s.`,
      });
    }
  }
  return alerts;
}

export function formatOpsAlertsForTelegram(alerts: OpsAlert[]): string | null {
  if (!alerts.length) return null;
  const lines = ["[OPS] Alertas de estabilidade e feeds:"];
  for (const alert of alerts) {
    const tag = alert.level === "critical" ? "CRÍTICO" : "AVISO";
    lines.push(`• [${tag}] ${alert.message}`);
  }
  return lines.join("\n");
}
