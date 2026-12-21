# Arquitetura da previsão e dos agentes

Medido em dezembro de 2026 com `Matches.csv` (github.com/xgabora/Club-Football-Match-Data-2000-2025, odds Bet365). Os parâmetros foram escolhidos com jogos até junho de 2024 e verificados em jogos de julho de 2024 a setembro de 2026. Log Loss: menos é melhor.

## Uma só previsão

1. **Modelo das equipas** (`shot-strength.ts`): ataque e defesa atualizados jogo a jogo, metade golos e metade remates. Fica em `modelRaw`.
2. **Preço do mercado** (`computeMarketConsensus`): odds 1X2 sem margem. Com odds, é esta a previsão publicada; sem odds, é o modelo das equipas.
3. **Distribuição de golos** (`anchorMatchToMarket`): o total vem das odds de mais/menos golos, ou do modelo quando faltam, e reparte-se pelas equipas até bater certo com o 1X2. Todos os mercados de golos saem daqui.
4. **Correção por mercado** (`market-calibration.ts`): aplicada na Alta Precisão e no estudo dos agentes.
5. **Agentes**: explicam, avisam e bloqueiam. Não alteram a probabilidade quando há odds.

`forecastProbabilities(match)` devolve a previsão publicada. A app e o Telegram usam-na.

## Porquê o mercado

| Previsão 1X2 (8918 jogos, 13 ligas) | Log Loss | Favorito ganhou |
|---|---|---|
| Mercado sem margem | 0,9786 | 52,3% |
| Mercado com 10% do modelo novo | 0,9791 | 52,4% |
| Mercado com 30% do modelo novo | 0,9807 | 52,2% |
| Previsão anterior da app (até 55% de modelo) | 0,9863 | 51,8% |
| Previsão anterior dos agentes | 0,9866 | 51,8% |

A diferença para o mercado da previsão anterior era de +0,0077 ±0,0022. O peso ajustado do modelo é 0 (`npm run backtest:model`).

## Modelo das equipas

| Modelo sem odds (8 ligas) | Histórico de 550 dias | Histórico de 120 dias |
|---|---|---|
| Anterior, só golos | 1,0069 | 1,0378 |
| Novo, golos e remates | 0,9920 | 1,0060 |

É o que conta nos jogos sem odds e nos jogos ao vivo.

## Mercados de golos

| Log Loss | Anterior | Atual, com odds de golos |
|---|---|---|
| Over 2,5 | 0,6913 | 0,6750 |
| Ambas marcam | 0,6920 | 0,6855 |
| Casa marca | 0,5109 | 0,4989 |
| Fora marca | 0,5955 | 0,5810 |

Alta Precisão (`npm run backtest:core`, 15 ligas): 20 986 picks, 84,6% previsto e 84,6% real. Antes eram 17 278 picks com 84,5%. ROI de -3,8% nas 4331 com odds: o acerto é fiável, o lucro não.

## O que valem os votos dos agentes

- De 125 agentes, 74 chegaram a votar num resultado neste teste. Os outros precisam de dados que o histórico não tem (onzes, lesões, movimento de odds) ou só avaliam risco.
- 49 escolhem o favorito em 80% ou mais dos votos (`agent-evidence.ts`). Contam como uma única família.
- Dos 21 independentes com amostra: quando 75% ou mais concordavam com o favorito, este ganhou 58,7% contra 58,4% previstos pelo mercado (+0,3 ±1,4 pontos). Não acrescentam probabilidade.
- A percentagem de acordo já não aparece como confiança. Onde havia "Consenso 98%" aparece a probabilidade.

## Telegram

`telegram-forecast.ts` monta as mensagens a partir da mesma previsão. A jogada ao vivo é a linha mais provável no modelo ao vivo entre 55% e 85%; sem modelo ao vivo fiável não há jogada. Medido ao intervalo em 5900 jogos: mais um golo, 77,4% previsto e 79,9% real; mais dois golos, 47,0% e 46,0%.

## Limites

- Não há vantagem comprovada contra as casas. Com a previsão ancorada no mercado, a odd dessa casa nunca aparece como valor; só outra casa que pague acima do preço justo.
- As odds do teste são da Bet365 antes do jogo; as da app vêm da ESPN.
- O modelo ao vivo só foi medido ao intervalo e partindo da previsão ancorada. Na app, um jogo que já começou usa o modelo das equipas como ponto de partida.
