/**
 * Equity curve, drawdown e resumo rolling (P2.5).
 * Funções puras — consumíveis pelo painel Desempenho e exports.
 */

export type EquityPoint = {
  index: number;
  /** PnL da aposta (won: stake*(odds-1), lost: -stake). */
  delta: number;
  cumulative: number;
  peak: number;
  drawdown: number;
  drawdownPct: number;
  label?: string;
  at?: string;
};

export type SettledBetLike = {
  status: string;
  stake: number;
  odds: number;
  settledAt?: string | null;
  kickoff?: string;
  match?: string;
};

export function buildEquityCurve(bets: SettledBetLike[]): EquityPoint[] {
  const settled = bets
    .filter((b) => b.status === "won" || b.status === "lost")
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.settledAt ?? a.kickoff ?? "") || 0;
      const tb = Date.parse(b.settledAt ?? b.kickoff ?? "") || 0;
      return ta - tb;
    });

  let cumulative = 0;
  let peak = 0;
  return settled.map((bet, idx) => {
    const delta = bet.status === "won" ? bet.stake * (bet.odds - 1) : -bet.stake;
    cumulative += delta;
    peak = Math.max(peak, cumulative);
    const drawdown = Math.max(0, peak - cumulative);
    const drawdownPct = peak > 0 ? drawdown / peak : 0;
    return {
      index: idx + 1,
      delta: Number(delta.toFixed(4)),
      cumulative: Number(cumulative.toFixed(4)),
      peak: Number(peak.toFixed(4)),
      drawdown: Number(drawdown.toFixed(4)),
      drawdownPct,
      label: bet.match,
      at: bet.settledAt ?? bet.kickoff,
    };
  });
}

export type EquitySummary = {
  n: number;
  finalPnl: number;
  maxDrawdown: number;
  maxDrawdownPct: number;
  /** Apostas desde o pico até ao fundo do maior DD. */
  drawdownLength: number;
  /** Apostas desde o fundo até recuperar o pico (null se ainda não recuperou). */
  recoveryLength: number | null;
  rolling30Pnl: number | null;
};

export function summarizeEquityCurve(points: EquityPoint[]): EquitySummary {
  if (!points.length) {
    return {
      n: 0,
      finalPnl: 0,
      maxDrawdown: 0,
      maxDrawdownPct: 0,
      drawdownLength: 0,
      recoveryLength: null,
      rolling30Pnl: null,
    };
  }
  let maxDd = 0;
  let maxDdPct = 0;
  let peakIdx = 0;
  let troughIdx = 0;
  let bestPeakIdx = 0;
  let bestTroughIdx = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.cumulative >= points[peakIdx].cumulative) peakIdx = i;
    if (p.drawdown > maxDd) {
      maxDd = p.drawdown;
      maxDdPct = p.drawdownPct;
      bestPeakIdx = peakIdx;
      bestTroughIdx = i;
    }
  }

  let recoveryLength: number | null = null;
  const peakVal = points[bestPeakIdx]?.peak ?? 0;
  for (let i = bestTroughIdx + 1; i < points.length; i++) {
    if (points[i].cumulative >= peakVal - 1e-9) {
      recoveryLength = i - bestTroughIdx;
      break;
    }
  }

  const last = points[points.length - 1];
  const rolling = points.slice(-30);
  const rolling30Pnl =
    rolling.length >= 1
      ? rolling[rolling.length - 1].cumulative -
        (points.length > 30 ? points[points.length - 31].cumulative : 0)
      : null;

  return {
    n: points.length,
    finalPnl: last.cumulative,
    maxDrawdown: maxDd,
    maxDrawdownPct: maxDdPct,
    drawdownLength: Math.max(0, bestTroughIdx - bestPeakIdx),
    recoveryLength,
    rolling30Pnl,
  };
}
