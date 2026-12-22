import type { AgentConsensusVote } from "./agent-engine.ts";

export type AutonomousRegistryEntry = {
  id: string;
  name: string;
  phase: "pregame" | "live";
  family: string;
  source: "src/lib/autonomous-agents.ts";
  execution: "conditional";
};

export const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

export const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

export const pick1X2 = (h: number, d: number, a: number): "1" | "X" | "2" =>
  h >= d && h >= a ? "1" : d >= a ? "X" : "2";

export const waitingVote = (
  id: string,
  agent: string,
  family: string,
  reason: string
): AgentConsensusVote => ({
  id,
  agent,
  family,
  status: "waiting",
  vote: "neutro",
  confidence: 0,
  reason,
});

export const executedVote = (
  id: string,
  agent: string,
  family: string,
  vote: "1" | "X" | "2" | "neutro",
  confidence: number,
  reason: string
): AgentConsensusVote => ({
  id,
  agent,
  family,
  status: "executed",
  vote,
  confidence: vote === "neutro" ? Math.min(0.5, Math.max(0, confidence)) : Number(clamp(confidence, 0.35, 0.94).toFixed(3)),
  reason,
});

/** Canonical inventory of all 158 autonomous runtime specialists (100 pre-match + 58 live). */
export const AUTONOMOUS_RUNTIME_SPECS: AutonomousRegistryEntry[] = [
  // Pre-match (100 across 7 domains)
  // 1. Modelo de golos (24)
  { id: "auto-poisson-share", name: "Quota Ofensiva Poisson (Casa/Fora)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-xpts-alignment", name: "Expectativa de Pontos (xPTS)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-blowout-margin", name: "Risco de Diferença >= 2 Golos", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-zero-zero-guard", name: "Radar de Empate Nulo (0–0)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-draw-equilibrium", name: "Simetria Tática de Empate", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-attack-defense-mismatch", name: "Desequilíbrio Ataque vs Defesa", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-scoring-floor", name: "Capacidade Mínima de Golo (Team >0.5)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-multi-market-goals-bias", name: "Coerência Golos–Resultado (O/U × 1X2)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-dixon-coles-lowscore", name: "Correção Dixon–Coles em Placares Baixos", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-skellam-win-margin", name: "Distribuição Skellam de Margem Líquida", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-home-clean-sheet-shield", name: "Assimetria de Baliza Inviolada", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-both-score-chaos-guard", name: "Filtro Anti-Caos BTTS em Favoritos", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-goal-dominance-ratio", name: "Rácio Estrutural de Domínio xG", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-double-chance-safety", name: "Segurança Estrutural Dupla Hipótese (1X/X2)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-elo-poisson-confluence", name: "Confluência Elo Histórico × Poisson", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-zip-draw-inflation", name: "Inflação Zero-Inflated (ZIP) de Empates", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-first-goal-leverage", name: "Vantagem de Primeiro Golo Esperado", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-variance-coefficient-golos", name: "Controlo de Variância & Dispersão Weibull", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-corners-setpiece-pace", name: "Cantos & Pressão de Flanco", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-sot-finishing-volume", name: "Volume & Enquadramento de Remates", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-european-handicap-ceiling", name: "Teto de Handicap Europeu (-1/+1)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-team-total-over15-edge", name: "Produção Ofensiva Individual (+1,5 Golos)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-win-to-nil-specialist", name: "Especialista Vitória Sem Sofrer (Win to Nil)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-btts-symmetry-profile", name: "Perfil de Simetria Ambas Marcam (BTTS)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 2. Forma e contexto (17)
  { id: "auto-form-momentum-slope", name: "Inclinação Recente da Forma (3j vs 5j)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-home-fortress", name: "Fator Casa Consistente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-away-resilience", name: "Resiliência Forasteira", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-gd-per-match-gap", name: "Diferencial de Golos por Jogo (L5)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-defensive-tightness", name: "Solidez Defensiva Recente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-attacking-surge", name: "Explosão Ofensiva Recente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-season-goal-balance", name: "Balanço Ofensivo/Defensivo da Época", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-congested-14d-load", name: "Carga de Calendário (14 Dias)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-win-rate-asymmetry", name: "Assimetria de Taxa de Vitória Recente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-loss-resistance-index", name: "Índice de Invencibilidade & Pontos Seguros", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-form-streak-polarity", name: "Polaridade de Sequência Ativa", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-recent-attack-defense-l5", name: "Cruzamento L5 Ofensivo vs Defensivo", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-clean-sheet-l5-trend", name: "Disciplina Defensiva Últimos 5 Jogos", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-rest-recovery-edge", name: "Diferencial de Recuperação (<72h vs Descanso)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-h2h-derby-stability", name: "Estabilidade Histórica H2H & Clássicos", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-corner-differential-pressure", name: "Assimetria de Cantos Pró/Contra", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-corners-line-over-under", name: "Auditor de Linha Over/Under de Cantos", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 3. Mercados e preços (17)
  { id: "auto-vig-health", name: "Auditoria de Liquidez e Margem", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-favorite-margin-gap", name: "Margem Líquida do Favorito Justo", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-closing-steam-strength", name: "Velocidade do Steam (Abertura→Fecho)", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-ou-implied-tempo", name: "Pressão da Linha O/U no 1X2", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-spread-alignment", name: "Alinhamento Spread ESPN vs 1X2", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-underdog-value-guard", name: "Filtro Anti-Armadilha de Zebra", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-shin-favorite-longshot-filter", name: "Correção Shin de Viés Favorito–Azarão", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-implied-odds-tier", name: "Qualificação de Patamar de Odd (>1,40)", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-market-model-convergence", name: "Convergência Justa Modelo–Mercado", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-ev-threshold-margin", name: "Auditor de Margem EV Líquida (+2%)", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-fair-draw-compression", name: "Compressão de Preço do Empate Justo", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-spread-implied-dominance", name: "Dominância Implícita do Handicap Asiático", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-steam-persistence-check", name: "Confirmação Unidirecional de Linha", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-double-chance-draw-shield", name: "Escudo de Dupla Hipótese 1X/X2", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-handicap-spread-value", name: "Leitura de Spread & Handicap Asiático", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-asian-ah-quarter-split", name: "Decomposição Asiática Quarto (-0.25/-0.75)", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-espn-total-line-ev", name: "Edge na Linha Over/Under Oficial ESPN", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 4. Tática e alinhamentos (15)
  { id: "auto-ppg-pace-gap", name: "Ritmo de Pontuação da Época (PPG Tabela)", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-table-tier-gap", name: "Separação de Escalões na Tabela", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-standings-gd-trend", name: "Tendência Líquida de Saldo na Liga", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-midtable-draw-trap", name: "Armadilha de Equilíbrio a Meio da Tabela", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-formation-tempo-bias", name: "Perfil Tático das Formações Oficiais", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-tactical-counter-fit", name: "Encaixe Tático Transição vs Posse", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-standings-ppg-dominance", name: "Dominância Combinada PPG + Posição", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-goal-diff-rank-harmony", name: "Coerência Ranking × Diferencial de Golos", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-tactical-motivation-stakes", name: "Urgência Competitiva & Objetivos de Tabela", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-two-leg-tie-context", name: "Gestão de Eliminatória em 2.ª Mão", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-weather-goal-drag", name: "Atrito Meteorológico na Produção de Golos", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-cards-discipline-tension", name: "Índice de Disciplina & Cartões", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-card-referee-derby-multiplier", name: "Multiplicador de Tensão & Dérbi em Cartões", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-sot-efficiency-edge", name: "Eficiência de Remates Enquadrados Pré-Jogo", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-cards-foul-aggression-pre", name: "Exposição a Cartões por Pressão & Atrito", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 5. Jogadores e disponibilidade (10)
  { id: "auto-injury-severity-ratio", name: "Rácio de Baixas Médicas (Casa/Fora)", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-lineup-attack-delta", name: "Impacto Ofensivo do Onze Confirmado", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-bench-impact-depth", name: "Qualidade de Opções no Banco", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-roster-continuity", name: "Estabilidade de Plantel & Ausências", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-lineup-xg-recalc-delta", name: "Desvio xG Pós-Anúncio do 11 Inicial", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-injury-market-divergence", name: "Cruzamento Baixas Clínicas vs Preço", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-squad-depth-resilience", name: "Resiliência do Banco sob Desgaste", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-finishing-regression-guard", name: "Guarda de Regressão de Finalização", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-goalscorer-xg-concentration", name: "Concentração de xG nos Marcadores", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-scorer-anytime-value", name: "Perfil de Valor em Marcador a Qualquer Momento", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 6. Risco e decisão (8)
  { id: "auto-tail-edge-guard", name: "Controlo de Risco de Cauda & Odd Mínima", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-kelly-risk-sizing", name: "Filtro de Exposição Kelly & Dispersão", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-no-coinflip-guard", name: "Veto Anti-Coinflip (Margem Insuficiente)", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-extreme-edge-skeptic", name: "Cepticismo de Edge Extremo (Anti-Erro)", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-historical-sample-floor", name: "Piso Mínimo de Amostra Histórica", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-consensus-convergence-audit", name: "Auditoria de Convergência Pré-Jogo", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-entropy-precision-gate", name: "Porta de Entropia de Shannon (Clareza)", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-kelly-fraction-stability", name: "Estabilidade Fracional de Banca", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 7. Aprendizagem e validação (9)
  { id: "auto-brier-league-guard", name: "Guarda Histórica de Brier na Liga", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-multi-model-quorum", name: "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-league-market-brier-check", name: "Verificação de Calibração Liga × Mercado", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-global-brier-momentum", name: "Tendência Global da Janela Brier", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-temperature-scaling-guard", name: "Supervisor de Escala de Temperatura", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-specialist-weight-alignment", name: "Alinhamento com Pesos Reforçados", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-anti-trap-meta-supervisor", name: "Meta-Supervisor Anti-Armadilha", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-agent-stats-family-router", name: "Roteador por Estatística Empírica das Famílias", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-specialist-brier-selector", name: "Seletor Calibrado de Especialistas Multi-Mercado", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // Live (58 across 6 domains)
  // 1. Ritmo live (19)
  { id: "auto-live-xg-residual", name: "Diferencial xG vs Marcador (Regressão)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-shot-volume", name: "Volume Bruto de Finalização Live", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-sot-precision", name: "Precisão de Enquadramento à Baliza", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-possession-utility", name: "Posse Útil vs Esterilidade", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-momentum-10m", name: "Aceleração nos Últimos 10 Minutos", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-box-pressure", name: "Pressão na Área (Cantos + Remates)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-tempo-autocorr", name: "Ritmo Composto xG/Minuto vs Prior", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-xg-per-shot", name: "Qualidade Média por Remate (xG/Remate)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-danger-ratio", name: "Rácio de Ameaça Enquadrada + Cantos", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-territory-lock", name: "Domínio Territorial & Posse Ofensiva", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-clinical-finishing", name: "Eficácia Clínica vs Desperdício Live", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-counterattack-threat", name: "Ameaça em Transição (Remates c/ Menor Posse)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-early-tempo-surge", name: "Arranque Intenso Inicial (15'–35')", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-second-half-pressure", name: "Pressão Acumulada na 2.ª Parte", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-redcard-man-advantage", name: "Assimetria Numérica (Expulsões)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-keeper-workload", name: "Carga Defensiva & Defesa de Guarda-Redes", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-corners-velocity", name: "Cadência Real de Cantos Live", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-sot-conversion-gap", name: "Qualidade & Eficiência de Remates Enquadrados", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-corners-race-advantage", name: "Corrida de Cantos & Pressão Territorial Live", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 2. Modelo de golos (13)
  { id: "auto-live-bayesian-shrinkage", name: "Ponderação Bayesiana Prior vs Live", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-over-remaining", name: "Taxa de Golo Restante (+0,5 Golos)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-projected-margin", name: "Projeção Final de Margem (xG Projetado)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-next-goal-asymmetry", name: "Assimetria Instantânea de Próximo Golo", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-poisson-remaining-win", name: "Probabilidade Poisson do Tempo Restante", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-clean-sheet-hold", name: "Resistência de Baliza Inviolada Restante", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-over15-rem-pace", name: "Ritmo de Múltiplos Golos Restantes (+1,5)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-draw-decay-clock", name: "Decaimento Temporal do Empate ao Vivo", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-variance-band-margin", name: "Banda de Variância & Consolidação de Vantagem", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-pre-live-convergence", name: "Convergência Modelo Pré-Jogo × Tempo Real", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-handicap-margin-hold", name: "Sustentação de Handicap & Margem Live", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-btts-remaining-window", name: "Janela Restante de Ambas Marcam (BTTS Live)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-asian-handicap-cover", name: "Cobertura de Handicap Asiático (-0.5/+0.5) Live", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 3. Tática e alinhamentos (9)
  { id: "auto-live-halftime-shift", name: "Ajuste Tático Pós-Intervalo / 2.ª Parte", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-equalizer-urgency", name: "Urgência de Empate (Desvantagem 1 Golo)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-cushion-lock", name: "Gestão de Vantagem Segura (2+ Golos)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-late-shutdown", name: "Contenção Tática em Reta Final (75'+)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-formation-matchup", name: "Estrutura Tática Em Campo ao Vivo", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-fresh-legs-count", name: "Renovação Física (Pernas Frescas em Campo)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-game-state-park-bus", name: "Bloco Baixo Defensivo em Vantagem", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-chasing-open-space", name: "Espaço Aberto em Transição (Perseguidor)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-discipline-card-trap", name: "Armadilha Disciplinar & Risco de 2.º Amarelo", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 4. Jogadores e disponibilidade (7)
  { id: "auto-live-foul-aggression", name: "Intensidade de Faltas & Pressão Física", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-sub-offensive-delta", name: "Impacto das Substituições Ativas", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-goalscorer-on-pitch", name: "Presença de Finalizadores em Campo", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-disciplinary-suspension-risk", name: "Risco de Inferioridade Numérica Iminente", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-cards-escalation", name: "Escalada Disciplinar & Faltas em Direto", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-scorer-threat-active", name: "Ameaça Ativa dos Marcadores em Campo", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-cards-over-threshold", name: "Limiar Projetado de Cartões ao Vivo", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 5. Risco e decisão (6)
  { id: "auto-live-stoppage-volatility", name: "Risco de Descontos & Variância Tardia", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-trust-quorum", name: "Controlo de Convicção e Entropia Live", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-minute-maturity-gate", name: "Porta de Maturidade do Cronómetro Live", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-telemetry-completeness", name: "Auditoria de Completude de Telemetria Live", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-anti-trap-comeback-veto", name: "Veto Anti-Armadilha de Reviravolta Improvável", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-clock-desync-shield", name: "Escudo de Integridade Cronómetro/VAR", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // 6. Aprendizagem e validação (4)
  { id: "auto-live-category-calibrator", name: "Calibrador de Regime Live Aprendido", phase: "live", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-window-regime-check", name: "Auditoria de Janela Temporal Live", phase: "live", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-prematch-bias-carryover", name: "Transição de Calibração Pré-Jogo → Live", phase: "live", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-agent-stats-gate", name: "Filtro Empírico por Taxa de Acerto Live dos Agentes", phase: "live", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
];
