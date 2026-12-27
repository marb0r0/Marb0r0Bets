/**
 * Golos que faltam a cada equipa durante o jogo.
 *
 * golos = golos previstos antes do jogo × parte do jogo que falta × exp(ajustes)
 *
 * Coeficientes ajustados em 760 jogos (Premier League e La Liga 2015/16, dados abertos da StatsBomb) e
 * testados em 380 jogos da Serie A. Revalidados ao intervalo em 12 908 jogos de julho de 2024 a setembro de
 * 2026: o resultado mantém-se e corrigiu-se um excesso de 2% nos golos previstos. Os descontos mais longos
 * desde 2023 deixam mais golos para depois dos 85 minutos. Com odds como ponto de partida, remates, golos esperados e domínio não
 * melhoraram a previsão, por isso só contam quando não há odds. Ver docs/AGENT_ARCHITECTURE.md.
 */
export type LiveEvidence = {
  /** Vermelhos de cada equipa. */
  reds: { home: number; away: number };
  /** Golos esperados até agora. */
  xg?: { home: number; away: number } | null;
  shotsOnTarget?: { home: number; away: number } | null;
};

const REMAINING: ReadonlyArray<readonly [minute: number, share: number]> = [
  [0, 1], [15, 0.869], [30, 0.717], [45, 0.55], [60, 0.388], [75, 0.228], [85, 0.112], [90, 0.055], [93, 0.021], [96, 0.007], [100, 0],
];

/** Parte dos golos de um jogo que ainda falta marcar ao minuto dado, descontos incluídos. */
export function remainingGoalShare(minute: number): number {
  const at = Math.min(100, Math.max(0, minute));
  const next = REMAINING.findIndex(([m]) => m >= at);
  if (next <= 0) return 1;
  const [m0, s0] = REMAINING[next - 1], [m1, s1] = REMAINING[next];
  return s0 + (s1 - s0) * ((at - m0) / (m1 - m0));
}

export function remainingGoals(input: {
  prior: { home: number; away: number };
  priorSource: "odds" | "model";
  minute: number;
  score: { home: number; away: number };
  evidence: LiveEvidence;
}): { home: number; away: number } {
  const share = remainingGoalShare(input.minute);
  const played = 1 - share;
  const { reds, xg, shotsOnTarget } = input.evidence;
  const rate = (own: "home" | "away") => {
    const other = own === "home" ? "away" : "home";
    const prior = Math.max(0, input.prior[own]);
    const redGap = Math.max(-2, Math.min(2, reds[own] - reds[other]));
    const losing = input.score[own] < input.score[other] ? 1 : 0;
    // Quanto a equipa fez até agora, comparado com o que se esperava dela.
    const pace = (value: number) => Math.log((value + 1) / (prior * played + 1));
    let adjust: number;
    if (input.priorSource === "odds") {
      // Reajustado em 8 300 jogos de 43 campeonatos (dez. 2025 a jul. 2026) e confirmado nos 5 500 seguintes.
      adjust = -0.03 - 0.482 * redGap + 0.15 * losing;
    } else if (xg) {
      adjust = -0.059 - 0.472 * redGap + 0.106 * losing + 0.293 * pace(xg[own]);
    } else if (shotsOnTarget) {
      adjust = -0.058 - 0.506 * redGap + 0.098 * losing + 0.144 * pace(0.3 * shotsOnTarget[own]);
    } else {
      adjust = -0.066 - 0.515 * redGap + 0.087 * losing;
    }
    return prior * share * Math.exp(adjust);
  };
  return { home: rate("home"), away: rate("away") };
}
