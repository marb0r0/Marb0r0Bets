// Pure aggregator for "Porque não há pick hoje" transparency panel.
// Explains every abstention clearly without encouraging workarounds or volume chasing.

import type { DailyAgentPredictionRecord } from "./agent-learning.ts";

export interface AbstentionReasonCount {
  code: string;
  label: string;
  count: number;
  pct: number;
}

export interface AbstentionReport {
  totalEvaluated: number;
  actionableCount: number;
  abstainedCount: number;
  abstentionRatePct: number;
  reasons: AbstentionReasonCount[];
  summaryText: string;
}

export function buildAbstentionReport(records: DailyAgentPredictionRecord[]): AbstentionReport {
  const list = Array.isArray(records) ? records : [];
  let actionableCount = 0;
  let abstainedCount = 0;
  const counts = new Map<string, { label: string; count: number }>();

  const bump = (code: string, label: string) => {
    const cur = counts.get(code) ?? { label, count: 0 };
    cur.count += 1;
    counts.set(code, cur);
  };

  for (const r of list) {
    if (r.action === "apostar" || r.action === "apoio_principal") {
      actionableCount += 1;
      continue;
    }
    abstainedCount += 1;
    const flags = r.contextFlags;
    let categorized = false;
    if (flags?.shortSample) {
      bump("short_sample", "Amostra histórica curta");
      categorized = true;
    }
    if (flags?.marketGapWarning) {
      bump("market_gap", "Divergência elevada modelo vs mercado");
      categorized = true;
    }
    if (flags?.steamAgainst) {
      bump("steam_against", "Movimento de mercado contrário");
      categorized = true;
    }
    if (flags?.redCardAtCapture) {
      bump("red_card", "Cartão vermelho / contexto instável");
      categorized = true;
    }
    if (!categorized) {
      if (r.action === "observar") bump("observe_only", "Edge ou confiança abaixo do gate");
      else if (r.action === "live_estudo") bump("live_study", "Leitura live apenas em estudo");
      else bump("no_bet_gate", "Bloqueado pelo gate de risco");
    }
  }

  const reasons: AbstentionReasonCount[] = [...counts.entries()]
    .map(([code, entry]) => ({
      code,
      label: entry.label,
      count: entry.count,
      pct: abstainedCount > 0 ? Number(((entry.count / abstainedCount) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const totalEvaluated = list.length;
  const abstentionRatePct =
    totalEvaluated > 0 ? Number(((abstainedCount / totalEvaluated) * 100).toFixed(1)) : 0;

  const summaryText =
    totalEvaluated === 0
      ? "Sem previsões avaliadas na janela atual."
      : actionableCount === 0
        ? `Abstenção total em ${abstainedCount} avaliações: nenhum evento cumpriu simultaneamente amostra, edge, EV e risco.`
        : `${abstainedCount} abstenções em ${totalEvaluated} avaliações (${abstentionRatePct.toFixed(1)}%) — disciplina acima de volume.`;

  return {
    totalEvaluated,
    actionableCount,
    abstainedCount,
    abstentionRatePct,
    reasons,
    summaryText,
  };
}
