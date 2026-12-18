# Marb0r0Bets — Plano Quantitativo de 200 Pontos (Prognósticos Desportivos & Slots)

> Documento gerado após auditoria integral do motor matemático (`src/lib/`), cobrindo futebol, outras modalidades, agentes autónomos, arquitetura de decisão, mercados de apostas, novas ligas/equipas e matemática rigorosa RNG de slots.

---

## A. Futebol — Novas Ligas, Taças, Equipas e Qualidade de Dados (1–40)

1. Remover duplicação `ksa.1` / `sau.1` com o mesmo nome "Saudi Pro League" em `COMPETITIONS`.
2. Adicionar `por.taca.liga` (Taça da Liga Portugal).
3. Adicionar `eng.league_cup` (EFL / Carabao Cup).
4. Adicionar `ger.dfb_pokal` (DFB-Pokal Alemanha).
5. Adicionar `fra.coupe_de_france` (Coupe de France).
6. Adicionar `sco.2` (Scottish Championship).
7. Adicionar `bel.2` (Challenger Pro League Bélgica).
8. Adicionar `cze.1` (Czech First League).
9. Adicionar `cro.1` (HNL Croácia).
10. Adicionar `srb.1` (SuperLiga Sérvia).
11. Adicionar `ukr.1` (Ukrainian Premier League).
12. Adicionar `rom.1` (SuperLiga Roménia).
13. Adicionar `hun.1` (NB I Hungria).
14. Adicionar `svk.1` (Niké Liga Eslováquia).
15. Adicionar `svn.1` (PrvaLiga Eslovénia).
16. Adicionar `bul.1` (First League Bulgária).
17. Adicionar `cyp.1` (First Division Chipre).
18. Adicionar `fin.1` (Veikkausliiga Finlândia).
19. Adicionar `irl.1` (League of Ireland Premier).
20. Adicionar `isl.1` (Besta deild Islândia).
21. Adicionar `qat.1` (Qatar Stars League).
22. Adicionar `isr.1` (Ligat Ha'Al Israel).
23. Introduzir `LEAGUE_PRIORS` com média histórica de golos por liga (ex.: Bundesliga 3.05, Eredivisie 3.10, Premier League 2.82, Serie A 2.58, Liga Portugal 2.52, Argentina 2.15).
24. Introduzir vantagem caseira calibrada por competição (`homeAdvantage` atenuado em taças/campos neutros e superior em ligas sul-americanas).
25. Aplicar correção automática `rho` de Dixon-Coles diferenciada por perfil de liga (ligas de poucos golos com correlação 0-0/1-1 mais forte).
26. Detetar jogos em campo neutro (finais de taças, Mundiais, Euros) e zerar vantagem caseira automaticamente.
27. Enriquecer cache de equipas e mapeamento de aliases com normalização Unicode/acentos (ex.: "Estoril Praia" ↔ "Estoril", "Vitória SC" ↔ "Vitoria Guimaraes").
28. Rastrear equipas recém-promovidas/despromovidas com shrinkage automático para a média da liga nos primeiros 6–8 jogos.
29. Aplicar decaimento exponencial de forma recente com meia-vida ajustada à liga (mais rápida em calendários congestionados).
30. Ponderar força do calendário (SoS — *Strength of Schedule*) nas estimativas históricas de ataque e defesa.
31. Separar explicitamente jogos de taça vs campeonato no histórico para evitar ruído de rotações maciças.
32. Detetar jogos de 2.ª mão com agregado conhecido e ajustar incentivo ofensivo/defensivo.
33. Marcar jogos de início de época (`< 5` jogos disputados) como amostra baixa e aumentar peso do mercado Shin.
34. Registar timestamp de captura de cada previsão para garantir ausência total de *data leakage* temporal.
35. Bloquear atualização automática quando o feed ESPN devolve estado `unavailable`, `empty` ou idade `> maxDataAgeMs`.
36. Unificar cache de competições indisponíveis (`unsupportedLeagueUntil`) entre chamadas para não penalizar latência.
37. Adicionar telemetria de cobertura de ligas por jornada (quantos jogos têm histórico, odds e summary ESPN).
38. Integrar separação `npxG` vs penáltis (via `xg-adjustments.ts`) quando o summary fornece penáltis marcados/sofridos.
39. Integrar dependência de guarda-redes (`goalkeeperDependenceIndex`) para penalizar ausências do titular.
40. Validar invariante de consistência de `COMPETITIONS` (IDs únicos, nomes não duplicados e slugs válidos) em testes unitários.

---

## B. Futebol — Novos Mercados de Alto Valor & Coerência Dixon-Coles (41–75)

41. Adicionar mercado **Draw No Bet — Casa** (`DNB Casa`) exato da matriz Dixon-Coles.
42. Adicionar mercado **Draw No Bet — Fora** (`DNB Fora`) exato da matriz Dixon-Coles.
43. Adicionar **Handicap Asiático Casa -0,5 / Fora +0,5**.
44. Adicionar **Handicap Asiático Casa +0,5 / Fora -0,5**.
45. Adicionar **Handicap Asiático Casa -1,5 / Fora +1,5**.
46. Adicionar **Handicap Asiático Casa +1,5 / Fora -1,5**.
47. Adicionar **Handicap Asiático Casa -2,5 / Fora +2,5**.
48. Adicionar **Handicap Asiático Casa +2,5 / Fora -2,5**.
49. Adicionar mercado **Over 5,5 / Under 5,5 golos**.
50. Adicionar **Casa over 2,5 / Fora over 2,5**.
51. Adicionar **Casa under 1,5 / Fora under 1,5**.
52. Adicionar combo **Casa & BTTS**.
53. Adicionar combo **Fora & BTTS**.
54. Adicionar combo **Empate & BTTS**.
55. Adicionar combo **Casa & Over 2,5**.
56. Adicionar combo **Fora & Over 2,5**.
57. Adicionar combo **Casa & Under 2,5**.
58. Adicionar combo **Fora & Under 2,5**.
59. Adicionar mercado **Par / Ímpar** total de golos.
60. Exportar **Top 6 Resultados Exatos** (`topExactScores`) com probabilidade e odd justa exata.
61. Exportar resumo distribucional (`computeScoreDistributionSummary`: xG total esperado, variância, resultado modal e entropia de Shannon).
62. Implementar calculador exato de **Handicap Asiático de Quartos** (`-1.25`, `-0.75`, `-0.25`, `0`, `+0.25`, `+0.75`, `+1.25`) com probabilidades de *win*, *half-win*, *push*, *half-loss* e *loss*.
63. Calcular **EV líquido exato** de linhas asiáticas fracionadas (`0.5 * EV(L1) + 0.5 * EV(L2)`).
64. Recomendar automaticamente a alternativa asiática/DNB quando o empate tem probabilidade elevada (`>29%`).
65. Implementar auditoria automática de coerência de mercados (`auditMarketCoherence`: soma 1X2 = 1, Over+Under = 1, BTTS = 1, 1X = 1+X, DNB coerente).
66. Implementar calculador de **Dutching** ótimo (`computeDutchingPlan`) para cobrir resultados exatos ou dupla hipótese sintética.
67. Validar coerência entre `Over 2,5` e `BTTS — Sim` (nunca `BTTS > Over 1,5`).
68. Exibir odd justa sem margem (`1 / p`) lado a lado com a odd publicada para mercados secundários.
69. Filtrar automaticamente mercados de baixa liquidez ou margem excessiva (`overround > 10%`).
70. Modelar probabilidades residuais ao vivo para `DNB` e `AH 0` ajustadas ao marcador corrente.
71. Permitir comparação direta entre `1X2` vs `DNB` vs `AH -0.25` / `-0.5` para escolher o melhor rácio risco/retorno.
72. Detetar assimetrias em mercados de golos por equipa (`Team Totals`) contra equipas com ataque assimétrico.
73. Evitar acumulação de combos altamente correlacionados (ex.: `Casa` + `Casa & Over 2,5` no mesmo jogo).
74. Priorizar linhas asiáticas sem push (`±0.5`, `±1.5`) em seleções *Core* quando o valor esperado é próximo.
75. Expandir cobertura de testes unitários para todos os 56 mercados derivados da matriz.

---

## C. Arquitetura de Decisão, Agentes Pré-Jogo & Live (76–115)

76. Criar módulo dedicado `src/lib/forecast-ensemble.ts` para pooling bayesiano, coerência e vetos.
77. Ponderar modelos via **Log-Opinion Pool** calibrado por precisão histórica (*Brier Skill Score*).
78. Implementar cálculo exato de **Brier Skill Score (BSS)** face ao baseline climatológico da liga.
79. Aplicar shrinkage automático para o mercado Shin quando a amostra efetiva (*ESS*) da liga/equipa é reduzida.
80. Adicionar **Veto de Divergência Extrema** (suspender aposta quando modelo e mercado divergem `>12pp` sem confirmação de lineup/lesões).
81. Quantificar **Entropia de Shannon normalizada** na distribuição 1X2 para medir incerteza real do encontro.
82. Separar rigidamente probabilidades de `valor (+EV)` de probabilidades de `consenso (modelo+mercado)`.
83. Reforçar abstinência dos agentes quando faltam dados críticos (sem inventar substituições ou lesões).
84. Calibrar temperatura (*temperature scaling*) por janela temporal e evitar sobreconfiança em favoritos curtos.
85. Executar auditoria de calibração cruzada **Liga × Mercado** para identificar bolsos onde o modelo vence realmente o fecho.
86. Desativar automaticamente recomendações de mercados com degradação persistente (Brier/ROI negativo em amostra mínima).
87. Implementar monitorização de recuperação para reativar mercados apenas após janela positiva estável.
88. Ponderar famílias de agentes de forma decorrelacionada (evitar que 5 agentes de forma contem 5x mais que 1 agente de mercado).
89. Exigir quórum mínimo entre famílias independentes antes de classificar uma seleção como `A+`.
90. Incorporar alerta automático de *steam* contra a seleção (reduzir grau/stake se a odd subir contra o modelo antes do apito).
91. Incorporar sinal de *reverse line movement* positivo quando o mercado move a favor da projeção.
92. Penalizar previsões pré-jogo a menos de 60 minutos do apito sem onze confirmado em jogos com elevada rotação.
93. Em modo live, congelar sinais ofensivos durante eventos VAR / expulsão não confirmada.
94. Ajustar hazard de próximo golo em direto pelo diferencial de remates enquadrados e ataques perigosos recentes.
95. Penalizar sinais live após golo nos primeiros 3 minutos devido ao ajuste transitório do marcador e da odd.
96. Recalcular probabilidade de mercado `BTTS` em direto imediatamente após o 1.º golo.
97. Ajustar fadiga tática nos últimos 15 minutos em equipas com jogo europeu há menos de 72h.
98. Comparar probabilidade pré-jogo vs probabilidade ao vivo (efeito âncora bayesiano para não reagir em excesso a 5 minutos de pressão).
99. Registar proveniência explícita (`historical-strength`, `recent-form`, `shin-ensemble`, `live-telemetry`) em cada voto.
100. Manter contrato de 120 capacidades catalogadas + 195 agentes de execução (`125` pré-jogo + `70` live) sem IDs duplicados.
101. Identificar e auditar agentes com maior erro Brier ao longo do tempo para reduzir peso adaptativo automaticamente.
102. Avaliar agentes por *Log Loss* além de *Hit Rate* para recompensar calibração real e punir certezas erradas.
103. Impedir que um único jogo ou fim de semana altere drasticamente os pesos adaptativos (taxa de aprendizagem limitada).
104. Adicionar métrica de discordância (*Total Variation Distance*) entre famílias para sinalizar jogos imprevisíveis.
105. Priorizar alertas em encontros com alta confluência **modelo × mercado × forma × telemetria**.
106. Reduzir ruído de prognósticos redundantes: emitir 1 recomendação principal clara por encontro + alternativa asiática/DNB.
107. Reavaliar diariamente os limiares mínimos de `edge` por faixa de odd (edges mais exigentes em odds altas `>3.50`).
108. Destacar explicitamente quando o melhor valor do jogo está no mercado secundário e não no 1X2.
109. Calcular intervalos de confiança *bootstrap* / *Wilson 95%* para cada taxa de acerto apresentada.
110. Comparar sistematicamente o desempenho do modelo contra baseline simples de mercado justo.
111. Garantir determinismo reproduzível nas simulações Monte Carlo através de seeds (`mulberry32`).
112. Auditar estabilidade temporal (*walk-forward split*) sem reutilizar dados futuros na calibração.
113. Adicionar `computeBetclicEdgeSummary` para sintetizar EV, odd justa, alternativa AH e veto em uma decisão única legível.
114. Documentar claramente a razão de abstinência em cada jogo bloqueado (amostra curta, odd curta, divergência ou steam contra).
115. Garantir zero exceções ou `NaN` mesmo em odds extremas (`1.01`, `100.0`), placares extremos ou arrays vazios.

---

## D. Gestão de Risco, Banca, CLV e Execução Profissional (116–150)

116. Aplicar **Kelly Bayesiano fracionado** (¼ Kelly no modo Tipster estrito) com limite máximo por aposta.
117. Impor teto de exposição agregada simultânea por jornada/dia (`evaluatePortfolioRisk`).
118. Limitar exposição correlacionada a 1 seleção principal por liga em modo anti-correlação.
119. Limitar número de entradas na mesma janela horária para evitar choques de correlação.
120. Acionar pausa disciplinar automática quando o drawdown atinge o limiar configurado (ex.: `≥ 8%`).
121. Reduzir stake automaticamente em sequências de perdas para proteger a longevidade da banca.
122. Usar **Closing Line Value (CLV)** como KPI primário de competência de longo prazo (mais estável que ROI em amostras curtas).
123. Segmentar CLV por liga, mercado, grau tipster e antecedência ao apito inicial.
124. Detetar janelas de *timing* ótimas (abertura vs 24h vs 2h antes) onde o CLV médio é mais positivo.
125. Otimizar alocação simultânea de múltiplas apostas via matriz de covariância (*Kelly multi-ativos*).
126. Estimar risco analítico de ruína (−25% / −50% de banca) para o portefólio ativo.
127. Calcular rácio Sharpe e desvio-padrão esperado do portefólio diário.
128. Bloquear apostas quando a odd disponível está significativamente abaixo da média multi-casa (`short odds`).
129. Priorizar sempre o melhor preço entre múltiplas casas antes de validar edge.
130. Impedir reabertura acidental de apostas já liquidadas durante sincronizações entre dispositivos.
131. Manter `ETag` / `BroadcastChannel` para sincronização coerente de banca e boletim em múltiplos separadores.
132. Validar limites de aposta mínima e máxima antes de registar no ledger de banca.
133. Guardar snapshot imutável de odd, probabilidade e versão do modelo em cada entrada registada.
134. Calcular impacto de *vig* (margem da casa) no retorno esperado líquido antes de aprovar qualquer odd.
135. Destacar apostas *Core* (alta probabilidade) separadas das apostas *Value* (+EV puro) para clareza estratégica.
136. Auditar *Holdout 30d* independentemente do histórico total para detetar degradação recente.
137. Alertar quando a amostra liquidada ainda é insuficiente (`< 30` ou `< 100` apostas) para inferir ROI real.
138. Integrar *post-mortem* estruturado no diário de tips (motivo tático, sorte vs leitura, execução de preço).
139. Rejeitar múltiplas com pernas correlacionadas sem desconto matemático explícito da covariância.
140. Apresentar retorno potencial vs risco de cauda antes de confirmar boletim virtual.
141. Oferecer exportação CSV/JSON limpa para auditoria externa e cópias de segurança.
142. Garantir arredondamento consistente de stakes e lucros em cêntimos de euro sem erros acumulados de vírgula flutuante.
143. Proteger todos os endpoints de banca e sincronização com rate limit e validação de esquema no servidor.
144. Aplicar testes de regressão em `tipster-rules.ts` para garantir imutabilidade das regras de disciplina.
145. Separar risco de entretenimento (slots) da banca desportiva — nunca misturar orçamentos.
146. Recomendar stake reduzido (`stake_reduzido`) em jogos classificados como grau `B` ou com discordância moderada.
147. Usar `observar` em vez de forçar apostas quando o edge é marginal (`< minEdge`).
148. Recalibrar *Kelly cap* consoante volatilidade do mercado (menor em handicaps agressivos e odds `>3.0`).
149. Registrar *drawdown* máximo em euros e percentagem desde o pico histórico da banca.
150. Verificar diariamente a integridade do cálculo de EV contra testes unitários determinísticos.

---

## E. Outras Modalidades — NBA, Ténis, NHL, MLB, NFL, UFC, Andebol, Futsal e CS2 (151–175)

151. Criar módulo quantitativo puro `src/lib/multi-sport-edge.ts` com conversões calibradas por modalidade.
152. Implementar **ajuste de descanso / Back-to-Back (B2B)** (`adjustMultiSportForRest`) para NBA, NHL, NFL, MLB, Andebol, Futsal e Ténis.
153. Modelar penalização específica para viagem + B2B fora de casa na NBA/NHL.
154. Implementar conversão exata **Markov de Set → Jogo no Ténis** (`tennisMatchProbFromSetProb`) para *Best-of-3* e *Best-of-5*.
155. Permitir conversão calibrada **Spread → Probabilidade Moneyline** (`spreadToWinProbability`) com desvios-padrão reais por modalidade (NBA ~12 pts, NFL ~13.8 pts, NHL ~1.5 golos, MLB ~2.8 runs, Andebol ~4.5 golos, Futsal ~2.6 golos).
156. Implementar **gate de valor multidesportivo** (`evaluateMultiSportValueGate`) com edge mínimo ajustado à variância da modalidade e veto de divergência.
157. Adicionar validação de fadiga no Ténis quando um jogador disputou 5 sets ou >3h no dia anterior.
158. Ponderar vantagem de casa em `NCAA` (basquetebol e futebol americano) acima das ligas profissionais.
159. Tratar empates no tempo regulamentar de Hóquei (NHL), Andebol e Futsal separadamente de mercados *OT included*.
160. Ajustar probabilidades de MLB pela variância elevada do baseball (cap conservador em favoritos `>70%`).
161. Aplicar fator de variância superior em UFC/MMA (risco de KO/finalização imprevisível) com edge mínimo mais exigente.
162. Em CS2, ponderar formato `BO1` (alta variância) vs `BO3` / `BO5` com conversão Markov de mapas.
163. Integrar *overround* multi-mercado (Moneyline, Spread e Totais) na avaliação multidesportiva antes de sinalizar valor.
164. Usar expectativas Pitagóricas específicas da modalidade em confrontos com amostra suficiente de jogos.
165. Exigir quórum entre famílias de agentes (`>= 3`) antes de promover um sinal multidesportivo.
166. Detetar divergência entre predictor oficial (BPI/FPI) e preço justo sem margem.
167. Incorporar severidade clínica diferenciada (Out vs Questionable/Day-to-Day).
168. Em live NBA, modelar física de final de jogo (faltas táticas e margem segura por minuto restante).
169. Em live NHL, modelar impacto de *empty net* nos últimos 2 minutos.
170. Em live Ténis, monitorizar quebras de serviço e proximidade de *tie-break*.
171. Calibrar curva de confiabilidade empírica (Brier e bandas de probabilidade) separadamente por modalidade.
172. Penalizar ligas com amostras curtas no início de época sem bloquear visualização dos jogos.
173. Deduplicar e validar normalizadores de fixtures externas (`SportsAPI`, `GGScore`, `ESPN`).
174. Garantir *graceful fallback* quando endpoints externos devolvem `429` ou timeouts.
175. Cobrir toda a nova matemática multidesportiva com testes unitários em `src/lib/multi-sport-edge.test.ts`.

---

## F. Slots Betclic Portugal — Matemática Rigorosa RNG, Catálogo & Disciplina (176–200)

176. Manter princípio matemático inegociável: **cada spin é estatisticamente independente (RNG i.i.d.)** — zero falsas garantias horárias.
177. Expandir o catálogo `BETCLIC_PT_SLOTS` com mais **12 títulos reais e populares** dos estúdios suportados (Pragmatic Play, Play'n GO, Hacksaw, Nolimit City, Push Gaming, Relax Gaming, NetEnt, ELK Studios, Thunderkick, Red Tiger).
178. Garantir zero IDs duplicados e intervalos `rtpDefault`, `hitFrequencyPct` e `bonusFrequencySpins` realistas e validados em teste.
179. Implementar **`compareAnteBetEfficiency(slot, options)`**: compara matematicamente jogo base vs Aposta Ante (custo por bónus esperado, ganho percentual de probabilidade e delta de perda esperada/hora).
180. Detetar automaticamente quando a Aposta Ante é matematicamente **ineficiente** (custo extra superior ao ganho de frequência ajustado ao RTP).
181. Implementar **`computeBonusHuntBreakEven(entries, totalInvestedEur)`**: calcula o multiplicador médio (`x`) exato necessário nos bónus abertos/por abrir para recuperar o orçamento da sessão.
182. Implementar **`computeOptimalSlotSessionPlan(slot, options)`**: gera plano disciplinado com *stop-loss*, *take-profit*, orçamento recomendado em spins, aposta segura máxima, perda esperada por hora e risco de ruína antes do 1.º bónus.
183. Ajustar *stop-loss* e *take-profit* consoante a volatilidade real (`Baixa` até `Extrema`).
184. Priorizar sempre slots com **RTP confirmado mais alto** no ícone `(i)` da Betclic PT ao comparar títulos semelhantes.
185. Penalizar slots com RTP variável degradado (`< 95,5%`) quando existem alternativas com RTP superior e volatilidade equivalente.
186. Diferenciar claramente rondas de **Free Spins reais** de **respins curtos** nas recomendações de sessão.
187. Calcular perda esperada em euros por hora ao ritmo legal de cadência (`SRIJ` Portugal).
188. Apresentar quantis geométricos exatos (`P25`, `P50`, `P75`, `P90`, `P95`) em vez de apenas a média (a distribuição é fortemente assimétrica à direita).
189. Incluir estimativa de risco de zero bónus `P(K=0)` para o orçamento real do utilizador.
190. Permitir *override* local de RTP confirmado manualmente na sala Betclic PT para máxima precisão.
191. Auditar fiabilidade da fonte (`Matemática do fornecedor` vs `Amostra agregada de trackers`) e descontar incerteza.
192. Evitar viés de seleção em slots sazonais (Natal) comparando-as objetivamente contra a versão original.
193. Utilizar PRNG com *seed* (`mulberry32`) nas simulações Monte Carlo para consistência e reprodutibilidade.
194. Preservar o conselho de **128 agentes especialistas em 16 famílias** com transparência total sobre abstenções e convergência.
195. Melhorar a comparação de sessões *Bonus Hunt* vs sessões normais de reciclagem de banca / rollover.
196. Calcular *break-even* de rollover de bónus de casino (EV líquido após requisito de aposta `wagering`).
197. Recomendar aposta segura máxima (`maxSafeBetPerSpinEur`) a partir da tabela de presets reais da Betclic (`0,10€` a `5,00€`).
198. Garantir avisos claros contra a falácia do apostador ("está quente / está a dever bónus").
199. Validar todas as novas funções matemáticas de slots com casos extremos (orçamento baixo, volatilidade extrema, slot sem Ante Bet, bonus hunt vazio).
200. Executar validação completa (`tsc`, `typecheck:server`, `test:all`, `build`, `restart_dev_server` e smoke test HTTP) após aplicar todas as alterações.
