/**
 * Ajustes de xG / npxG e dependência do guarda-redes (ideias #5 e #14).
 * Funções puras — integráveis no motor quando o feed fornecer os campos.
 */

export type XgBreakdown = {
  /** Expected goals totais (inclui penáltis). */
  xg: number;
  /** Expected goals de penáltis (0 se desconhecido). */
  xgPenalties?: number | null;
  /** Remates / ocasiões não-penálti se disponível. */
  npxg?: number | null;
};

export type NpxgResult = {
  /** xG de jogo aberto (sem penáltis). */
  npxg: number;
  /** Fração do xG total que vem de penáltis. */
  penaltyShare: number;
  /** Fator de escala sugerido para força ofensiva (1 = sem ajuste). */
  attackScale: number;
  note: string;
};

/**
 * Separa penáltis do fluxo normal.
 * Quando só existe xG total, assume penaltyShare=0 (sem inventar).
 */
export function computeNpxg(input: XgBreakdown): NpxgResult {
  const xg = Number.isFinite(input.xg) ? Math.max(0, input.xg) : 0;
  if (typeof input.npxg === "number" && Number.isFinite(input.npxg) && input.npxg >= 0) {
    const npxg = Math.min(input.npxg, xg || input.npxg);
    const penaltyShare = xg > 0 ? Math.max(0, (xg - npxg) / xg) : 0;
    // Penaliza ligeiramente equipas cujo xG depende muito de penáltis
    const attackScale = penaltyShare > 0.25 ? 1 - 0.15 * (penaltyShare - 0.25) : 1;
    return {
      npxg,
      penaltyShare,
      attackScale: Math.max(0.85, Math.min(1, attackScale)),
      note:
        penaltyShare > 0.2
          ? `npxG ${npxg.toFixed(2)} (${(penaltyShare * 100).toFixed(0)}% do xG via penáltis).`
          : `npxG ${npxg.toFixed(2)} alinhado com o fluxo de jogo.`,
    };
  }
  const pen = typeof input.xgPenalties === "number" && Number.isFinite(input.xgPenalties)
    ? Math.max(0, input.xgPenalties)
    : 0;
  const npxg = Math.max(0, xg - pen);
  const penaltyShare = xg > 0 ? pen / xg : 0;
  const attackScale = penaltyShare > 0.25 ? 1 - 0.15 * (penaltyShare - 0.25) : 1;
  return {
    npxg,
    penaltyShare,
    attackScale: Math.max(0.85, Math.min(1, attackScale)),
    note:
      pen > 0
        ? `npxG estimado ${npxg.toFixed(2)} (xG ${xg.toFixed(2)} − pen ${pen.toFixed(2)}).`
        : `npxG = xG ${xg.toFixed(2)} (sem dados de penáltis).`,
  };
}

export type GoalkeeperSample = {
  /** Post-shot xG enfrentado. */
  psxg: number;
  /** Golos sofridos no mesmo período. */
  goalsConceded: number;
  /** Minutos ou jogos (para amostra mínima). */
  sampleSize: number;
};

export type GoalkeeperIndex = {
  /** PSxG − golos sofridos (>0 = GR acima do esperado). */
  delta: number;
  /** Fiabilidade 0–1 consoante amostra. */
  reliability: number;
  /** Fator defensivo sugerido se o GR titular sair (1 = neutro). */
  defenseScaleIfAbsent: number;
  note: string;
};

/**
 * Índice de dependência do guarda-redes.
 * Se o titular estiver a sobre-render (delta alto), a ausência deve
 * piorar a projeção defensiva (defenseScaleIfAbsent > 1 nos golos sofridos esperados).
 */
export function goalkeeperDependenceIndex(sample: GoalkeeperSample): GoalkeeperIndex {
  const psxg = Number.isFinite(sample.psxg) ? sample.psxg : 0;
  const gc = Number.isFinite(sample.goalsConceded) ? sample.goalsConceded : 0;
  const n = Number.isFinite(sample.sampleSize) ? Math.max(0, sample.sampleSize) : 0;
  const delta = psxg - gc;
  const reliability = n <= 0 ? 0 : Math.min(1, n / 12);
  // delta positivo forte → GR salva muito → ausência dói mais
  let defenseScaleIfAbsent = 1;
  if (reliability >= 0.4 && delta > 1.5) {
    defenseScaleIfAbsent = 1 + Math.min(0.12, (delta - 1.5) * 0.03) * reliability;
  } else if (reliability >= 0.4 && delta < -1.5) {
    // GR abaixo do esperado: titular a sair pode até melhorar ligeiramente
    defenseScaleIfAbsent = 1 - Math.min(0.08, (-delta - 1.5) * 0.02) * reliability;
  }
  return {
    delta,
    reliability,
    defenseScaleIfAbsent: Math.max(0.9, Math.min(1.15, defenseScaleIfAbsent)),
    note:
      n < 5
        ? "Amostra de GR insuficiente — sem ajuste."
        : delta > 0.5
          ? `GR acima do esperado (Δ ${delta.toFixed(2)}); ausência aumenta risco defensivo.`
          : delta < -0.5
            ? `GR abaixo do esperado (Δ ${delta.toFixed(2)}).`
            : `GR próximo do esperado (Δ ${delta.toFixed(2)}).`,
  };
}

/**
 * Aplica escalas ofensiva/defensiva a lambdas de Poisson simples.
 */
export function scalePoissonLambdas(
  homeAttack: number,
  awayAttack: number,
  opts: {
    homeAttackScale?: number;
    awayAttackScale?: number;
    homeDefenseScale?: number;
    awayDefenseScale?: number;
  } = {}
): { home: number; away: number } {
  const ha = Math.max(0.05, homeAttack * (opts.homeAttackScale ?? 1) * (opts.awayDefenseScale ?? 1));
  const aa = Math.max(0.05, awayAttack * (opts.awayAttackScale ?? 1) * (opts.homeDefenseScale ?? 1));
  return { home: ha, away: aa };
}
