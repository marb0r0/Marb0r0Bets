/** Backtest offline simples a partir do bet-ledger / tip journal. */

import type { BetRecord } from "./bet-ledger.ts";

export type BacktestSlice = {
  key: string;
  n: number;
  won: number;
  lost: number;
  staked: number;
  profit: number;
  roi: number | null;
  hitRate: number | null;
  averageClv: number | null;
};

export type BacktestReport = {
  overall: BacktestSlice;
  byGrade: BacktestSlice[];
  byLeague: BacktestSlice[];
  byMarket: BacktestSlice[];
  holdout: BacktestSlice;
};

function sliceOf(key: string, rows: BetRecord[]): BacktestSlice {
  const active = rows.filter((r) => r.status === "won" || r.status === "lost");
  const won = active.filter((r) => r.status === "won");
  const lost = active.filter((r) => r.status === "lost");
  const staked = active.reduce((s, r) => s + r.stake, 0);
  const profit = active.reduce(
    (s, r) => s + (r.status === "won" ? r.stake * (r.odds - 1) : -r.stake),
    0
  );
  const withClv = active.filter((r) => typeof r.clv === "number" && Number.isFinite(r.clv));
  const averageClv = withClv.length
    ? withClv.reduce((s, r) => s + (r.clv as number), 0) / withClv.length
    : null;
  return {
    key,
    n: active.length,
    won: won.length,
    lost: lost.length,
    staked,
    profit,
    roi: staked > 0 ? profit / staked : null,
    hitRate: active.length ? won.length / active.length : null,
    averageClv,
  };
}

function groupBy(rows: BetRecord[], keyFn: (r: BetRecord) => string): BacktestSlice[] {
  const map = new Map<string, BetRecord[]>();
  for (const r of rows) {
    const k = keyFn(r) || "—";
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return [...map.entries()]
    .map(([k, list]) => sliceOf(k, list))
    .filter((s) => s.n > 0)
    .sort((a, b) => b.n - a.n);
}

/**
 * Relatório de performance histórica com holdout temporal (últimos `holdoutDays` dias
 * separados do resto — útil para validar se o ROI recente degradou).
 */
export function buildBacktestReport(
  records: BetRecord[],
  { holdoutDays = 30 }: { holdoutDays?: number } = {}
): BacktestReport {
  const cutoff = Date.now() - holdoutDays * 86400_000;
  const recent = records.filter((r) => {
    const t = Date.parse(r.settledAt ?? r.capturedAt);
    return Number.isFinite(t) && t >= cutoff;
  });
  return {
    overall: sliceOf("all", records),
    byGrade: groupBy(records, (r) => r.grade ?? "sem-grau"),
    byLeague: groupBy(records, (r) => r.league).slice(0, 20),
    byMarket: groupBy(records, (r) => r.market).slice(0, 15),
    holdout: sliceOf(`últimos ${holdoutDays}d`, recent),
  };
}
