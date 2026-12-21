/**
 * Consenso multi-casas e dispersão de odds (ideias #35 e #36).
 *
 * Quando só existe uma fonte de odds, devolve consenso trivial.
 * Com várias casas, pondera por fiabilidade (sharp > soft) e sinaliza
 * odds fora de linha (z-score / desvio-padrão do mercado justo).
 */

export type BookOdds1x2 = {
  book: string;
  home: number;
  draw: number;
  away: number;
  /** 0–1; sharp típico ~0.9, soft ~0.45 */
  reliability?: number;
  /** Timestamp ISO da última atualização da cotação (para deteção de odds desatualizadas). */
  updatedAt?: string | null;
};

export type FairTriple = {
  home: number;
  draw: number;
  away: number;
};

export type MarketSide = "home" | "draw" | "away";

export type BookFairSide = {
  book: string;
  side: MarketSide;
  odds: number;
  fairProb: number;
  reliability: number;
};

export type MultiBookConsensus = {
  /** Média ponderada das probabilidades justas (mantida para compatibilidade). */
  fair: FairTriple;
  /** Mediana ponderada das probabilidades justas (robusta contra outliers). */
  medianFair: FairTriple;
  /** Média ponderada das odds decimais por lado (após filtro válido). */
  consensusOdds: { home: number; draw: number; away: number };
  /** Overround médio do consenso. */
  avgOverround: number;
  bookCount: number;
  /** Desvio-padrão das probs justas por lado. */
  dispersion: FairTriple;
  /** Casas com odd significativamente acima do consenso (possível valor). */
  outliersLong: BookFairSide[];
  /** Casas com odd significativamente abaixo do consenso (linha curta / steam). */
  outliersShort: BookFairSide[];
  /** Casas ignoradas ou marcadas por cotação desatualizada. */
  staleBooks: string[];
  note: string;
};

const SIDE_KEYS: MarketSide[] = ["home", "draw", "away"];

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

export function isValidOddsTriple(o: {
  home: number;
  draw: number;
  away: number;
}): boolean {
  return [o.home, o.draw, o.away].every((v) => Number.isFinite(v) && v > 1);
}

/** Remoção de margem multiplicativa (power / proportional). */
export function removeMarginMultiplicative(odds: {
  home: number;
  draw: number;
  away: number;
}): FairTriple | null {
  if (!isValidOddsTriple(odds)) return null;
  const inv = [1 / odds.home, 1 / odds.draw, 1 / odds.away];
  const sum = inv.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(sum) || sum <= 0) return null;
  // Margem absurda (>25% overround) → rejeitar
  if (sum > 1.25 || sum < 0.95) return null;
  return {
    home: inv[0] / sum,
    draw: inv[1] / sum,
    away: inv[2] / sum,
  };
}

/** Heurística de fiabilidade por nome da casa (extensível). */
export function defaultBookReliability(book: string): number {
  const b = book.toLowerCase();
  if (b.includes("pinnacle") || b.includes("pinn")) return 0.95;
  if (b.includes("circa") || b.includes("sbobet") || b.includes("betfair") || b.includes("exchange"))
    return 0.9;
  if (b.includes("bet365") || b.includes("unibet") || b.includes("william")) return 0.7;
  if (b.includes("betclic") || b.includes("bwin") || b.includes("888")) return 0.55;
  if (b.includes("soft") || b.includes("recreational")) return 0.4;
  return 0.55;
}

function stddev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const varSum = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(varSum);
}

/** Calcula a mediana ponderada de um conjunto de pares (valor, peso). */
export function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  const valid = items
    .filter((x) => Number.isFinite(x.value) && Number.isFinite(x.weight) && x.weight > 0)
    .sort((a, b) => a.value - b.value);
  if (valid.length === 0) return 0;
  const totalW = valid.reduce((s, x) => s + x.weight, 0);
  let acc = 0;
  for (const x of valid) {
    acc += x.weight;
    if (acc >= totalW / 2) return x.value;
  }
  return valid[valid.length - 1].value;
}

export type MultiBookOptions = {
  /** Z-score mínimo para considerar outlier (default 1.25). */
  outlierZ?: number;
  /** Desvio absoluto mínimo em probabilidade para outlier (default 0.025). */
  minAbsDispersion?: number;
  /** Idade máxima (ms) para considerar uma odd atualizada (default 30 min quando updatedAt existir). */
  maxAgeMs?: number;
  /** Referência temporal (ms) para verificação de staleness. */
  nowMs?: number;
  /** Se true, exclui odds stale do consenso quando houver ≥1 casa fresca. */
  excludeStale?: boolean;
};

/**
 * Agrega várias cotações 1X2 num consenso justo (média + mediana ponderada) e deteta outliers/staleness.
 */
export function buildMultiBookConsensus(
  books: BookOdds1x2[],
  opts: MultiBookOptions = {}
): MultiBookConsensus | null {
  const outlierZ = opts.outlierZ ?? 1.25;
  const minAbs = opts.minAbsDispersion ?? 0.025;
  const maxAgeMs = opts.maxAgeMs ?? 30 * 60 * 1000;
  const nowMs = opts.nowMs ?? Date.now();
  const staleBooks: string[] = [];

  const parsed = books
    .map((b) => {
      const fair = removeMarginMultiplicative(b);
      if (!fair) return null;
      const reliability = clamp01(b.reliability ?? defaultBookReliability(b.book));
      const updatedTs = b.updatedAt ? Date.parse(b.updatedAt) : NaN;
      const isStale = Number.isFinite(updatedTs) && nowMs - updatedTs > maxAgeMs;
      if (isStale) staleBooks.push(b.book);
      const overround = 1 / b.home + 1 / b.draw + 1 / b.away;
      return { book: b.book, odds: b, fair, reliability, isStale, overround };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (!parsed.length) return null;

  const fresh = parsed.filter((x) => !x.isStale);
  const valid = opts.excludeStale && fresh.length > 0 ? fresh : parsed;

  const weightSum = valid.reduce((s, v) => s + v.reliability, 0);
  if (weightSum <= 0) return null;

  const fair: FairTriple = { home: 0, draw: 0, away: 0 };
  const consensusOdds = { home: 0, draw: 0, away: 0 };
  let overroundSum = 0;
  for (const v of valid) {
    const w = v.reliability / weightSum;
    fair.home += w * v.fair.home;
    fair.draw += w * v.fair.draw;
    fair.away += w * v.fair.away;
    consensusOdds.home += w * v.odds.home;
    consensusOdds.draw += w * v.odds.draw;
    consensusOdds.away += w * v.odds.away;
    overroundSum += w * v.overround;
  }
  const fs = fair.home + fair.draw + fair.away;
  if (fs > 0) {
    fair.home /= fs;
    fair.draw /= fs;
    fair.away /= fs;
  }

  // Mediana ponderada das probabilidades justas (imune a 1 casa desfasada)
  const medRaw: FairTriple = {
    home: weightedMedian(valid.map((v) => ({ value: v.fair.home, weight: v.reliability }))),
    draw: weightedMedian(valid.map((v) => ({ value: v.fair.draw, weight: v.reliability }))),
    away: weightedMedian(valid.map((v) => ({ value: v.fair.away, weight: v.reliability }))),
  };
  const ms = medRaw.home + medRaw.draw + medRaw.away;
  const medianFair: FairTriple =
    ms > 0
      ? { home: medRaw.home / ms, draw: medRaw.draw / ms, away: medRaw.away / ms }
      : { ...fair };

  const dispersion: FairTriple = {
    home: stddev(valid.map((v) => v.fair.home)),
    draw: stddev(valid.map((v) => v.fair.draw)),
    away: stddev(valid.map((v) => v.fair.away)),
  };

  const outliersLong: BookFairSide[] = [];
  const outliersShort: BookFairSide[] = [];

  for (const side of SIDE_KEYS) {
    const sigma = dispersion[side];
    if (sigma < 1e-6 && valid.length < 3) continue;
    for (const v of valid) {
      const delta = v.fair[side] - medianFair[side];
      const z = sigma > 1e-6 ? delta / sigma : 0;
      const absDelta = Math.abs(delta);
      if (absDelta < minAbs && Math.abs(z) < outlierZ) continue;

      const entry: BookFairSide = {
        book: v.book,
        side,
        odds: v.odds[side],
        fairProb: v.fair[side],
        reliability: v.reliability,
      };

      if (delta < -minAbs || z < -outlierZ) {
        outliersLong.push(entry);
      } else if (delta > minAbs || z > outlierZ) {
        outliersShort.push(entry);
      }
    }
  }

  const staleNote = staleBooks.length > 0 ? ` · ${staleBooks.length} desatualizada(s)` : "";
  const note =
    valid.length === 1
      ? `Consenso trivial (1 casa: ${valid[0].book})${staleNote}.`
      : `Consenso robusto (mediana + média ponderada) de ${valid.length} casas; dispersão ${(SIDE_KEYS.reduce((s, k) => s + dispersion[k], 0) / 3 * 100).toFixed(1)} p.p.${staleNote}.`;

  return {
    fair,
    medianFair,
    consensusOdds,
    avgOverround: Number(overroundSum.toFixed(4)),
    bookCount: valid.length,
    dispersion,
    outliersLong,
    outliersShort,
    staleBooks,
    note,
  };
}

/**
 * Separa matematicamente a análise em probabilidade justa e a comparação
 * relativa de odds decimais (corrige a mistura anterior em `offeredFairApprox`).
 */
export function isOddsOutOfLine(
  consensus: MultiBookConsensus,
  side: MarketSide,
  offeredOdds: number,
  {
    minZ = 1.0,
    minAbsProb = 0.02,
    minRelOddsDiff = 0.035,
    offeredFullOdds,
  }: {
    minZ?: number;
    minAbsProb?: number;
    minRelOddsDiff?: number;
    /** Quando disponível, permite remoção de margem exata da casa candidata. */
    offeredFullOdds?: { home: number; draw: number; away: number } | null;
  } = {}
): {
  outOfLine: boolean;
  direction: "long" | "short" | "inline";
  z: number | null;
  probEdgeVsMedian: number;
  oddsRelDiff: number;
  valueOverFairPrice: boolean;
} {
  if (!Number.isFinite(offeredOdds) || offeredOdds <= 1) {
    return {
      outOfLine: false,
      direction: "inline",
      z: null,
      probEdgeVsMedian: 0,
      oddsRelDiff: 0,
      valueOverFairPrice: false,
    };
  }

  // 1. Análise de probabilidade justa (usando tripla exata se fornecida; senão implícita bruta sem misturar overround alheio)
  const fairRef = consensus.medianFair?.[side] ?? consensus.fair[side];
  const exactFair = offeredFullOdds ? removeMarginMultiplicative(offeredFullOdds) : null;
  const candidateProb = exactFair ? exactFair[side] : 1 / offeredOdds;
  // Positivo = casa oferece odd mais longa do que a probabilidade justa mediana implica
  const probEdgeVsMedian = Number((fairRef - candidateProb).toFixed(4));
  const sigma = consensus.dispersion[side];
  const z = sigma > 1e-6 ? Number((probEdgeVsMedian / sigma).toFixed(3)) : null;

  // 2. Análise separada de odds decimais relativas
  const consOdd = consensus.consensusOdds[side];
  const oddsRelDiff = consOdd > 1 ? Number((offeredOdds / consOdd - 1).toFixed(4)) : 0;

  // Valor real contra preço justo estimado: E[return] = p_justa * odd_oferecida - 1 > 0
  const valueOverFairPrice = fairRef * offeredOdds > 1.005;

  const probLong = probEdgeVsMedian >= minAbsProb || (z !== null && z >= minZ);
  const probShort = probEdgeVsMedian <= -minAbsProb || (z !== null && z <= -minZ);
  const oddsLong = oddsRelDiff >= minRelOddsDiff;
  const oddsShort = oddsRelDiff <= -minRelOddsDiff;

  if (probLong && (oddsLong || exactFair !== null || valueOverFairPrice)) {
    return { outOfLine: true, direction: "long", z, probEdgeVsMedian, oddsRelDiff, valueOverFairPrice };
  }
  if (probShort || (oddsShort && !probLong)) {
    return { outOfLine: true, direction: "short", z, probEdgeVsMedian, oddsRelDiff, valueOverFairPrice };
  }
  if (oddsLong && valueOverFairPrice) {
    return { outOfLine: true, direction: "long", z, probEdgeVsMedian, oddsRelDiff, valueOverFairPrice };
  }
  return { outOfLine: false, direction: "inline", z, probEdgeVsMedian, oddsRelDiff, valueOverFairPrice };
}

export type OddsSnapshotPoint = {
  league: string;
  market: string;
  book: string;
  openingOdds: number;
  currentOdds: number;
  closingOdds?: number | null;
  fairConsensusOdds?: number | null;
  observedAt?: string;
};

export type OddsMovementClassification = {
  kind: "normal" | "significant_steam" | "significant_drift" | "clv_positive" | "clv_negative";
  openingToCurrentPct: number;
  currentToClosingPct: number | null;
  impliedProbShiftPp: number;
  note: string;
};

/** Separa movimentos normais de ruído de movimentos significativos (steam/drift) e CLV. */
export function classifyOddsMovement(
  openingOdds: number,
  currentOdds: number,
  closingOdds?: number | null,
  significantThresholdPct = 0.045
): OddsMovementClassification {
  if (!Number.isFinite(openingOdds) || openingOdds <= 1 || !Number.isFinite(currentOdds) || currentOdds <= 1) {
    return {
      kind: "normal",
      openingToCurrentPct: 0,
      currentToClosingPct: null,
      impliedProbShiftPp: 0,
      note: "Odds inválidas para cálculo de movimento.",
    };
  }
  const openingToCurrentPct = Number(((currentOdds - openingOdds) / openingOdds).toFixed(4));
  const impliedProbShiftPp = Number(((1 / currentOdds - 1 / openingOdds) * 100).toFixed(2));
  const currentToClosingPct =
    typeof closingOdds === "number" && Number.isFinite(closingOdds) && closingOdds > 1
      ? Number(((closingOdds - currentOdds) / currentOdds).toFixed(4))
      : null;

  if (currentToClosingPct !== null && Math.abs(currentToClosingPct) >= significantThresholdPct) {
    return {
      kind: currentToClosingPct < 0 ? "clv_positive" : "clv_negative",
      openingToCurrentPct,
      currentToClosingPct,
      impliedProbShiftPp,
      note:
        currentToClosingPct < 0
          ? `Fecho baixou ${(Math.abs(currentToClosingPct) * 100).toFixed(1)}% face à entrada (CLV positivo).`
          : `Fecho subiu ${(currentToClosingPct * 100).toFixed(1)}% face à entrada (CLV negativo).`,
    };
  }
  if (openingToCurrentPct <= -significantThresholdPct) {
    return {
      kind: "significant_steam",
      openingToCurrentPct,
      currentToClosingPct,
      impliedProbShiftPp,
      note: `Steam relevante: odd caiu ${(Math.abs(openingToCurrentPct) * 100).toFixed(1)}% (+${impliedProbShiftPp.toFixed(1)} p.p.).`,
    };
  }
  if (openingToCurrentPct >= significantThresholdPct) {
    return {
      kind: "significant_drift",
      openingToCurrentPct,
      currentToClosingPct,
      impliedProbShiftPp,
      note: `Drift relevante: odd subiu ${(openingToCurrentPct * 100).toFixed(1)}% (${impliedProbShiftPp.toFixed(1)} p.p.).`,
    };
  }
  return {
    kind: "normal",
    openingToCurrentPct,
    currentToClosingPct,
    impliedProbShiftPp,
    note: "Movimento dentro da banda normal de ruído.",
  };
}

/** Identifica casas com preços sistematicamente desfasados face ao consenso justo. */
export function evaluateBookmakerSystematicLag(
  observations: Array<{ book: string; offeredOdds: number; consensusFairOdds: number }>
): Array<{
  book: string;
  samples: number;
  meanRelDiff: number;
  absMeanLag: number;
  laggingSide: "long_biased" | "short_biased" | "aligned";
}> {
  const grouped = new Map<string, number[]>();
  for (const obs of observations) {
    if (!obs.book || obs.offeredOdds <= 1 || obs.consensusFairOdds <= 1) continue;
    const rel = obs.offeredOdds / obs.consensusFairOdds - 1;
    const list = grouped.get(obs.book) ?? [];
    list.push(rel);
    grouped.set(obs.book, list);
  }
  return [...grouped.entries()]
    .map(([book, diffs]) => {
      const meanRelDiff = diffs.reduce((s, d) => s + d, 0) / diffs.length;
      const absMeanLag = diffs.reduce((s, d) => s + Math.abs(d), 0) / diffs.length;
      const laggingSide: "long_biased" | "short_biased" | "aligned" =
        diffs.length >= 5 && meanRelDiff >= 0.025
          ? "long_biased"
          : diffs.length >= 5 && meanRelDiff <= -0.025
            ? "short_biased"
            : "aligned";
      return {
        book,
        samples: diffs.length,
        meanRelDiff: Number(meanRelDiff.toFixed(4)),
        absMeanLag: Number(absMeanLag.toFixed(4)),
        laggingSide,
      };
    })
    .sort((a, b) => b.absMeanLag - a.absMeanLag);
}

/** Resume histórico de movimentos de odds por competição e mercado. */
export function summarizeOddsMovementHistory(
  points: OddsSnapshotPoint[],
  significantThresholdPct = 0.045
): Array<{
  key: string;
  league: string;
  market: string;
  samples: number;
  significantCount: number;
  avgMovePct: number;
  avgClvPct: number | null;
}> {
  const byKey = new Map<
    string,
    { league: string; market: string; n: number; sig: number; moveSum: number; clvSum: number; clvN: number }
  >();
  for (const pt of points) {
    const cls = classifyOddsMovement(pt.openingOdds, pt.currentOdds, pt.closingOdds, significantThresholdPct);
    const key = `${pt.league}|${pt.market}`;
    const agg = byKey.get(key) ?? {
      league: pt.league,
      market: pt.market,
      n: 0,
      sig: 0,
      moveSum: 0,
      clvSum: 0,
      clvN: 0,
    };
    agg.n += 1;
    if (cls.kind !== "normal") agg.sig += 1;
    agg.moveSum += cls.openingToCurrentPct;
    if (cls.currentToClosingPct !== null) {
      // CLV positivo quando fecho < odd de entrada
      agg.clvSum += -cls.currentToClosingPct;
      agg.clvN += 1;
    }
    byKey.set(key, agg);
  }
  return [...byKey.entries()]
    .map(([key, agg]) => ({
      key,
      league: agg.league,
      market: agg.market,
      samples: agg.n,
      significantCount: agg.sig,
      avgMovePct: Number((agg.moveSum / agg.n).toFixed(4)),
      avgClvPct: agg.clvN > 0 ? Number((agg.clvSum / agg.clvN).toFixed(4)) : null,
    }))
    .sort((a, b) => b.samples - a.samples);
}

/**
 * A partir de uma única cotação (fluxo atual da app), constrói um "consenso"
 * compatível para APIs que esperam MultiBookConsensus.
 */
export function singleBookAsConsensus(
  odds: { home: number; draw: number; away: number },
  book = "primary"
): MultiBookConsensus | null {
  return buildMultiBookConsensus([{ book, ...odds, reliability: 0.7 }]);
}
