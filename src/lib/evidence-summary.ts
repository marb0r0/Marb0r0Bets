// Pure browser + Node 22 statistical evidence layer:
// - CLV rolling 30-day summary with explicit "Modo só observação" rule
// - Walk-forward league/market performance breakdown with degraded suspension flags
// - In-app glossary definitions for transparent interpretation
// - Adapter for versioned audit exports (audit-export.ts)

import { summarizeClvCoverage, type ClvCoverageSummary } from "./closing-line.ts";
import type { DailyAgentPredictionRecord } from "./agent-learning.ts";
import type { PredictionAuditRecord } from "./prediction-audit.ts";

export interface GlossaryEntry {
  term: string;
  short: string;
  formula?: string;
  explanation: string;
}

export const METRIC_GLOSSARY: GlossaryEntry[] = [
  {
    term: "Edge",
    short: "Vantagem probabilística sobre o mercado justo.",
    formula: "Edge = P(modelo) − P(mercado sem margem)",
    explanation:
      "Positivo significa que o modelo atribui maior probabilidade ao desfecho do que as odds justas do mercado. Um edge extremo (≥20 pp) aciona bloqueio por suspeita de erro de dados ou sobreconfiança.",
  },
  {
    term: "EV (Valor Esperado)",
    short: "Retorno médio esperado por unidade apostada.",
    formula: "EV = P(modelo) × Odd − 1",
    explanation:
      "Um EV de +0,05 equivale a +5% esperado a longo prazo se a probabilidade estimada for calibrada. Sem calibração real, EV positivo pode ser ilusão estatística.",
  },
  {
    term: "CLV (Closing Line Value)",
    short: "Comparação entre a odd de entrada e a odd de fecho.",
    formula: "CLV = (Odd de entrada / Odd de fecho) − 1",
    explanation:
      "É o indicador mais fiável de vantagem real no médio prazo. O sistema distingue claramente «Sem linha de fecho» de «CLV 0,00%» e exige ≥95% de cobertura para validar o sinal.",
  },
  {
    term: "Brier Score",
    short: "Erro quadrático médio das probabilidades.",
    formula: "Brier = média((P − y)²)",
    explanation:
      "Quanto menor, melhor (0 é perfeito, 0,25 equivale a lançar uma moeda num evento 50/50). O modelo só supera o mercado quando obtém Brier inferior ao mercado sem margem fora da amostra.",
  },
  {
    term: "Log Loss",
    short: "Penalização logarítmica para probabilidades confiantes erradas.",
    formula: "LogLoss = −média(y·ln(P) + (1−y)·ln(1−P))",
    explanation:
      "Quanto menor, melhor. Penaliza severamente prever 90% num evento que falha, protegendo contra excesso de confiança.",
  },
  {
    term: "Margem (Overround)",
    short: "Comissão embutida pela casa nas odds.",
    formula: "Margem = Σ(1 / Oddᵢ) − 1",
    explanation:
      "Uma margem de 5% significa que a soma das probabilidades implícitas é 105%. O modelo remove a margem antes de comparar probabilidades justas.",
  },
  {
    term: "Critério de Kelly",
    short: "Dimensionamento de stake proporcional à vantagem.",
    formula: "f* = (b·p − q) / b",
    explanation:
      "Usado de forma fracionária e com teto rígido para reduzir risco de ruína quando existe erro de estimação nas probabilidades.",
  },
  {
    term: "Incerteza Epistemológica",
    short: "Incerteza por falta de informação ou amostra curta.",
    explanation:
      "Distinta da imprevisibilidade natural do jogo. Quando há poucos jogos, divergência forte entre modelos ou dados obsoletos, a recomendação é reduzida ou bloqueada.",
  },
  {
    term: "Modo Só Observação",
    short: "Regra de abstenção quando falta prova estatística.",
    explanation:
      "Ativado automaticamente sempre que a amostra dos últimos 30 dias é inferior a 30 jogos resolvidos, a cobertura de linha de fecho está abaixo de 95%, ou o CLV médio rolling é negativo.",
  },
];

export interface ClosingLineLookupItem {
  home?: number;
  draw?: number;
  away?: number;
  closingOdds?: number | { home: number; draw: number; away: number } | null;
  capturedAt?: string;
}

export interface WalkForwardSlice {
  key: string;
  league: string;
  market: string;
  settledCount: number;
  wins: number;
  losses: number;
  hitRate: number;
  hitRateCiLow: number;
  hitRateCiHigh: number;
  brier: number;
  logLoss: number;
  avgProb: number;
  suspended: boolean;
  suspendReason: string | null;
}

export interface EvidenceSnapshot {
  windowDays: number;
  totalRecords: number;
  settledInWindow: number;
  clvRolling: ClvCoverageSummary;
  observationMode: boolean;
  observationReasons: string[];
  overallBrier: number | null;
  overallLogLoss: number | null;
  overallHitRate: number | null;
  slices: WalkForwardSlice[];
  suspendedSlicesCount: number;
}

function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(0.995, Math.max(0.005, p));
}

function wilsonInterval95(wins: number, total: number): [number, number] {
  if (total <= 0) return [0, 0];
  const z = 1.95996;
  const p = wins / total;
  const denom = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)) / denom;
  return [
    Number(Math.max(0, center - margin).toFixed(4)),
    Number(Math.min(1, center + margin).toFixed(4)),
  ];
}

function extractClosingOddsForRecord(
  record: DailyAgentPredictionRecord,
  closingLines: Record<string, ClosingLineLookupItem>
): number | null {
  const entry = closingLines[record.matchId];
  if (!entry) return null;
  if (typeof entry.closingOdds === "number" && Number.isFinite(entry.closingOdds) && entry.closingOdds > 1) {
    return entry.closingOdds;
  }
  const source =
    entry.closingOdds && typeof entry.closingOdds === "object"
      ? entry.closingOdds
      : entry;
  const sel = `${record.selection || ""}`.trim().toLowerCase();
  const market = `${record.market || ""}`.trim().toLowerCase();
  if (market.includes("resultado") || market.includes("1x2") || market.includes("moneyline")) {
    if (sel === "1" || sel.startsWith("1 ")) return source.home ?? null;
    if (sel === "x" || sel.includes("empate") || sel.includes("draw")) return source.draw ?? null;
    if (sel === "2" || sel.startsWith("2 ")) return source.away ?? null;
  }
  return null;
}

export function buildEvidenceSnapshot(
  records: DailyAgentPredictionRecord[],
  closingLines: Record<string, ClosingLineLookupItem> = {},
  options?: { windowDays?: number; nowMs?: number; minSampleForLive?: number; minClvCoveragePct?: number }
): EvidenceSnapshot {
  const windowDays = options?.windowDays ?? 30;
  const nowMs = options?.nowMs ?? Date.now();
  const minSampleForLive = options?.minSampleForLive ?? 30;
  const minClvCoveragePct = options?.minClvCoveragePct ?? 95;
  const cutoffMs = nowMs - windowDays * 24 * 60 * 60_000;

  const safeRecords = Array.isArray(records) ? records : [];
  const inWindow = safeRecords.filter((r) => {
    const ts = Date.parse(r.capturedAt || r.kickoff || r.date);
    return Number.isFinite(ts) ? ts >= cutoffMs && ts <= nowMs + 86_400_000 : false;
  });

  const settledInWindow = inWindow.filter((r) => r.status === "won" || r.status === "lost");
  const clvInputs = settledInWindow.map((r) => ({
    entryOdds: typeof r.odds === "number" ? r.odds : null,
    closingOdds: extractClosingOddsForRecord(r, closingLines),
  }));
  const clvRolling = summarizeClvCoverage(clvInputs, minClvCoveragePct);

  const observationReasons: string[] = [];
  if (settledInWindow.length < minSampleForLive) {
    observationReasons.push(
      `Amostra insuficiente nos últimos ${windowDays}d (${settledInWindow.length}/${minSampleForLive} resolvidos).`
    );
  }
  if (settledInWindow.length > 0 && !clvRolling.meetsTarget) {
    observationReasons.push(
      `Cobertura de linha de fecho abaixo da meta (${clvRolling.coveragePct.toFixed(1)}% < ${minClvCoveragePct}%).`
    );
  }
  if (clvRolling.avgClv !== null && clvRolling.avgClv < 0) {
    observationReasons.push(
      `CLV médio rolling negativo (${(clvRolling.avgClv * 100).toFixed(2)}%).`
    );
  }

  let totalBrier = 0;
  let totalLogLoss = 0;
  let totalWins = 0;

  const grouped = new Map<
    string,
    { league: string; market: string; wins: number; losses: number; brierSum: number; logLossSum: number; probSum: number }
  >();

  for (const r of settledInWindow) {
    const p = clampProb(r.probability);
    const y = r.status === "won" ? 1 : 0;
    const brier = (p - y) * (p - y);
    const ll = -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    totalBrier += brier;
    totalLogLoss += ll;
    totalWins += y;

    const league = r.league || "Desconhecida";
    const market = r.market || "Outro";
    const key = `${league}::${market}`;
    const bucket = grouped.get(key) ?? {
      league,
      market,
      wins: 0,
      losses: 0,
      brierSum: 0,
      logLossSum: 0,
      probSum: 0,
    };
    if (y === 1) bucket.wins += 1;
    else bucket.losses += 1;
    bucket.brierSum += brier;
    bucket.logLossSum += ll;
    bucket.probSum += p;
    grouped.set(key, bucket);
  }

  const slices: WalkForwardSlice[] = [...grouped.entries()]
    .map(([key, b]) => {
      const settledCount = b.wins + b.losses;
      const hitRate = settledCount > 0 ? b.wins / settledCount : 0;
      const avgBrier = settledCount > 0 ? b.brierSum / settledCount : 0;
      const avgLogLoss = settledCount > 0 ? b.logLossSum / settledCount : 0;
      const avgProb = settledCount > 0 ? b.probSum / settledCount : 0;
      const [ciLow, ciHigh] = wilsonInterval95(b.wins, settledCount);
      let suspended = false;
      let suspendReason: string | null = null;
      if (settledCount >= 20 && avgBrier > 0.25) {
        suspended = true;
        suspendReason = `Brier degradado (${avgBrier.toFixed(3)} > 0,250 em n=${settledCount}).`;
      } else if (settledCount >= 20 && hitRate < 0.45 && avgProb >= 0.55) {
        suspended = true;
        suspendReason = `Desvio severo de calibração (${(hitRate * 100).toFixed(1)}% vs ${(avgProb * 100).toFixed(1)}% previsto).`;
      }
      return {
        key,
        league: b.league,
        market: b.market,
        settledCount,
        wins: b.wins,
        losses: b.losses,
        hitRate: Number(hitRate.toFixed(4)),
        hitRateCiLow: ciLow,
        hitRateCiHigh: ciHigh,
        brier: Number(avgBrier.toFixed(4)),
        logLoss: Number(avgLogLoss.toFixed(4)),
        avgProb: Number(avgProb.toFixed(4)),
        suspended,
        suspendReason,
      };
    })
    .sort((a, b) => b.settledCount - a.settledCount || b.brier - a.brier);

  const count = settledInWindow.length;
  return {
    windowDays,
    totalRecords: safeRecords.length,
    settledInWindow: count,
    clvRolling,
    observationMode: observationReasons.length > 0,
    observationReasons,
    overallBrier: count > 0 ? Number((totalBrier / count).toFixed(4)) : null,
    overallLogLoss: count > 0 ? Number((totalLogLoss / count).toFixed(4)) : null,
    overallHitRate: count > 0 ? Number((totalWins / count).toFixed(4)) : null,
    slices,
    suspendedSlicesCount: slices.filter((s) => s.suspended).length,
  };
}

/** Converts immutable DailyAgentPredictionRecord items to versioned PredictionAuditRecord for export. */
export function adaptDailyRecordsForAuditExport(
  records: DailyAgentPredictionRecord[],
  modelVersion = "marb0ro-v1"
): PredictionAuditRecord[] {
  return (Array.isArray(records) ? records : []).map((r) => {
    const parts = (r.match || "").split(" vs ");
    const home = (parts[0] || r.match || "").trim();
    const away = (parts[1] || "").trim();
    const p = clampProb(r.probability);
    const odds = typeof r.odds === "number" && Number.isFinite(r.odds) ? r.odds : 0;
    const fair = typeof r.fairMarketProb === "number" && Number.isFinite(r.fairMarketProb) ? r.fairMarketProb : null;
    const edge = fair !== null ? Number((p - fair).toFixed(4)) : null;
    const ev = odds > 1 ? Number((p * odds - 1).toFixed(4)) : null;
    const koMs = Date.parse(r.kickoff || "");
    const capMs = Date.parse(r.capturedAt || "");
    const antiLeakageOk = r.phase === "live" || !Number.isFinite(koMs) || !Number.isFinite(capMs) || capMs <= koMs;
    const isSettled = r.status === "won" || r.status === "lost" || r.status === "void";
    const y = r.status === "won" ? 1 : r.status === "lost" ? 0 : null;
    const brier = y !== null ? Number(((p - y) * (p - y)).toFixed(4)) : null;
    const ll = y !== null ? Number((-(y * Math.log(p) + (1 - y) * Math.log(1 - p))).toFixed(4)) : null;

    return {
      auditId: r.id,
      payloadHash: `${r.id}:${r.capturedAt}:${p.toFixed(4)}`,
      pickId: r.id,
      matchId: r.matchId,
      leagueId: r.leagueId || "",
      league: r.league || "",
      home,
      away,
      phase: r.phase === "live" ? "in" : "pre",
      market: r.market || "",
      selection: r.selection || "",
      odds,
      fairOddsProb: fair,
      modelProb: p,
      calibratedProb: p,
      edge,
      ev,
      historicalMatches: 0,
      innovationScore: null,
      emittedAt: r.capturedAt,
      kickoff: r.kickoff || null,
      antiLeakageOk,
      modelVersion,
      configHash: null,
      agentSnapshot: {},
      dataIntegrityFlags: [],
      abstained: r.action === "observar" || r.action === "nao_apostar",
      abstainReason: r.action === "observar" ? "observation_mode" : null,
      settlement: isSettled
        ? {
            outcome: r.status === "won" ? "GREEN" : r.status === "lost" ? "RED" : "VOID",
            settledAt: r.capturedAt,
            homeScore: 0,
            awayScore: 0,
            minute: r.minute ?? null,
            ensembleBrier: brier,
            logLoss: ll,
            errorRootCause: null,
            familyDiffs: [],
          }
        : null,
    };
  });
}
