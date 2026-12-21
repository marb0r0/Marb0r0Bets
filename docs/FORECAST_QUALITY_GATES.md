# Qualidade dos prognósticos — ensemble e gates de evidência

## O que mudou

- O motor pré-jogo usa as probabilidades do ensemble logarítmico já calculado em `MatchView.consensus` quando esse conjunto é válido. O ensemble combina o modelo independente com as probabilidades implícitas do mercado depois de remover a margem.
- A distribuição bruta Dixon–Coles/forma recente continua separada no relatório (`rawModelProbabilities`). A comparação de divergência com o mercado também usa o modelo bruto, para que o blend não esconda um conflito material.
- O agente que representa o modelo independente continua a votar com a distribuição bruta; não recebe o resultado do ensemble como se fosse uma segunda fonte independente.
- Um consenso de agentes, uma convergência com o favorito do mercado ou uma odd aparentemente atraente não bastam para criar uma recomendação.
- O scanner de valor exige agora modelo de força histórica com pelo menos 30 resultados anteriores da liga e um ensemble válido. Já não apresenta estimativas baseadas apenas em forma recente ou em oito jogos como oportunidades de valor.

## Gate de entrada do motor principal

Uma classificação `apostar` exige cumulativamente:
1. Jogo pré-evento futuro e distribuição válida.
2. Modelo de força histórica elegível, pelo menos 30 jogos históricos anteriores da liga e forma mínima de três jogos por equipa.
3. Odds completas com margem plausível, mercados coerentes e ensemble válido.
4. Ausência de divergência extrema (20 pontos percentuais ou mais) entre o modelo independente e o mercado sem margem.
5. Edge mínimo de 3 pontos percentuais e EV mínimo de 2% na probabilidade operacional do ensemble, com odd superior a 1,40.

Na falta de qualquer condição, o sistema observa ou abstém-se; não transforma o voto de um agente em pick. A stake continua a usar ¼-Kelly limitado pelo motor já existente, com redução por sinais de mercado/baixas.

## Sobre agentes adicionais

Não foram criados mais agentes artificiais nem chamadas a modelos de linguagem com custos externos. O sistema já tem um conselho multi-domínio e especialistas de evolução; adicionar votos derivados dos mesmos dados poderia aumentar a aparência de consenso sem acrescentar informação independente. A prioridade foi corrigir o uso do consenso existente e apertar as condições de entrada.

## Limites importantes

Este trabalho reduz a exposição a previsões frágeis e usa o mercado como referência estatística; não prova, por si só, que o modelo tenha vantagem preditiva ou que a taxa de acerto aumente. A confirmação real exige resultados fora da amostra, snapshots pré-jogo imutáveis, avaliação walk-forward e comparação em Brier/Log Loss no mesmo conjunto de eventos.

As previsões de outras modalidades continuam exploratórias e bloqueadas para recomendações até passarem os gates próprios de calibração multi-desporto já documentados em `MULTISPORT_VALIDATION.md`. Não há garantia de lucro nem de sucesso de qualquer prognóstico.

## Backtest walk-forward contra o mercado

`npm run backtest:model -- epoca1.csv epoca2.csv` avalia o modelo histórico contra as probabilidades de fecho sem margem (Shin), usando CSV do football-data.co.uk. Cada jogo só vê jogos anteriores. O peso do blend modelo/mercado é ajustado na primeira metade das previsões e avaliado na segunda, com Brier, Log Loss, RPS e intervalo de confiança bootstrap emparelhado. Só deve ser tratado como evidência de vantagem se o IC95% da diferença de Log Loss ficar abaixo de zero. As métricas estão em `src/lib/forecast-metrics.ts`.

## Backtest das picks (dezembro de 2026)

`npm run backtest:picks -- Matches.csv` passa jogos passados pelo motor real e mede acerto previsto, acerto real e ROI. Dados: `Matches.csv` de github.com/xgabora/Club-Football-Match-Data-2000-2025, 15 ligas, odds Bet365, stake fixa, julho de 2020 a setembro de 2026.

| Motor | Picks | Acerto previsto | Acerto real | ROI (IC95%) |
|---|---|---|---|---|
| Anterior (modelo cru, meia-vida 75 dias) | 2587 | 65,5% | 50,7% | -5,0% [-8,7; -1,3] |
| Atual (ensemble, meia-vida 365 dias) | 281 | 62,6% | 61,6% | +7,6% [-2,6; +17,6] |
| Atual, só jogos desde julho de 2024 | 93 | 62,5% | 55,9% | -3,3% [-21,5; +14,0] |

A meia-vida e o prior foram escolhidos com jogos até junho de 2024, por isso só a última linha é um teste limpo. Não há vantagem comprovada: `MODEL_EVIDENCE.validated` (`src/lib/model-evidence.ts`) fica a falso, e os candidatos aparecem em observação com stake 0. Só deve passar a verdadeiro com o IC95% do ROI acima de zero em jogos que não serviram para afinar.

O teste do motor anterior usou 500 dias de histórico por jogo e o do atual 730. Não são simulados os votos dos agentes, lesões, movimento de linha nem o limite diário de tips.

## Backtest da Alta Precisão (dezembro de 2026)

`npm run backtest:core -- Matches.csv --from=2024-07-01 --history-days=550` corre o motor com os agentes em jogos posteriores à afinação (15 ligas, duas picks por jogo).

| Motor | Picks | Acerto previsto | Acerto real | Desvio médio por mercado | ROI onde há odds |
|---|---|---|---|---|---|
| Anterior | 17 441 | 87,5% | 86,9% | 1,56 pp | -4,1% (896 picks, odd média 1,08) |
| Atual | 17 278 | 84,4% | 84,5% | 0,86 pp | -4,8% (3155 picks, odd média 1,14) |

- **Correção por mercado** (`src/lib/market-calibration.ts`): ajustada com jogos até junho de 2024. Os mais inflacionados eram Under 2,5, BTTS, Over 2,5, Cantos Under 10,5 e Cartões por equipa.
- **Odd justa mínima de 1,10:** abaixo disso a pick acerta quase sempre, mas não paga. Por isso o acerto médio desce.
- **Mercados sem amostra** (menos de 250 jogos de treino) deixam de aparecer como Alta Precisão.
- **Sem vantagem comprovada:** a taxa de acerto é fiável, o lucro não. A maioria dos mercados (handicap +1, golos por equipa, cantos, cartões, remates) não tem odds históricas para medir ROI.

Dupla hipótese usa a odd que resulta de dividir a stake pelas duas odds 1X2. Não são simuladas lesões, meteorologia, movimento de linha nem a aprendizagem guardada no browser.

### Recomendação 1X2 dos agentes

O mesmo percurso, com a ação "Apostar" de `runMatchAgents` (separador Veredictos & +EV): 4012 apostas desde julho de 2024, acerto previsto 34,2%, real 28,8%, ROI -11,8% (IC95% [-16,6; -7,0]). Enquanto `MODEL_EVIDENCE.validated` for falso, os agentes e o juiz de mercados mostram estes casos como valor teórico em observação, com Kelly 0.
