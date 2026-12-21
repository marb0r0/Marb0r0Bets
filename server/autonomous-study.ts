import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";
import { runQuantLabComparison, type QuantLabReport } from "../src/lib/quant-lab.ts";
import { escapeTelegramMarkdownV2, isValidPublicHttpUrl, type TelegramTrackedPick } from "../src/lib/telegram-alerts.ts";

export type LeagueQualityTier = "A" | "B" | "C" | "quarentena";

export type LeagueStudyProfile = {
  leagueId: string;
  matches: number;
  avgGoals: number;
  homeAdvGoals: number;
  drawRate: number;
  tier: LeagueQualityTier;
  latestKickoff: string | null;
};

export type AutonomousStudySnapshot = {
  updatedAt: string;
  totalMatches: number;
  duplicatesRemoved: number;
  invalidDropped: number;
  dateSpanDays: number;
  globalAvgGoals: number;
  globalDrawRate: number;
  driftScore: number; // 0..1 (>0.50 = mudança relevante no regime de golos/empates)
  driftNote: string;
  rollingBrier: number | null;
  rollingLogLoss: number | null;
  overconfidenceBias: number | null;
  settledSampleCount: number;
  leaguesReadyCount: number; // tier A ou B
  dataQualityScore: number; // 0..100
  leagueProfiles: Record<string, LeagueStudyProfile>;
  lastBackfillAdded: number;
  lastBackfillDates: string[];
  quantLab?: QuantLabReport | null;
};

export function createEmptyStudySnapshot(nowIso = new Date().toISOString()): AutonomousStudySnapshot {
  return {
    updatedAt: nowIso,
    totalMatches: 0,
    duplicatesRemoved: 0,
    invalidDropped: 0,
    dateSpanDays: 0,
    globalAvgGoals: 2.65,
    globalDrawRate: 0.255,
    driftScore: 0,
    driftNote: "A aguardar histórico suficiente para avaliar drift.",
    rollingBrier: null,
    rollingLogLoss: null,
    overconfidenceBias: null,
    settledSampleCount: 0,
    leaguesReadyCount: 0,
    dataQualityScore: 0,
    leagueProfiles: {},
    lastBackfillAdded: 0,
    lastBackfillDates: [],
  };
}

function canon(s: string): string {
  return s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Limpa, deduplica, valida e ordena cronologicamente resultados históricos (anti-leakage).
 */
export function sanitizeHistoricalLedger(
  items: unknown[],
  maxItems = 15_000
): {
  results: HistoricalMatchResult[];
  duplicatesRemoved: number;
  invalidDropped: number;
} {
  const seen = new Map<string, HistoricalMatchResult>();
  let duplicatesRemoved = 0;
  let invalidDropped = 0;

  for (const raw of items) {
    if (!raw || typeof raw !== "object") {
      invalidDropped += 1;
      continue;
    }
    const r = raw as Record<string, unknown>;
    const leagueId = typeof r.leagueId === "string" ? r.leagueId.trim() : "";
    const home = typeof r.home === "string" ? r.home.trim().replace(/\s+/g, " ") : "";
    const away = typeof r.away === "string" ? r.away.trim().replace(/\s+/g, " ") : "";
    const kickoffRaw = typeof r.kickoff === "string" ? r.kickoff : "";
    const kickoffTs = Date.parse(kickoffRaw);
    const hg = r.homeGoals;
    const ag = r.awayGoals;

    if (
      !leagueId ||
      !home ||
      !away ||
      canon(home) === canon(away) ||
      !Number.isFinite(kickoffTs) ||
      typeof hg !== "number" ||
      typeof ag !== "number" ||
      !Number.isInteger(hg) ||
      !Number.isInteger(ag) ||
      hg < 0 ||
      hg > 25 ||
      ag < 0 ||
      ag > 25
    ) {
      invalidDropped += 1;
      continue;
    }

    const kickoff = new Date(kickoffTs).toISOString();
    const key = [canon(leagueId), kickoff.slice(0, 13), canon(home), canon(away)].join("|");
    if (seen.has(key)) {
      duplicatesRemoved += 1;
      continue;
    }
    const cleaned: HistoricalMatchResult = {
      leagueId,
      kickoff,
      home,
      away,
      homeGoals: hg,
      awayGoals: ag,
    };
    for (const statKey of [
      "homeCorners",
      "awayCorners",
      "homeYellowCards",
      "awayYellowCards",
      "homeRedCards",
      "awayRedCards",
      "homeShotsOnTarget",
      "awayShotsOnTarget",
      "homeTotalShots",
      "awayTotalShots",
    ] as const) {
      const v = r[statKey];
      if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 100) {
        cleaned[statKey] = v;
      }
    }
    seen.set(key, cleaned);
  }

  const results = [...seen.values()].sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  return {
    results: results.length > maxItems ? results.slice(results.length - maxItems) : results,
    duplicatesRemoved,
    invalidDropped,
  };
}

/**
 * Executa estudo autónomo completo sobre o histórico real + picks já liquidados.
 * 100% determinístico, zero custo, sem necessidade de abrir a interface web.
 */
export function computeAutonomousStudySnapshot(
  rawHistory: HistoricalMatchResult[],
  trackedPicks: TelegramTrackedPick[],
  options: {
    duplicatesRemoved?: number;
    invalidDropped?: number;
    lastBackfillAdded?: number;
    lastBackfillDates?: string[];
    nowIso?: string;
  } = {}
): AutonomousStudySnapshot {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const sanitized = sanitizeHistoricalLedger(rawHistory);
  const rows = sanitized.results;

  if (rows.length === 0) {
    return {
      ...createEmptyStudySnapshot(nowIso),
      duplicatesRemoved: options.duplicatesRemoved ?? sanitized.duplicatesRemoved,
      invalidDropped: options.invalidDropped ?? sanitized.invalidDropped,
      lastBackfillAdded: options.lastBackfillAdded ?? 0,
      lastBackfillDates: options.lastBackfillDates ?? [],
    };
  }

  let totalGoals = 0;
  let totalDraws = 0;
  let withStatsCount = 0;
  const byLeague = new Map<
    string,
    { n: number; hg: number; ag: number; draws: number; latestKickoff: string | null }
  >();

  for (const r of rows) {
    totalGoals += r.homeGoals + r.awayGoals;
    if (r.homeGoals === r.awayGoals) totalDraws += 1;
    if (r.homeShotsOnTarget !== undefined || r.homeCorners !== undefined) withStatsCount += 1;

    const prev = byLeague.get(r.leagueId) ?? { n: 0, hg: 0, ag: 0, draws: 0, latestKickoff: null };
    prev.n += 1;
    prev.hg += r.homeGoals;
    prev.ag += r.awayGoals;
    if (r.homeGoals === r.awayGoals) prev.draws += 1;
    if (!prev.latestKickoff || r.kickoff > prev.latestKickoff) prev.latestKickoff = r.kickoff;
    byLeague.set(r.leagueId, prev);
  }

  const globalAvgGoals = Number((totalGoals / rows.length).toFixed(3));
  const globalDrawRate = Number((totalDraws / rows.length).toFixed(3));

  const firstTs = Date.parse(rows[0].kickoff);
  const lastTs = Date.parse(rows[rows.length - 1].kickoff);
  const dateSpanDays =
    Number.isFinite(firstTs) && Number.isFinite(lastTs)
      ? Math.max(0, Math.round((lastTs - firstTs) / 86_400_000))
      : 0;

  // Drift: comparar últimos 20% dos jogos (mín. 40) com os anteriores 80%
  let driftScore = 0;
  let driftNote = "Regime estatístico estável.";
  if (rows.length >= 120) {
    const splitIdx = Math.floor(rows.length * 0.8);
    const base = rows.slice(0, splitIdx);
    const recent = rows.slice(splitIdx);
    const avgG = (arr: HistoricalMatchResult[]) => arr.reduce((s, x) => s + x.homeGoals + x.awayGoals, 0) / arr.length;
    const drawR = (arr: HistoricalMatchResult[]) => arr.filter((x) => x.homeGoals === x.awayGoals).length / arr.length;
    const goalGap = Math.abs(avgG(recent) - avgG(base));
    const drawGap = Math.abs(drawR(recent) - drawR(base));
    driftScore = Number(Math.min(1, goalGap / 0.55 + drawGap / 0.1).toFixed(3));
    if (driftScore >= 0.5) {
      driftNote = `Mudança recente detetada (golos ${avgG(base).toFixed(2)}→${avgG(recent).toFixed(2)}, empate ${(drawR(base) * 100).toFixed(0)}%→${(drawR(recent) * 100).toFixed(0)}%).`;
    } else {
      driftNote = `Estável (golos ${avgG(recent).toFixed(2)}/j · empate ${(drawR(recent) * 100).toFixed(0)}%).`;
    }
  } else {
    driftNote = `Amostra ainda em crescimento (${rows.length}/120 jogos para detetor de drift).`;
  }

  // Métricas reais dos picks liquidados que tenham probabilidade registada
  let brierSum = 0;
  let llSum = 0;
  let biasSum = 0;
  let settledSampleCount = 0;
  for (const p of trackedPicks) {
    if (!p.settledAt || (p.outcome !== "GREEN" && p.outcome !== "RED")) continue;
    if (typeof p.probability !== "number" || !Number.isFinite(p.probability)) continue;
    const prob = Math.max(0.02, Math.min(0.98, p.probability));
    const y = p.outcome === "GREEN" ? 1 : 0;
    brierSum += (prob - y) ** 2;
    llSum += -(y * Math.log(prob) + (1 - y) * Math.log(1 - prob));
    biasSum += prob - y;
    settledSampleCount += 1;
  }

  const leagueProfiles: Record<string, LeagueStudyProfile> = {};
  let leaguesReadyCount = 0;
  for (const [leagueId, agg] of byLeague.entries()) {
    const tier: LeagueQualityTier =
      agg.n >= 80 ? "A" : agg.n >= 30 ? "B" : agg.n >= 12 ? "C" : "quarentena";
    if (tier === "A" || tier === "B") leaguesReadyCount += 1;
    leagueProfiles[leagueId] = {
      leagueId,
      matches: agg.n,
      avgGoals: Number(((agg.hg + agg.ag) / agg.n).toFixed(3)),
      homeAdvGoals: Number(((agg.hg - agg.ag) / agg.n).toFixed(3)),
      drawRate: Number((agg.draws / agg.n).toFixed(3)),
      tier,
      latestKickoff: agg.latestKickoff,
    };
  }

  // Score de qualidade do histórico (0..100)
  const volumeScore = Math.min(45, (rows.length / 2000) * 45);
  const leagueScore = Math.min(25, (leaguesReadyCount / 12) * 25);
  const spanScore = Math.min(15, (dateSpanDays / 90) * 15);
  const richnessScore = Math.min(15, (withStatsCount / rows.length) * 15);
  const dataQualityScore = Math.round(Math.min(100, volumeScore + leagueScore + spanScore + richnessScore));

  return {
    updatedAt: nowIso,
    totalMatches: rows.length,
    duplicatesRemoved: (options.duplicatesRemoved ?? 0) + sanitized.duplicatesRemoved,
    invalidDropped: (options.invalidDropped ?? 0) + sanitized.invalidDropped,
    dateSpanDays,
    globalAvgGoals,
    globalDrawRate,
    driftScore,
    driftNote,
    rollingBrier: settledSampleCount >= 4 ? Number((brierSum / settledSampleCount).toFixed(4)) : null,
    rollingLogLoss: settledSampleCount >= 4 ? Number((llSum / settledSampleCount).toFixed(4)) : null,
    overconfidenceBias: settledSampleCount >= 4 ? Number((biasSum / settledSampleCount).toFixed(4)) : null,
    settledSampleCount,
    leaguesReadyCount,
    dataQualityScore,
    leagueProfiles,
    lastBackfillAdded: options.lastBackfillAdded ?? 0,
    lastBackfillDates: options.lastBackfillDates ?? [],
    quantLab: runQuantLabComparison(rows, { maxMatches: 500, nowIso }),
  };
}

/**
 * Formata relatório transparente do estudo autónomo e saúde do histórico (`/estudo`).
 */
export function formatAutonomousStudyReport(
  study: AutonomousStudySnapshot,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const profiles = Object.values(study.leagueProfiles).sort((a, b) => b.matches - a.matches);
  const topLeagues = profiles.slice(0, 8);
  const tierIcon = (t: LeagueQualityTier) =>
    t === "A" ? "🟢" : t === "B" ? "🟡" : t === "C" ? "🟠" : "⚪";

  const lines: string[] = [
    `🧠 *${e("ESTUDO AUTÓNOMO & HISTÓRICO")}*`,
    `━━━━━━━━━━━━━━━━━━`,
    `📚 *${e(`${study.totalMatches} jogos arquivados`)}* · ${e(`${study.dateSpanDays} dias de profundidade`)}`,
    `🏅 Qualidade da base: *${e(`${study.dataQualityScore}/100`)}* · Ligas prontas \\(A/B\\): *${e(String(study.leaguesReadyCount))}*`,
    `⚽ Médias globais: *${e(`${study.globalAvgGoals.toFixed(2)} golos/j`)}* · Empates *${e(`${Math.round(study.globalDrawRate * 100)}%`)}*`,
    `🧭 Drift: ${e(study.driftNote)}`,
  ];

  if (study.settledSampleCount >= 4) {
    const biasPct = study.overconfidenceBias !== null ? `${study.overconfidenceBias >= 0 ? "+" : ""}${(study.overconfidenceBias * 100).toFixed(1)} pp` : "—";
    lines.push(
      `📐 Calibração \\(${e(`${study.settledSampleCount} tips`)} com prob\\): Brier *${e(study.rollingBrier?.toFixed(3) ?? "—")}* · Log\\-Loss *${e(study.rollingLogLoss?.toFixed(3) ?? "—")}* · Viés *${e(biasPct)}*`
    );
  } else {
    lines.push(`📐 Calibração: _${e(`a acumular amostra (${study.settledSampleCount}/4 tips liquidadas com prob.)`)}_`);
  }

  if (study.lastBackfillAdded > 0 || study.lastBackfillDates.length > 0) {
    lines.push(
      `🔄 Última recolha: *${e(`+${study.lastBackfillAdded} jogos`)}* \\(${e(study.lastBackfillDates.join(", ") || "ok")}\\)`
    );
  }

  if (study.quantLab?.winnerModel) {
    const win = study.quantLab.models[0];
    lines.push(
      `🧪 Lab Quant \\(walk\\-forward\\): *${e(study.quantLab.winnerModel)}* · LL *${e(win.logLoss.toFixed(3))}* · Brier *${e(win.brierScore.toFixed(3))}* · T *${e(study.quantLab.recommendedTemperature.toFixed(2))}*`
    );
  }

  if (topLeagues.length > 0) {
    lines.push("", `🏆 *${e("Ligas mais estudadas:")}*`);
    for (const lp of topLeagues) {
      lines.push(
        `${tierIcon(lp.tier)} ${e(`${lp.leagueId}: ${lp.matches}j · ${lp.avgGoals.toFixed(2)} g/j · E ${Math.round(lp.drawRate * 100)}% · Tier ${lp.tier}`)}`
      );
    }
  }

  const safeUrl = isValidPublicHttpUrl(appUrl);
  lines.push(
    "",
    `_${e("A recolha e o estudo correm sozinhos no servidor sem precisares de abrir a app. Suite Quant-50 ativa.")}_`
  );
  if (safeUrl) lines.push(`🔗 ${e(safeUrl)}`);
  return lines.join("\n");
}
