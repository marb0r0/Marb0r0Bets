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
