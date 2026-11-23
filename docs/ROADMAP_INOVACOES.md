# Marb0r0 Bets — Plano e Arquitetura das 100 Ideias de Prognóstico

## Regras de Integridade e Validação Ativas

- O scanner pré-jogo apenas avalia encontros futuros com odds 1X2 completas, válidas, margem plausível (0%–18%) e odd > 1,40.
- O conselho de **12 agentes especialistas por encontro** audita modelo histórico Dixon–Coles, forma ponderada (PPG), diferencial xG, mercado justo sem margem, consenso Log-Pool, +EV & ¼-Kelly, classificação oficial, golos reais dos últimos 5 jogos, movimento de linha, baixas médicas, coerência/entropia e calibração.
- Sempre que **mais de 75% dos agentes votantes decisivos** convergem numa seleção (com quórum mínimo de 4 votos decisivos e ≥ 3 votos na seleção líder), o jogo é sinalizado automaticamente nos painéis **Consenso > 75% dos Agentes** (mesmo antes da publicação final de odds, indicando explicitamente quando faltam cotações).
- Jogos **em direto** integram o **11 inicial**, banco de suplentes, formação tática e timeline classificada (golos, cartões amarelos, vermelhos, substituições e VAR), ajustando o modelo Poisson live em função de expulsões e ritmo de remates enquadrados.
- Zero fabricação de dados: odds, lesões, escalações e eventos provêm exclusivamente dos feeds reais consultados.

## Melhorias implementadas (sessão recente)

1. **Pesos dinâmicos de agentes** — `reliabilityFromScore` conservador; `buildFamilyReliabilityMap` / consenso ponderado por família.
2. **Quality gates** — cautions por faixa de histórico (12 / 20 / 30).
3. **CLV** — `bet-ledger-clv.ts` + painel em Desempenho + export CSV.
4. **Notificações locais** — `app-notifications.ts`, toggle no header, tips A+/A no scanner.
5. **Closing odds local** — `captureClosingOdds` / `captureClosingFromMatches` / `computeMarketClv`; tick no scanner e módulo `live-side-effects`.
6. **Live side-effects** — `runClosingCaptureTick` + `notifyGoalEvent` para alertas de golo (opcional).
7. **Testes** — `agent-quality`, `bet-ledger-clv`, `app-notifications`, `closing-line`, `live-side-effects`.

## Catálogo Estruturado de 100 Inovações

A lista completa das **100 ideias estruturadas** está implementada no módulo `src/lib/innovations.ts` (10 pilares × 10 inovações concretas, com estado honesto entre `Implementada` e `Em evolução`) e acessível diretamente na secção **Modelos e auditoria → 100 Ideias**:

1. **Modelação Estatística e Golos** (Ideias #1–#10)
2. **Dados de Jogadores, 11 Iniciais e Baixas** (Ideias #11–#20)
3. **Motor Em Direto (Live) e Tempo Real** (Ideias #21–#30)
4. **Microestrutura de Odds e Closing Line** (Ideias #31–#40)
5. **Conselho de Agentes e Consenso >75%** (Ideias #41–#50)
6. **Gestão de Banca, Risco e Kelly** (Ideias #51–#60)
7. **Calibração, Auditoria e Backtesting** (Ideias #61–#70)
8. **Contexto Tático, Calendário e Fadiga** (Ideias #71–#80)
9. **Multi-Desporto (Ténis, NBA, F1, CS2)** (Ideias #81–#90)
10. **Pipeline de Dados, Qualidade e UX** (Ideias #91–#100)
