/**
 * Helpers de Closing Line Value (CLV) e resumos de performance.
 * Separado para manter bet-ledger.ts focado em persistência.
 */

import type { BetRecord, BetMetrics } from "./bet-ledger.ts";
import { calculateBetMetrics } from "./bet-ledger.ts";
import {
  computeClv,
  loadClosingOdds,
  oddsForMarket,
  type MarketSide,
  type SimpleStorage,
} from "./closing-line.ts";

export type ClvBucket = {
  label: string;
  count: number;
  averageClv: number | null;
  positiveRate: number | null;
};

export type ClvReport = {
  totalWithClv: number;
  averageClv: number | null;
  positiveClvRate: number | null;
  byGrade: ClvBucket[];
  byMarket: ClvBucket[];
  recent20: ClvBucket;
};

function avg(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function ratePositive(nums: number[]): number | null {
  if (!nums.length) return null;
  return nums.filter((n) => n > 0).length / nums.length;
}

function bucket(label: string, clvs: number[]): ClvBucket {
  return {
    label,
    count: clvs.length,
    averageClv: avg(clvs),
    positiveRate: ratePositive(clvs),
  };
}

/** Normaliza market/selection tipster para 1 | X | 2. */
export function toMarketSide(market: string, selection?: string): MarketSide | null {
  const m = (market || "").trim();
  if (m === "1" || m === "X" || m === "2") return m;
  const low = m.toLowerCase();
  if (
    low === "home" ||
    low === "h" ||
    low.includes("casa") ||
    low.includes("vitória casa") ||
    low.includes("vitoria casa")
  )
    return "1";
  if (low === "draw" || low === "d" || low.includes("empate")) return "X";
  if (
    low === "away" ||
    low === "a" ||
    low.includes("fora") ||
    low.includes("vitória fora") ||
    low.includes("vitoria fora")
  )
    return "2";

  const sel = (selection || "").toLowerCase();
  if (!sel) return null;
  if (sel.includes("empate") || sel === "x" || sel === "draw") return "X";
  // Heurística fraca: se a seleção parece o lado casa/fora no texto do jogo — deixar null
  return null;
}

/** Relatório de CLV por grau e mercado + janela recente. */
export function buildClvReport(records: BetRecord[]): ClvReport {
  const withClv = records.filter((r) => typeof r.clv === "number" && Number.isFinite(r.clv));
  const allClvs = withClv.map((r) => r.clv as number);

  const byGradeMap = new Map<string, number[]>();
  const byMarketMap = new Map<string, number[]>();
  for (const r of withClv) {
    const g = r.grade ?? "sem-grau";
    const m = r.market || "outro";
    if (!byGradeMap.has(g)) byGradeMap.set(g, []);
    if (!byMarketMap.has(m)) byMarketMap.set(m, []);
    byGradeMap.get(g)!.push(r.clv as number);
    byMarketMap.get(m)!.push(r.clv as number);
  }

  const sortedByTime = [...withClv].sort(
    (a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)
  );
  const recentClvs = sortedByTime.slice(0, 20).map((r) => r.clv as number);

  return {
    totalWithClv: withClv.length,
    averageClv: avg(allClvs),
    positiveClvRate: ratePositive(allClvs),
    byGrade: [...byGradeMap.entries()]
      .map(([label, clvs]) => bucket(label, clvs))
      .sort((a, b) => b.count - a.count),
    byMarket: [...byMarketMap.entries()]
      .map(([label, clvs]) => bucket(label, clvs))
      .sort((a, b) => b.count - a.count),
    recent20: bucket("últimas 20", recentClvs),
  };
}

export type PerformanceExportRow = {
  id: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  odds: number;
  closingOdds: number | null;
  clv: number | null;
  probability: number;
  stake: number;
  status: string;
  grade: string | null;
  capturedAt: string;
  settledAt: string | null;
  pnl: number | null;
};

/** Linhas prontas para CSV / JSON de auditoria. */
export function buildPerformanceExportRows(records: BetRecord[]): PerformanceExportRow[] {
  return records.map((r) => {
    let pnl: number | null = null;
    if (r.status === "won") pnl = r.stake * (r.odds - 1);
    else if (r.status === "lost") pnl = -r.stake;
    else if (r.status === "void") pnl = 0;
    return {
      id: r.id,
      match: r.match,
      league: r.league,
      market: r.market,
      selection: r.selection,
      odds: r.odds,
      closingOdds: r.closingOdds ?? null,
      clv: r.clv ?? null,
      probability: r.probability,
      stake: r.stake,
      status: r.status,
      grade: r.grade ?? null,
      capturedAt: r.capturedAt,
      settledAt: r.settledAt ?? null,
      pnl,
    };
  });
}

export function summarizeLedger(records: BetRecord[]): {
  metrics: BetMetrics;
  clv: ClvReport;
  exportRows: PerformanceExportRow[];
} {
  return {
    metrics: calculateBetMetrics(records),
    clv: buildClvReport(records),
    exportRows: buildPerformanceExportRows(records),
  };
}

/**
 * Preenche closingOdds/clv em registos que ainda não os têm,
 * usando snapshots locais de closing (`closing-line.ts`).
 * Não grava em storage — devolve cópia enriquecida.
 */
export function enrichBetsWithLocalClv(
  storage: SimpleStorage | null | undefined,
  records: BetRecord[]
): BetRecord[] {
  if (!storage || !records.length) return records;
  return records.map((r) => {
    if (typeof r.clv === "number" && Number.isFinite(r.clv) && r.closingOdds) return r;
    const side = toMarketSide(r.market, r.selection);
    if (!side || !r.matchId) return r;
    const closing = loadClosingOdds(storage, r.matchId);
    if (!closing) return r;
    const closeOdd = oddsForMarket(closing, side);
    if (!Number.isFinite(closeOdd) || closeOdd <= 1) return r;
    const clv = computeClv(r.odds, closeOdd);
    return {
      ...r,
      closingOdds: r.closingOdds ?? closeOdd,
      clv: typeof r.clv === "number" ? r.clv : clv,
    };
  });
}
