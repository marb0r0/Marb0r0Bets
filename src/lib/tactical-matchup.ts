// Tactical matchup style compatibility model.
// Models 4 specific interactions without double-counting historical H2H/recent form already baked in:
// 1. High press vs short build-up
// 2. Low block vs high crossing volume
// 3. Fast transitions vs slow defensive line
// 4. Offensive set pieces vs set-piece defensive weakness
// Pure browser + Node 22 TypeScript module.

export interface TeamTacticalProfile {
  /** 0..1 intensity of high press */
  highPress: number;
  /** 0..1 reliance on playing out from the back */
  shortBuildUp: number;
  /** 0..1 tendency to sit in a deep compact block */
  lowBlock: number;
  /** 0..1 reliance on crosses into the box */
  crossingVolume: number;
  /** 0..1 threat/speed in direct transitions */
  fastTransition: number;
  /** 0..1 vulnerability/slowness of defensive line against counters */
  slowDefense: number;
  /** 0..1 attacking set-piece threat */
  setPieceAttack: number;
  /** 0..1 defensive vulnerability to set pieces */
  setPieceWeakness: number;
}

export interface TacticalInteractionDetail {
  interaction:
    | "high_press_vs_short_buildup"
    | "crossing_vs_low_block"
    | "fast_transition_vs_slow_defense"
    | "set_piece_mismatch";
  label: string;
  /** Signed advantage for home team (positive = helps home attack/suppresses away) */
  homeAdvantage: number;
  /** Signed advantage for away team */
  awayAdvantage: number;
  rawGoalDeltaHome: number;
  rawGoalDeltaAway: number;
}

export interface TacticalMatchupReport {
  interactions: TacticalInteractionDetail[];
  /** Anti-double-counting factor applied (0.25..1.0) */
  noveltyDampening: number;
  /** Bounded expected-goals multipliers to apply to Poisson lambdas */
  lambdaHomeMult: number;
  lambdaAwayMult: number;
  /** Net signed tactical delta (home - away) */
  netTacticalDelta: number;
  summary: string;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  return Math.max(0, Math.min(1, v));
}

function round(v: number, digits = 4): number {
  if (!Number.isFinite(v)) return 0;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function normalizeProfile(p: TeamTacticalProfile): TeamTacticalProfile {
  return {
    highPress: clamp01(p.highPress),
    shortBuildUp: clamp01(p.shortBuildUp),
    lowBlock: clamp01(p.lowBlock),
    crossingVolume: clamp01(p.crossingVolume),
    fastTransition: clamp01(p.fastTransition),
    slowDefense: clamp01(p.slowDefense),
    setPieceAttack: clamp01(p.setPieceAttack),
    setPieceWeakness: clamp01(p.setPieceWeakness),
  };
}

export function evaluateTacticalMatchup(
  homeRaw: TeamTacticalProfile,
  awayRaw: TeamTacticalProfile,
  options: {
    /** Number of recent H2H meetings already baked into historical ratings (anti-double-count) */
    h2hMatchesAlreadyEncoded?: number;
    /** True if both coaches stayed identical across the encoded sample */
    sameCoachesInHistory?: boolean;
  } = {},
): TacticalMatchupReport {
  const home = normalizeProfile(homeRaw);
  const away = normalizeProfile(awayRaw);

  // Anti-double-counting dampening:
  // if teams met repeatedly under the same coaches, historical data already reflects much of the clash.
  const h2h = Math.max(0, Math.floor(options.h2hMatchesAlreadyEncoded ?? 0));
  const sameCoaches = options.sameCoachesInHistory ?? true;
  const noveltyDampening = sameCoaches
    ? round(Math.max(0.25, 1 - h2h * 0.14), 2)
    : 0.9;

  // 1. High press vs short build-up (creates high turnovers / xG boost)
  const hpHome = Math.max(0, home.highPress * away.shortBuildUp - 0.25);
  const hpAway = Math.max(0, away.highPress * home.shortBuildUp - 0.25);

  // 2. Low block vs crossing volume (low block tends to absorb sterile crosses unless mismatched)
  // Negative impact when crossing team faces strong compact low block without aerial mismatch
  const cbHome = (away.lowBlock > 0.6 && home.crossingVolume > 0.6) ? -0.18 * (away.lowBlock * home.crossingVolume) : 0;
  const cbAway = (home.lowBlock > 0.6 && away.crossingVolume > 0.6) ? -0.18 * (home.lowBlock * away.crossingVolume) : 0;

  // 3. Fast transitions vs slow defensive line
  const ftHome = Math.max(0, home.fastTransition * away.slowDefense - 0.2);
  const ftAway = Math.max(0, away.fastTransition * home.slowDefense - 0.2);

  // 4. Offensive set pieces vs defensive set-piece weakness
  const spHome = Math.max(0, home.setPieceAttack * away.setPieceWeakness - 0.22);
  const spAway = Math.max(0, away.setPieceAttack * home.setPieceWeakness - 0.22);

  const interactions: TacticalInteractionDetail[] = [
    {
      interaction: "high_press_vs_short_buildup",
      label: "Pressão alta vs saída de bola curta",
      homeAdvantage: round(hpHome),
      awayAdvantage: round(hpAway),
      rawGoalDeltaHome: round(hpHome * 0.22),
      rawGoalDeltaAway: round(hpAway * 0.22),
    },
    {
      interaction: "crossing_vs_low_block",
      label: "Defesa baixa vs volume de cruzamentos",
      homeAdvantage: round(cbHome),
      awayAdvantage: round(cbAway),
      rawGoalDeltaHome: round(cbHome * 0.35),
      rawGoalDeltaAway: round(cbAway * 0.35),
    },
    {
      interaction: "fast_transition_vs_slow_defense",
      label: "Transições rápidas vs defesa lenta",
      homeAdvantage: round(ftHome),
      awayAdvantage: round(ftAway),
      rawGoalDeltaHome: round(ftHome * 0.24),
      rawGoalDeltaAway: round(ftAway * 0.24),
    },
    {
      interaction: "set_piece_mismatch",
      label: "Bolas paradas ofensivas vs fragilidade defensiva",
      homeAdvantage: round(spHome),
      awayAdvantage: round(spAway),
      rawGoalDeltaHome: round(spHome * 0.20),
      rawGoalDeltaAway: round(spAway * 0.20),
    },
  ];

  const totalRawHome = interactions.reduce((s, x) => s + x.rawGoalDeltaHome, 0) * noveltyDampening;
  const totalRawAway = interactions.reduce((s, x) => s + x.rawGoalDeltaAway, 0) * noveltyDampening;

  // Hard conservative bounds so tactical adjustments never overpower core statistical model
  const lambdaHomeMult = round(Math.max(0.85, Math.min(1.18, 1 + totalRawHome)), 4);
  const lambdaAwayMult = round(Math.max(0.85, Math.min(1.18, 1 + totalRawAway)), 4);
  const netTacticalDelta = round(totalRawHome - totalRawAway, 4);

  const summary =
    Math.abs(netTacticalDelta) < 0.02
      ? "Confronto tático equilibrado sem vantagem estrutural clara."
      : netTacticalDelta > 0
        ? `Vantagem tática para a equipa da casa (${(netTacticalDelta * 100).toFixed(1)}% em xG relativo, amortecimento ${Math.round(noveltyDampening * 100)}%).`
        : `Vantagem tática para a equipa visitante (${(Math.abs(netTacticalDelta) * 100).toFixed(1)}% em xG relativo, amortecimento ${Math.round(noveltyDampening * 100)}%).`;

  return {
    interactions,
    noveltyDampening,
    lambdaHomeMult,
    lambdaAwayMult,
    netTacticalDelta,
    summary,
  };
}
