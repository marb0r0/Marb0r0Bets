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
  fair: FairTriple;
  /** Média ponderada das odds decimais por lado (após filtro válido). */
  consensusOdds: { home: number; draw: number; away: number };
  bookCount: number;
  /** Desvio-padrão das probs justas por lado. */
  dispersion: FairTriple;
  /** Casas com odd significativamente acima do consenso (possível valor). */
  outliersLong: BookFairSide[];
  /** Casas com odd significativamente abaixo do consenso (linha curta / steam). */
  outliersShort: BookFairSide[];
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

export type MultiBookOptions = {
  /** Z-score mínimo para considerar outlier (default 1.25). */
  outlierZ?: number;
  /** Desvio absoluto mínimo em probabilidade para outlier (default 0.025). */
  minAbsDispersion?: number;
};

/**
 * Agrega várias cotações 1X2 num consenso justo e deteta outliers.
 */
export function buildMultiBookConsensus(
  books: BookOdds1x2[],
  opts: MultiBookOptions = {}
): MultiBookConsensus | null {
  const outlierZ = opts.outlierZ ?? 1.25;
  const minAbs = opts.minAbsDispersion ?? 0.025;

  const valid = books
    .map((b) => {
      const fair = removeMarginMultiplicative(b);
      if (!fair) return null;
      const reliability = clamp01(b.reliability ?? defaultBookReliability(b.book));
      return { book: b.book, odds: b, fair, reliability };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (!valid.length) return null;

  const weightSum = valid.reduce((s, v) => s + v.reliability, 0);
  if (weightSum <= 0) return null;

  const fair: FairTriple = { home: 0, draw: 0, away: 0 };
  const consensusOdds = { home: 0, draw: 0, away: 0 };
  for (const v of valid) {
    const w = v.reliability / weightSum;
    fair.home += w * v.fair.home;
    fair.draw += w * v.fair.draw;
    fair.away += w * v.fair.away;
    consensusOdds.home += w * v.odds.home;
    consensusOdds.draw += w * v.odds.draw;
    consensusOdds.away += w * v.odds.away;
  }
  // Renormaliza probs (float drift)
  const fs = fair.home + fair.draw + fair.away;
  if (fs > 0) {
    fair.home /= fs;
    fair.draw /= fs;
    fair.away /= fs;
  }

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
      const delta = v.fair[side] - fair[side];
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

      // Prob justa mais baixa ⇒ odd decimal mais alta ⇒ "long" (possível valor na casa)
      if (delta < -minAbs || z < -outlierZ) {
        outliersLong.push(entry);
      } else if (delta > minAbs || z > outlierZ) {
        outliersShort.push(entry);
      }
    }
  }

  const note =
    valid.length === 1
      ? `Consenso trivial (1 casa: ${valid[0].book}).`
      : `Consenso ponderado de ${valid.length} casas; dispersão média ${(SIDE_KEYS.reduce((s, k) => s + dispersion[k], 0) / 3 * 100).toFixed(1)} p.p.`;

  return {
    fair,
    consensusOdds,
    bookCount: valid.length,
    dispersion,
    outliersLong,
    outliersShort,
    note,
  };
}

/**
 * Verifica se uma odd candidata está "fora de linha" face ao consenso multi-casas.
 * Útil no scanner: só sinalizar valor se a odd disponível for outlier long
 * ou pelo menos alinhada com o consenso (não curta).
 */
export function isOddsOutOfLine(
  consensus: MultiBookConsensus,
  side: MarketSide,
  offeredOdds: number,
  {
    minZ = 1.0,
    minAbsProb = 0.02,
  }: { minZ?: number; minAbsProb?: number } = {}
): { outOfLine: boolean; direction: "long" | "short" | "inline"; z: number | null } {
  if (!Number.isFinite(offeredOdds) || offeredOdds <= 1) {
    return { outOfLine: false, direction: "inline", z: null };
  }
  const fairFromOffer = 1 / offeredOdds;
  // Aproxima margem residual usando overround do consenso odds
  const consInv =
    1 / consensus.consensusOdds.home +
    1 / consensus.consensusOdds.draw +
    1 / consensus.consensusOdds.away;
  const offeredFairApprox = fairFromOffer / (consInv > 0 ? consInv / 1 : 1);
  // Compara odds decimais diretamente com consenso do lado
  const consOdd = consensus.consensusOdds[side];
  const rel = offeredOdds / consOdd - 1;
  const sigma = consensus.dispersion[side];
  const z = sigma > 1e-6 ? (consensus.fair[side] - offeredFairApprox) / sigma : null;

  if (rel >= minAbsProb || (z !== null && z >= minZ)) {
    return { outOfLine: true, direction: "long", z };
  }
  if (rel <= -minAbsProb || (z !== null && z <= -minZ)) {
    return { outOfLine: true, direction: "short", z };
  }
  return { outOfLine: false, direction: "inline", z };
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
