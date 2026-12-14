/**
 * Helpers de Closing Line Value (CLV) e resumos de performance.
 */

import type { BetRecord, BetMetrics, BetStorage } from "./bet-ledger.ts";
import { calculateBetMetrics, loadBetLedger, saveBetLedger } from "./bet-ledger.ts";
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

export type ClvCoverage = {
  totalBets: number;
  withClv: number;
  missingClv: number;
  /** 0–1; alvo operacional ≥ 0.95 */
  coverageRate: number;
  missingMatchIds: string[];
};

export type ClvReport = {
  totalWithClv: number;
  averageClv: number | null;
  positiveClvRate: number | null;
  byGrade: ClvBucket[];
  byMarket: ClvBucket[];
  recent20: ClvBucket;
  coverage: ClvCoverage;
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
  if (sel.includes("empate") || sel === "x" || sel === "draw") return "X";
  return null;
}

/** Taxa de cobertura CLV no ledger (métrica P0 do roadmap). */
export function computeClvCoverage(records: BetRecord[]): ClvCoverage {
  const totalBets = records.length;
  const withClv = records.filter((r) => typeof r.clv === "number" && Number.isFinite(r.clv)).length;
  const missing = records.filter((r) => !(typeof r.clv === "number" && Number.isFinite(r.clv)));
  const missingMatchIds = [
    ...new Set(missing.map((r) => r.matchId).filter((id): id is string => Boolean(id))),
  ].slice(0, 50);
  return {
    totalBets,
    withClv,
    missingClv: totalBets - withClv,
    coverageRate: totalBets ? withClv / totalBets : 1,
    missingMatchIds,
  };
}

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
    coverage: computeClvCoverage(records),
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

export function enrichBetsWithLocalClv(
  storage: SimpleStorage | null | undefined,
  records: BetRecord[]
): BetRecord[] {
  if (!storage || !records.length) return records;
  return records.map((r): BetRecord => {
    if (typeof r.clv === "number" && Number.isFinite(r.clv) && r.closingOdds) return r;
    const side = toMarketSide(r.market, r.selection);
    if (!side || !r.matchId) return r;
    const closing = loadClosingOdds(storage, r.matchId);
    if (!closing) return r;
    const closeOdd = oddsForMarket(closing, side);
    if (!Number.isFinite(closeOdd) || closeOdd <= 1) return r;
    const clv = computeClv(r.odds, closeOdd);
    if (clv === null || !Number.isFinite(clv)) return r;
    return {
      ...r,
      closingOdds: r.closingOdds ?? closeOdd,
      clv: typeof r.clv === "number" ? r.clv : clv,
    };
  });
}

/** Persiste closing/clv no ledger a partir dos snapshots locais. */
export function persistLocalClvToLedger(storage: BetStorage): number {
  const records = loadBetLedger(storage);
  const enriched = enrichBetsWithLocalClv(storage, records);
  let changed = 0;
  const next = records.map((r, i) => {
    const e = enriched[i];
    if (!e) return r;
    if (e.clv === r.clv && e.closingOdds === r.closingOdds) return r;
    if (e.clv == null && e.closingOdds == null) return r;
    changed++;
    return e;
  });
  if (changed > 0) saveBetLedger(storage, next);
  return changed;
}
