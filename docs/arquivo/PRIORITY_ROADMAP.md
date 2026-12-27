# Marb0r0Bets — Plano de Priorização Completo

Documento operacional para melhorar **tudo**, por ordem de impacto × risco × dependências.
Última atualização: 2026-12-14.

## Princípios

1. **Não inventar edge.** Só recomendar quando o modelo supera o mercado sem margem fora da amostra.
2. **Dados antes de features.** Sem snapshots imutáveis e CLV, qualquer melhoria de modelo é opaca.
3. **Gates antes de volume.** Preferir zero picks a picks frágeis.
4. **Um pilar de cada vez.** Evitar misturar refatoração massiva de UI com mudanças de motor no mesmo PR.

---

## P0 — Integridade e confiança (fazer primeiro)

| # | Item | Porquê | Estado alvo |
|---|------|--------|-------------|
| P0.1 | Snapshots pré-evento imutáveis (todas as modalidades) | Base de qualquer calibração e backtest | Consolidar captura + liquidação |
| P0.2 | CLV no ledger em todas as entradas | Única métrica de skill que não depende do resultado | Já existe; garantir 100% cobertura |
| P0.3 | Quality gates do motor principal (≥30 jogos liga, edge ≥3pp, EV ≥2%, odd >1.40) | Reduzir picks fracos | Documentado; reforçar testes |
| P0.4 | Bloqueio multi-desporto até Brier/LogLoss > mercado | Evitar recomendações exploratórias | Já bloqueado; manter |
| P0.5 | Testes CI estáveis (`npm test` + `npm run build`) | Segurança de regressão | CI ativo |

**Critério de saída P0:** nenhum pick é emitido sem snapshot, odds verificadas e gate de evidência.

---

## P1 — Modelo de futebol (maior ROI esperado)

Itens ainda **Em evolução** com impacto Alto no catálogo de 100 ideias:

| ID | Inovação | Ação |
|----|----------|------|
| 5 | xG ajustado (npxG vs xG total) | Separar penáltis do fluxo normal; recalcular força ofensiva |
| 6 | Expected Threat (xT) / progresso último terço | Proxy de criação quando conversão está distorcida |
| 7 | Bolas paradas vs jogo corrido | Processos independentes para cantos/livres/penáltis |
| 14 | Índice de dependência do GR (PSxG − golos) | Ajuste quando titular muda |
| 35 | Consenso multi-casas (sharp proxy) | Peso maior a baixa margem quando houver várias odds |
| 36 | Dispersão entre casas / odd fora de linha | Só sinalizar valor se desvio > σ do mercado |

**Ordem de implementação sugerida:** 35 → 36 → 5 → 14 → 6 → 7.

**Critério de saída P1:** walk-forward mostra Brier/LogLoss ≤ mercado sem margem em ≥2 ligas principais, com n≥100.

---

## P2 — Live, CLV operacional e risco

| # | Item | Notas |
|---|------|-------|
| P2.1 | Closing capture em 100% dos jogos com tip | `ensureClosingForOpenTips` + `runClosingCaptureTick` |
| P2.2 | Notificações: A+/A, consenso ≥75%, golos | Já parcialmente; completar toggles e dedupe |
| P2.3 | Ajuste Poisson live por vermelho + ritmo de remates | Já implementado; validar edge cases |
| P2.4 | Portfolio Kelly correlacionado | `portfolio-risk.ts` — liga / hora / decay |
| P2.5 | Equity curve + drawdown no painel Desempenho | `equity-curve.ts` — métricas puras + UI existente |

**Critério de saída P2:** CLV médio positivo em janela rolling de 30 dias (ou abstenção explícita se amostra insuficiente).

---

## P3 — Multi-desporto (só depois de P0/P1 estáveis)

Seguir `docs/MULTISPORT_VALIDATION.md`:

1. **P0 dados** — snapshots + liquidação por modalidade  
2. **P1 modelos próprios** — um desporto de cada vez (prioridade: ténis Elo superfície → NBA ratings/pace → CS2 mapa/roster)  
3. **P2 calibração** — walk-forward, Brier/LogLoss vs mercado  
4. **P3 scanner** — edge + EV + stake 0 até elegível  

**Não desbloquear recomendações** até n≥100 e superioridade ao mercado.

---

## P4 — UX, arquitetura e dívida técnica

| Prioridade | Item | Impacto |
|------------|------|--------|
| Alta | Partir `App.tsx` (~75k) em hooks + rotas | Manutenção, HMR, testes |
| Alta | Partir `IntelligenceHub.tsx` (~150k) e `MatchXRayModal.tsx` (~75k) | Idem |
| Média | Lazy-load de painéis pesados (Challenge,Slots, Simulator) | Tempo de arranque |
| Média | Estados de loading/erro unificados por feed | Confiança do utilizador |
| Média | Persistência multi-dispositivo (#100) | Já em Neon; completar sync preferências |
| Baixa | Command palette e atalhos | Produtividade |
| Baixa | PWA offline cache seletivo | Uso móvel |

**Regra:** refatorações de UI em PRs separados dos motores estatísticos.

---

## Sequência de sprints (sugerida)

### Sprint 1 — Fundação
- [x] Documento de priorização
- [x] Quality gates alinhados + testes

### Sprint 2 — Mercado e edge
- [x] Consenso multi-casas / dispersão (35–36)
- [x] CLV coverage no relatório + export

### Sprint 3 — Modelo futebol
- [x] npxG vs xG (ideia 5) — módulo `xg-adjustments`
- [x] Dependência do guarda-redes (ideia 14)
- [x] Multi-book no decision-engine
- [ ] xT / último terço (ideia 6) se dados permitirem

### Sprint 4 — Live e risco
- [x] Closing capture para tips abertas (`ensureClosingForOpenTips`)
- [x] Portfolio limits (liga / hora / correlação)
- [x] Equity curve + max drawdown (lib pura)
- [x] Ligar `evaluatePortfolioRisk` ao `placeTipStake` na UI (`DecisionScanner.tsx`)
- [x] Chamar `runScannerClosingTick` (`scanner-side-effects.ts`) no fluxo do scanner

### Sprint 5 — Segurança, Deploy, Performance e Testes
- [x] Consolidar 12 rotas Vercel num único entrypoint (`api/router.ts`) com handlers tipados em `server/handlers/` (0 `@ts-nocheck`)
- [x] Headers HTTP de segurança + CSP (`vercel.json` + `server.ts`), rate limiting em rotas críticas, SHA-256 timing-safe auth, DDL cacheada e batch `UNNEST` em `closing-lines`
- [x] ETag/`304 Not Modified` + `BroadcastChannel` para sync eficiente entre dispositivos/separadores
- [x] Logo WebP otimizado (370 kB → 4,3 kB), precache PWA leve e code-splitting de vendors
- [x] Adiar o carregamento do `agent-engine` até aos efeitos que o utilizam; chunk de entrada 534,61 kB → 271,08 kB
- [x] PRNG determinístico (`prng.ts`), intervalos bootstrap/CLV z-test/Sharpe/Sortino/ECE (`stats-confidence.ts`) e testes de API/handlers
- [ ] Extrair App.tsx → rotas/hooks
- [ ] Lazy panels restantes e testes E2E Playwright

### Sprint 6+ — Multi-desporto
- [ ] Ténis primeiro (Elo superfície)
- [ ] Validação walk-forward antes de qualquer pick

---

## Métricas de sucesso

| Métrica | Alvo |
|---------|------|
| % tips com CLV registado | ≥95% |
| CLV médio (rolling 30d) | > 0 (ou abstenção) |
| Brier modelo vs mercado (mesmos eventos) | ≤ mercado |
| Picks multi-desporto sem elegibilidade | 0 |
| Tempo de build CI | estável |
| Tamanho máximo de ficheiro TSX “god component” | < 25k linhas-alvo progressivo |

---

## O que **não** fazer agora

- Adicionar agentes LLM externos com custo por pedido sem ganho de independência de sinal.
- Desbloquear multi-desporto só porque o feed existe.
- Refatorar toda a UI no mesmo PR que muda Dixon–Coles.
- Inventar odds ou lesões quando o feed falha.

---

## Ligação aos docs existentes

- `FORECAST_QUALITY_GATES.md` — regras de entrada do motor
- `MULTISPORT_VALIDATION.md` — critérios de ativação por modalidade
- `ROADMAP_INOVACOES.md` — catálogo das 100 ideias
- `IMPROVEMENTS_PACK.md` — packs já entregues (CLV, notificações, backtest)
- `ROADMAP_500_MELHORIAS.md` — registo consolidado com estado, prioridades e pontos por validar

Este ficheiro é a **ordem de execução**. As 100 ideias continuam válidas; aqui fica o que fazer primeiro.
