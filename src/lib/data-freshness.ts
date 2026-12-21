// Data freshness auditing across all 6 critical football data pillars:
// odds, injuries, lineup, stats, form, standings.
// Pure browser + Node 22 TypeScript module.

export type FreshnessSourceKey =
  | "odds"
  | "injuries"
  | "lineup"
  | "stats"
  | "form"
  | "standings";

export type FreshnessStatus = "fresh" | "aging" | "stale" | "missing";

export interface SourceFreshnessEntry {
  source: FreshnessSourceKey;
  label: string;
  critical: boolean;
  status: FreshnessStatus;
  ageMinutes: number | null;
  score: number; // 0..100
  note: string;
}

export interface DataFreshnessInput {
  nowIso?: string;
  oddsUpdatedAt?: string | null;
  injuriesConfirmedAt?: string | null;
  lineupConfirmedAt?: string | null;
  lineupConfirmed?: boolean;
  lineupSource?: string | null;
  statsUpdatedAt?: string | null;
  formMatchesCount?: number | null;
  formSpanDays?: number | null;
  standingsUpdatedAt?: string | null;
  standingsRound?: number | null;
  /** Optional minutes until kickoff to tighten lineup/odds thresholds near start */
  minutesToKickoff?: number | null;
}

export interface DataFreshnessReport {
  overallScore: number; // 0..100
  entries: Record<FreshnessSourceKey, SourceFreshnessEntry>;
  staleSources: FreshnessSourceKey[];
  criticalStaleSources: FreshnessSourceKey[];
  blockRecommendation: boolean;
  level: "fresh" | "acceptable" | "degraded" | "blocked";
  summary: string;
}

function ageMinutesFrom(timestamp: string | null | undefined, nowMs: number): number | null {
  if (!timestamp) return null;
  const ts = Date.parse(timestamp);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.round((nowMs - ts) / 60_000));
}

function evaluateAgeEntry(
  source: FreshnessSourceKey,
  label: string,
  critical: boolean,
  ageMinutes: number | null,
  freshMaxMin: number,
  agingMaxMin: number,
  extraSuffix = "",
): SourceFreshnessEntry {
  if (ageMinutes === null) {
    return {
      source,
      label,
      critical,
      status: "missing",
      ageMinutes: null,
      score: 0,
      note: `${label}: data de atualização em falta${extraSuffix}.`,
    };
  }
  if (ageMinutes <= freshMaxMin) {
    return {
      source,
      label,
      critical,
      status: "fresh",
      ageMinutes,
      score: 100,
      note: `${label}: atualizado há ${ageMinutes} min${extraSuffix}.`,
    };
  }
  if (ageMinutes <= agingMaxMin) {
    const ratio = (ageMinutes - freshMaxMin) / Math.max(1, agingMaxMin - freshMaxMin);
    return {
      source,
      label,
      critical,
      status: "aging",
      ageMinutes,
      score: Math.round(90 - ratio * 40),
      note: `${label}: envelhecido (${ageMinutes} min)${extraSuffix}.`,
    };
  }
  return {
    source,
    label,
    critical,
    status: "stale",
    ageMinutes,
    score: 15,
    note: `${label}: desatualizado (${ageMinutes} min > ${agingMaxMin} min)${extraSuffix}.`,
  };
}

export function evaluateDataFreshness(input: DataFreshnessInput): DataFreshnessReport {
  const nowMs = input.nowIso ? Date.parse(input.nowIso) : Date.now();
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const nearKickoff =
    typeof input.minutesToKickoff === "number"
    && Number.isFinite(input.minutesToKickoff)
    && input.minutesToKickoff <= 60;

  const oddsEntry = evaluateAgeEntry(
    "odds",
    "Odds",
    true,
    ageMinutesFrom(input.oddsUpdatedAt, safeNow),
    nearKickoff ? 10 : 30,
    nearKickoff ? 25 : 90,
  );

  const injuriesEntry = evaluateAgeEntry(
    "injuries",
    "Lesões e ausências",
    true,
    ageMinutesFrom(input.injuriesConfirmedAt, safeNow),
    180,
    720,
  );

  const lineupAge = ageMinutesFrom(input.lineupConfirmedAt, safeNow);
  const lineupSourceTxt = input.lineupSource ? ` (fonte: ${input.lineupSource})` : "";
  let lineupEntry: SourceFreshnessEntry;
  if (input.lineupConfirmed && lineupAge !== null && lineupAge <= 120) {
    lineupEntry = {
      source: "lineup",
      label: "Onze provável",
      critical: nearKickoff,
      status: "fresh",
      ageMinutes: lineupAge,
      score: 100,
      note: `Onze confirmado há ${lineupAge} min${lineupSourceTxt}.`,
    };
  } else {
    lineupEntry = evaluateAgeEntry(
      "lineup",
      "Onze provável",
      nearKickoff,
      lineupAge,
      180,
      720,
      input.lineupConfirmed ? lineupSourceTxt : ` (não confirmado${input.lineupSource ? `, ${input.lineupSource}` : ""})`,
    );
    if (!input.lineupConfirmed && lineupEntry.status === "fresh") {
      lineupEntry.score = 75;
    }
  }

  const statsEntry = evaluateAgeEntry(
    "stats",
    "Estatísticas",
    true,
    ageMinutesFrom(input.statsUpdatedAt, safeNow),
    1440,
    4320,
  );

  const formGames = typeof input.formMatchesCount === "number" ? Math.max(0, Math.floor(input.formMatchesCount)) : null;
  const formSpan = typeof input.formSpanDays === "number" ? Math.max(0, Math.floor(input.formSpanDays)) : null;
  let formEntry: SourceFreshnessEntry;
  if (formGames === null || formGames === 0) {
    formEntry = {
      source: "form",
      label: "Forma",
      critical: false,
      status: "missing",
      ageMinutes: null,
      score: 0,
      note: "Forma: sem jogos recentes registados.",
    };
  } else if (formGames >= 5 && (formSpan === null || formSpan <= 60)) {
    formEntry = {
      source: "form",
      label: "Forma",
      critical: false,
      status: "fresh",
      ageMinutes: formSpan !== null ? formSpan * 1440 : null,
      score: 100,
      note: `Forma: ${formGames} jogos recentes${formSpan !== null ? ` em ${formSpan} dias` : ""}.`,
    };
  } else if (formGames >= 3 && (formSpan === null || formSpan <= 100)) {
    formEntry = {
      source: "form",
      label: "Forma",
      critical: false,
      status: "aging",
      ageMinutes: formSpan !== null ? formSpan * 1440 : null,
      score: 65,
      note: `Forma limitada (${formGames} jogos${formSpan !== null ? ` em ${formSpan} dias` : ""}).`,
    };
  } else {
    formEntry = {
      source: "form",
      label: "Forma",
      critical: false,
      status: "stale",
      ageMinutes: formSpan !== null ? formSpan * 1440 : null,
      score: 25,
      note: `Forma desatualizada ou escassa (${formGames} jogos${formSpan !== null ? ` em ${formSpan} dias` : ""}).`,
    };
  }

  const standingsRoundTxt =
    typeof input.standingsRound === "number" && input.standingsRound > 0
      ? ` · jornada ${input.standingsRound}`
      : "";
  const standingsEntry = evaluateAgeEntry(
    "standings",
    "Classificação",
    false,
    ageMinutesFrom(input.standingsUpdatedAt, safeNow),
    1440,
    5760,
    standingsRoundTxt,
  );

  const entries: Record<FreshnessSourceKey, SourceFreshnessEntry> = {
    odds: oddsEntry,
    injuries: injuriesEntry,
    lineup: lineupEntry,
    stats: statsEntry,
    form: formEntry,
    standings: standingsEntry,
  };

  const weights: Record<FreshnessSourceKey, number> = {
    odds: 0.30,
    injuries: 0.20,
    lineup: 0.15,
    stats: 0.15,
    form: 0.10,
    standings: 0.10,
  };

  const overallScore = Math.round(
    (Object.keys(weights) as FreshnessSourceKey[]).reduce(
      (sum, key) => sum + entries[key].score * weights[key],
      0,
    ),
  );

  const staleSources = (Object.keys(entries) as FreshnessSourceKey[]).filter(
    (k) => entries[k].status === "stale" || entries[k].status === "missing",
  );
  const criticalStaleSources = staleSources.filter((k) => entries[k].critical);
  const blockRecommendation = criticalStaleSources.length > 0;

  const level: DataFreshnessReport["level"] = blockRecommendation
    ? "blocked"
    : overallScore >= 85
      ? "fresh"
      : overallScore >= 65
        ? "acceptable"
        : "degraded";

  const summary = blockRecommendation
    ? `Bloqueado por informação crítica em falta/desatualizada: ${criticalStaleSources.map((k) => entries[k].label).join(", ")}.`
    : staleSources.length > 0
      ? `Frescura ${overallScore}/100 (avisos em: ${staleSources.map((k) => entries[k].label).join(", ")}).`
      : `Toda a informação está fresca (${overallScore}/100).`;

  return {
    overallScore,
    entries,
    staleSources,
    criticalStaleSources,
    blockRecommendation,
    level,
    summary,
  };
}
