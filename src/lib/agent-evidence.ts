/**
 * O que cada agente acrescenta, medido em 21 890 jogos de 13 ligas (jul/2021 a set/2026).
 *
 * Estes agentes votaram no favorito do mercado em 80% ou mais dos seus votos: repetem uma informação
 * que o preço já tem. No consenso contam juntos como uma única família, para que dezenas de cópias da
 * mesma opinião não pareçam dezenas de confirmações. Ver docs/AGENT_ARCHITECTURE.md.
 */
const FAVOURITE_FOLLOWERS: ReadonlySet<string> = new Set([
  "auto-anti-trap-meta-supervisor", "auto-asian-ah-quarter-split", "auto-both-score-chaos-guard",
  "auto-cards-discipline-tension", "auto-consensus-convergence-audit", "auto-corner-differential-pressure",
  "auto-corners-line-over-under", "auto-corners-setpiece-pace", "auto-double-chance-draw-shield",
  "auto-double-chance-safety", "auto-elo-poisson-confluence", "auto-entropy-precision-gate",
  "auto-european-handicap-ceiling", "auto-extreme-edge-skeptic", "auto-favorite-margin-gap",
  "auto-first-goal-leverage", "auto-form-streak-polarity", "auto-goal-dominance-ratio",
  "auto-handicap-spread-value", "auto-historical-sample-floor", "auto-home-clean-sheet-shield",
  "auto-home-fortress", "auto-implied-odds-tier", "auto-kelly-fraction-stability", "auto-kelly-risk-sizing",
  "auto-market-model-convergence", "auto-multi-model-quorum", "auto-no-coinflip-guard", "auto-scoring-floor",
  "auto-shin-favorite-longshot-filter", "auto-sot-efficiency-edge", "auto-sot-finishing-volume",
  "auto-tail-edge-guard", "auto-team-total-over15-edge", "auto-underdog-value-guard", "auto-vig-health",
  "auto-win-to-nil-specialist", "auto-xpts-alignment", "auto-zip-draw-inflation", "btts-clean-sheet",
  "calibration-audit", "coherence-entropy", "evo-elo", "evo-shin", "evo-zip-weibull", "fair-market",
  "goals-totals-master", "hist-strength", "log-pool",
  // Confirmado nos jogos da própria app até 27/12/2026: votaram no favorito em 90% ou mais das vezes.
  "auto-goalscorer-xg-concentration", "auto-multi-market-goals-bias", "auto-ou-implied-tempo", "auto-poisson-share", "auto-ppg-pace-gap",
  "auto-scorer-anytime-value", "auto-spread-alignment", "auto-standings-ppg-dominance", "auto-zero-zero-guard", "handicap-dnb-specialist", "xg-diff",
]);

/**
 * Agentes que leem os mesmos dados e deram o mesmo voto em 95% ou mais dos jogos em que ambos falaram (109 jogos da app).
 * Contam como uma voz: cinco leituras dos últimos resultados não são cinco confirmações.
 */
const VOICES: Readonly<Record<string, readonly string[]>> = {
  "Últimos resultados": ["weighted-form", "auto-form-momentum-slope", "auto-win-rate-asymmetry", "auto-loss-resistance-index", "auto-defensive-tightness"],
  "Golos recentes": ["last-five-goals", "auto-gd-per-match-gap", "auto-recent-attack-defense-l5", "auto-attacking-surge", "auto-attack-defense-mismatch", "auto-tactical-counter-fit"],
  "Classificação": ["standings", "auto-table-tier-gap", "auto-season-goal-balance", "auto-standings-gd-trend", "auto-goal-diff-rank-harmony", "auto-spread-implied-dominance"],
  "Movimento da odd": ["line-steam", "auto-closing-steam-strength", "auto-steam-persistence-check"],
  "Onze inicial": ["auto-lineup-attack-delta", "auto-lineup-xg-recalc-delta"],
  "Finalização": ["evo-finishing-regression", "auto-finishing-regression-guard"],
};
const VOICE_OF = new Map(Object.entries(VOICES).flatMap(([voice, ids]) => ids.map((id) => [id, voice] as const)));
/** O nome da voz a que o agente pertence; `null` quando fala sozinho. */
export const voiceOf = (agentId: string): string | null => VOICE_OF.get(agentId) ?? null;

/**
 * Agentes que deram sempre o mesmo voto de outro nos jogos já fechados. As contas deles continuam a servir de travão por
 * dentro, mas não aparecem nem se registam como se fossem mais uma opinião. À direita, o que fica.
 */
const ECHO_OF: Readonly<Record<string, string>> = {
  "auto-extreme-edge-skeptic": "fair-market", "auto-historical-sample-floor": "fair-market", "auto-market-model-convergence": "fair-market", "auto-spread-alignment": "fair-market",
  "auto-underdog-value-guard": "fair-market", "evo-shin": "fair-market", "evo-zip-weibull": "fair-market", "log-pool": "fair-market",
  "calibration-audit": "hist-strength", "auto-scoring-floor": "auto-home-clean-sheet-shield", "auto-sot-finishing-volume": "auto-sot-efficiency-edge",
};
export const isEcho = (agentId: string): boolean => Object.prototype.hasOwnProperty.call(ECHO_OF, agentId);

export const FAVOURITE_FAMILY = "seguem o favorito";

export const followsFavourite = (agentId: string): boolean => FAVOURITE_FOLLOWERS.has(agentId);

/** Família usada para contar votos: os que repetem o favorito formam uma só, e os que leem os mesmos dados também. */
export const votingFamily = (vote: { id?: string; family?: string }): string =>
  vote.id && followsFavourite(vote.id) ? FAVOURITE_FAMILY : (vote.id && voiceOf(vote.id)) || (vote.family || "geral").toLowerCase();

/**
 * Mesmo quando 75% ou mais dos agentes independentes concordavam com o favorito, este ganhou 58,7% das
 * vezes contra 58,4% previstos pelo mercado: o acordo não acrescenta probabilidade.
 */
export const AGREEMENT_NOTE = "O acordo entre agentes não é a probabilidade de acertar: essa é a percentagem indicada no jogo.";

let retired: ReadonlySet<string> = new Set();
/** Agentes que a medição mandou retirar: deixam de contar votos em toda a aplicação. */
export function setRetiredAgents(ids: Iterable<string>): void { retired = new Set(ids); }
export const isRetiredAgent = (id: string): boolean => retired.has(id);
