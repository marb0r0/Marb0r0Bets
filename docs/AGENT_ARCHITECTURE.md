# Arquitetura da previsão e dos agentes

Medido em dezembro de 2026 com `Matches.csv` (github.com/xgabora/Club-Football-Match-Data-2000-2025, odds Bet365). Os parâmetros foram escolhidos com jogos até junho de 2024 e verificados em jogos de julho de 2024 a setembro de 2026. Log Loss: menos é melhor.

## Uma só previsão

1. **Modelo das equipas** (`shot-strength.ts`): ataque e defesa atualizados jogo a jogo, 40% golos e 60% remates. Fica em `modelRaw`.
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

| Modelo sem odds, 8256 jogos até setembro de 2026 | Log Loss | RPS | Pior do que o mercado (IC 95%) |
|---|---|---|---|
| Golos e remates, versão anterior | 1,0171 | 0,2085 | +0,0175 (0,0142 a 0,0209) |
| Versão atual | 1,0158 | 0,2082 | +0,0162 (0,0131 a 0,0194) |

Parâmetros escolhidos em jogos de 2018 a junho de 2024 e medidos em 15 257 jogos seguintes: −0,0019 de Log Loss (−0,0027 a −0,0012). No arranque de época o ganho é o dobro (−0,0037), por os primeiros jogos ensinarem mais. Testado e deixado de fora por não melhorar: descanso entre jogos, recuo para a média na mudança de época, desconto a equipas promovidas, vantagem de casa por equipa. Um ritmo de aprendizagem por liga ganhou só 0,0001. Onzes e baixas não entram na percentagem: não há histórico gratuito para medir quanto valem.

É o que conta nos jogos sem odds e nos jogos ao vivo.

## Elo de clubes

`club-elo.ts` dá a cada clube uma força única com todas as provas (campeonato, taças, Europa, Libertadores). A recolha grava-a em `clubes.json`; o servidor junta a diferença a cada jogo. Os clubes são guardados por país por causa dos homónimos (Barcelona, Arsenal, Everton). K 32, casa 65 pontos (zero em campo neutro), 400 pontos valem 2,3 golos. Peso 0,3 nos campeonatos, 0,65 nas taças em que o modelo das equipas tem dados e 1 nas outras. Num campeonato sem histórico não ajudou e não entra.

Medido com o código da aplicação, em jogos que não serviram para escolher os parâmetros (cada jogo só vê os anteriores):

| 1X2 sem odds | Jogos | Log Loss antes | Depois | Diferença, 95% | Favorito certo |
|---|---|---|---|---|---|
| Campeonatos da ESPN | 6286 | 1,0124 | 1,0103 | −0,0034 a −0,0008 | 49,8% → 50,0% |
| UEFA e CONMEBOL | 382 | 1,0464 | 0,9566 | −0,1290 a −0,0538 | 47,6% → 54,2% |
| Taças nacionais | 624 | 1,0944 | 0,9442 | −0,1833 a −0,1162 | 38,5% → 53,5% |

Com odds publicadas a previsão mostrada continua a ser a do mercado; o ganho é nos jogos sem odds e no modelo que se compara com elas.

Correção por mercado sem odds de golos: refeita depois de o total recuar para a média da liga. A antiga baixava os golos duas vezes (menos de 3,5 golos: 69,6% previsto, 66,6% real) e era pior do que não corrigir. Só "ambas marcam" ficou com correção (inclinação 0,8).

As cinco escolhas do dia por categoria, sem odds, em 437 dias: cautelosas 85,0% previsto e 84,7% real; normais 70,4% e 68,9%; arriscadas 51,1% e 49,4% (1962 apostas cada). A odds justas o retorno é perto de zero: acertar muito não é ganhar dinheiro. `escolhas.json` guarda o que a página mostrou antes de cada jogo; os jogos com prolongamento ficam sem resultado, porque as apostas valem 90 minutos.

## Odds dos jogos anteriores

`market-strength.ts`, `scripts/mercado.ts` e `learnCouncil`. Um jogo sem odds usa as dos jogos anteriores das duas equipas (parte de Wunderlich e Memmert, 2018). Cada odd vira diferença e total de golos e compara-se com o que o modelo dizia desse jogo, só com o que se sabia antes dele. O desvio fica guardado por equipa (45% de cada novo desvio na diferença, 20% no total) e 90% dele soma-se à previsão seguinte. Um jogo com odds próprias não o usa: aí manda o preço, e o modelo serve de comparação.

Parâmetros escolhidos em 37 147 jogos de 2018 a 2023 e verificados em 22 716 de julho de 2023 a setembro de 2026, 22 campeonatos:

| Previsão | 1X2 | 1X2 e mais de 2,5 |
|---|---|---|
| Modelo de remates e golos | 1,0132 | 1,6948 |
| CatBoost só com notas de equipas (o melhor dos artigos) | 1,0109 | |
| CatBoost com tudo, primeira versão incluída | 1,0062 | |
| Primeira versão: nota de raiz por equipa | 1,0055 | 1,6852 |
| **Desvio face ao modelo** | | **1,6846** |
| Odds do próprio jogo | 0,9998 | |

A primeira versão falhou no arranque: com uma ou duas odds por equipa piorava a previsão, e o teste da própria recolha tirou-a de uso no primeiro dia (528 jogos, erro +0,026). Simulado um arranque a meio da época, com uma só odd por equipa: modelo 1,6886, primeira versão 1,7159, desvio 1,6861.

Repetido com o código da app (Elo e cantos incluídos), em três janelas de 18 meses e 20 315 jogos: o erro dos três mercados somados desceu 0,0121, 0,0118 e 0,0102. Só com odds desde dezembro, em três épocas: desceu 0,0079, subiu 0,0007 e desceu 0,0033.

Origem: a ESPN guarda as odds de cada jogo durante mais de um ano. Cada recolha lê os jogos recentes e recua mês a mês com o que sobra do limite de pedidos. Um fecho que se afasta mais de 0,9 golos da abertura foi gravado com o jogo a decorrer e troca-se pela abertura. Nos campeonatos novos guardam-se as odds vistas antes de cada jogo. A cada recolha o ganho é medido com os jogos da app: entre 300 e 3000 jogos o grupo deixa de as usar se o intervalo de 95% ficar todo do lado pior, e a partir daí tem de haver melhoria.

As medições usaram [Club-Football-Match-Data](https://github.com/xgabora/Club-Football-Match-Data-2000-2025) (MIT), que junta dados do football-data.co.uk. Esses dados não entram na app: o site de origem não permite uso por programas automáticos.

Medido e deixado de fora: outra forma de tirar a margem às odds (ganho de 0,0001 a 0,0004) e juntar o modelo às odds do próprio jogo (sem ganho).

## Conselho de especialistas

`conselho.ts`: 20 especialistas, 12 de força (golos de vantagem) e 8 de golos (total). Cada um segue uma medida por equipa, ajustada ao adversário, e a opinião passa a golos por regressão. O modelo base recebe a correção `Σ peso × (opinião − base)`, com teto de 0,6 golos na diferença e 0,4 no total. Os pesos saem da verosimilhança de Poisson dos golos, com penalização que os puxa para zero.

**Aprendizagem contínua** (`scripts/aprender.ts`, em cada recolha):
1. Repete todos os jogos por ordem; cada previsão só vê o passado.
2. Reaprende os pesos por grupo: campeonatos principais, campeonatos novos, taças.
3. Divide o calendário em 8 fatias e prevê as 6 últimas só com as anteriores, com quatro níveis de cautela.
4. O grupo usa o conselho se houver 600 jogos de teste e o intervalo de 95% da melhoria ficar todo abaixo de zero (1X2, mais de 2,5 e ambas marcam somados). Se deixar de o provar, volta ao modelo base na mesma recolha. `diario` guarda cada mudança.

O nível de cautela é escolhido com as mesmas fatias do teste, por isso a melhoria indicada é ligeiramente otimista.

Medição de 25/12/2026:

| Grupo | Jogos de teste | Erro sem | Erro com | 95% | Situação |
|---|---|---|---|---|---|
| Campeonatos principais | 11 194 | 2,3729 | 2,3717 | −0,0020 a −0,0004 | em uso |
| Campeonatos novos | 2655 | 2,3868 | 2,3855 | −0,0032 a +0,0007 | a aprender |
| Taças e Europa | faltam jogos | | | | a aprender |

`conselho-equipas.json` guarda as notas de cada equipa, para o servidor não reler o histórico. Para juntar um especialista: acrescentar a `EXPERTS` e a `CouncilState.read` pela mesma ordem, e subir `COUNCIL_VERSION`.

## Cantos e domínio

`estimateShotStrength` segue a diferença de cantos de cada equipa, ajustada ao adversário (taxa 0,05), e soma 0,105 golos por canto à diferença esperada (0,075 depois da mistura com o Elo). Em 17 810 jogos de campeonato, por validação cruzada em seis períodos, o Log Loss do 1X2 desce 0,0025 (−0,0034 a −0,0015) e melhora nos seis. `stretchTotal`: total + 0,15 × |diferença| − 0,12; mais de 2,5 golos −0,0010 (−0,0016 a −0,0005). Remates totais: sem ganho, ficam de fora.

Com o código da aplicação, nos 6286 jogos de campeonato mais recentes: 1,0103 → 1,0083 (−0,0035 a −0,0005).

Medidos os votos em 23 270 jogos: três agentes de cantos acertavam 5 a 6 em cada 100 a mais do que o modelo previa. Com os cantos no modelo essa diferença desaparece, e nenhum agente acrescenta de forma clara. "H2H / Dérbi / 2.ª mão" acertava menos 2,7 em cada 100 e deixou de votar. Correções de cantos e remates refeitas: "Fora: mais de 3,5 cantos" previa 68,3% e acontecia 61,8%.

## Fim da época

`epoca.ts` simula 5000 vezes os pares por jogar em 12 campeonatos a duas voltas (`epoca.json`). Teste na época 2025/26, em quatro datas (novembro a março), 2808 previsões:

| Previsto | Casos | Média prevista | Aconteceu |
|---|---|---|---|
| 5 a 20% | 259 | 11% | 10% |
| 20 a 40% | 165 | 29% | 26% |
| 40 a 60% | 111 | 49% | 59% |
| 60 a 80% | 72 | 70% | 72% |
| 80 a 95% | 73 | 88% | 90% |
| 95% ou mais | 91 | 99% | 100% |

Os parâmetros dos golos foram escolhidos em parte com jogos da mesma época. Desempate por diferença de golos; sem castigos de pontos.

A corrida ao título (`corrida.json`) repete a conta em cada segunda-feira da época, só com os jogos anteriores. Subir `RACE_VERSION` quando o modelo mudar.

## Qualidade das escolhas

`qualidade.ts` mede as escolhas gravadas: Brier, erro logarítmico, retorno e valor face ao fecho (`odd × hipótese do fecho − 1`, só com odd de casa e mercados 1X2). Uma categoria com 60 casos ou mais e a acertar 2,5 desvios-padrão abaixo do previsto passa a "Em observação": continua gravada, com aviso na página. O relatório está em Análise avançada, na prova dos prognósticos.

Margem mostrada em cada percentagem: 1,96 × `probabilityError` (jogos da equipa com menos histórico; com odds conta o mercado). Medido em 139 572 apostas: a percentagem acerta igualmente bem com menos de 6 jogos conhecidos (87,9% previsto, 87,5% real) e com mais de 30 (87,9% e 87,5%).

Limites: nada acima de 95%; campeonatos abertos com dados parados há 4 dias não entram; `RECOMMENDATIONS_PAUSED=1` no Vercel esconde as escolhas em Prognósticos, em Hoje e no `/picks`. `/api/health` diz há quantas horas correu a última recolha (`dados.atrasados` acima de 12).

## Aposta do dia

`aposta-dia.ts`, gravada em `escolhas.json` (`destaques`) e selada como as outras escolhas. Uma por dia, só de 15 campeonatos e provas conhecidos: vitória de uma equipa com odd real entre 1,20 e 1,60 (primeiro até 1,40), só quando alguma casa paga pelo menos o preço justo (`probabilidade × melhor odd ≥ 1`, com a melhor odd até 6% acima da referência). O servidor compara as casas em até seis candidatas e a recolha escolhe a que paga melhor. Sem comparação possível até 90 minutos do primeiro jogo, vale a regra antiga. Depois de escolhida não muda; só um jogo adiado dá lugar a outra. Sem jogo que cumpra a regra, não há aposta.

Uma aposta por dia, julho de 2018 a setembro de 2026, odds reais (não inclui as provas europeias, que a base não tem):

| Regra (odd de 1,25 a 1,60) | Dias | Certas | Retorno |
|---|---|---|---|
| Vitória, uma casa paga o justo (regra de 27/12/2026, ver a mais recente em baixo) | 1215 | 71,8% | +1,9% (±3,6) |
| Vitória, preço de uma casa só (regra até 27/12/2026) | 1473 | 70,0% | −2,1% (±3,3) |
| Maior probabilidade, com golos | 1823 | 70,1% | −4,9% |
| Golos, só nos dias sem vitória | 350 | 62,0% | −9,0% |

Nesta tabela a margem foi tirada pela potência; na mais recente é tirada como na app (Shin), e por isso os dias não são os mesmos. Nenhuma regra dá lucro garantido, e a página diz isso.

## Testado e deixado de fora (dezembro de 2026)

- **43 sinais juntos** (forma, remates, cantos, sorte na finalização, confronto direto, descanso, fase da época, dia e hora) num modelo de árvores sobre a previsão atual, 17 958 jogos, sempre com treino no passado: 1X2 +0,0018 (pior), mais de 2,5 +0,0005, ambas marcam +0,0002. O modelo já usa o que estes dados têm.
- **Mais golos quando as duas equipas estão em boa forma:** −0,0003 nos golos, no limite do acaso, e +0,0002 no 1X2.
- **Onze sem os titulares habituais:** 401 jogos, 0,34 ± 1,08 golos. Sem sinal claro; repetir quando houver uns 3000.
- **Campeonatos em que o modelo falha sempre:** a falha na primeira metade dos dados não prevê a da segunda (correlação 0,02 a 0,11 em 43 campeonatos).

## Selo do registo

`scripts/selar.ts` corre no fim de cada recolha e junta um bloco a `selos/AAAA-MM.json`: código de cada prognóstico, resultado e escolha que mudou, mais o selo do bloco anterior. O primeiro bloco (n = 0) sela o que já existia e não prova que foi gravado antes dos jogos; os seguintes provam. Um prognóstico só pode voltar a ser selado até 15 minutos depois do início do jogo, e um resultado só uma vez.

Deteta alterações, não as impede. Quem controla o repositório podia refazer a corrente inteira; para isso se notar, cada aparelho guarda o último selo que viu e o selo do dia vai para o OpenTimestamps (só o código, sem dados). O carimbo fica confirmado na rede Bitcoin umas horas depois.

## Mercados de golos

Sem odds de golos, o total do modelo recua para a média de golos da liga (`TOTAL_KEEP` 0,45) e a diferença entre equipas mantém-se. Escolhido em 9485 jogos de 41 ligas da ESPN e medido nos 9486 seguintes: mais de 1,5 golos −0,0055 de Log Loss (−0,0075 a −0,0032), 2,5 −0,0047 (−0,0072 a −0,0022), 3,5 −0,0076, ambas marcam −0,0034, 1X2 igual. Testado e deixado de fora: dispersão dos golos além de Poisson, rho por fase da época, dias de descanso e três jogos em sete dias (ganho de 0,0003 no 1X2 das ligas principais, mas pior nas outras).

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

## Durante o jogo

`live-model.ts` calcula os golos que faltam a cada equipa: golos previstos antes do jogo × parte do jogo que falta × ajustes. Os ajustes foram medidos, não escolhidos: um vermelho a mais corta cerca de 38% dos golos da equipa; quem perde por um marca cerca de 13% mais.

Ajustado em 760 jogos (Premier League e La Liga 2015/16) e testado em 380 da Serie A, em oito momentos de cada jogo:

| | Perda de Poisson | Golos que faltavam (previsto / real) |
|---|---|---|
| Ajustes anteriores, escolhidos à mão | 0,8257 | 1,24 / 1,30 |
| Modelo atual | 0,8018 | 1,32 / 1,30 |

Diferença: −0,024, intervalo de 95% de −0,033 a −0,013. Com odds como ponto de partida, remates, golos esperados e domínio territorial não melhoraram a previsão: só contam quando não há odds. Os votos dos agentes ao vivo também deixaram de mexer na probabilidade.

Revalidação com épocas recentes: ao intervalo, 12 908 jogos de 22 ligas de julho de 2024 a setembro de 2026, com odds e sem vermelhos (o ficheiro não diz o minuto deles). O modelo de 2015/16 previa 2% de golos a mais; com a correção a razão entre real e previsto é 0,996. A diferença de perda é −0,0003 (−0,0007 a +0,0001), ou seja, o modelo antigo aguentou bem. A fatia de golos depois dos 85 minutos subiu com os descontos mais longos (4816 golos de seleções desde 2023), e a curva foi ajustada. O efeito dos vermelhos continua a ser o de 2015/16.

## Pressão

`/api/espn/soccer/plays` lê as jogadas com posição da ESPN e reduz cada uma a sete valores. `match-pressure.ts` calcula:

- Domínio: fatia dos passes feitos no último terço, no jogo e nos últimos 15 minutos.
- Hipótese de golo de cada remate, por distância, ângulo, cabeça e livre. No teste (Serie A): perda 0,248, contra 0,230 do modelo da StatsBomb, que conhece a posição dos defesas; 874 golos previstos, 858 reais.
- Perigo por zona, para o gráfico de momentos.

A pressão explica o jogo e aparece no cartão, nos agentes e no Telegram. Não altera a probabilidade. Só é lida para o jogo aberto.

## Prova e recolha gratuita

`scripts/recolher.ts` corre no GitHub Actions (`recolher-dados.yml`) e escreve no ramo `dados`, sem usar a base de dados:

- `previsoes/`: prognóstico e votos de cada agente, gravados antes do jogo. Depois do início não mudam (`evidence.ts`).
- `historico/`: resultados e remates de 18 meses. Serve o modelo das equipas quando a base de dados não responde.
- `fichas/` e `equipas.json`: golos esperados, domínio e onzes dos jogos recentes (`team-profile.ts`).
- `resumo.json`: erro da previsão contra a odd de fecho, calibração, modelo ao vivo e valor de cada agente.

Situação de cada agente:

| Situação | Regra |
|---|---|
| Ensaio | Menos de 200 votos em jogos terminados |
| Ajuda | Acerta mais do que a odd de fecho previa, ou a odd mexe-se a favor do voto, com 3,3 erros-padrão. O limite alto desconta a sorte de haver mais de 100 agentes |
| Repete o favorito | 80% ou mais dos votos no favorito |
| Retirado | 500 votos sem provar que ajuda. Deixa de votar na app e no Telegram, mas continua a ser medido |

A app lê tudo por `/api/dados/*`. A memória do bot tem um recurso próprio (`server/carried-state.ts`): com a base de dados parada, o agendador guarda-a cifrada e devolve-a na chamada seguinte.

## Dados e projetos usados

- [StatsBomb Open Data](https://github.com/statsbomb/open-data): dados dos ajustes acima. A app só leva os coeficientes.
- Ideias de método: [socceraction](https://github.com/ML-KULeuven/socceraction) (valor por zona), [penaltyblog](https://github.com/martineastwood/penaltyblog) (modelos de golos), [mplsoccer](https://github.com/andrewRowlinson/mplsoccer) (desenho do campo). Nenhum código foi copiado.

## Odds de referência

`/api/odds` (The Odds API, plano gratuito, `THE_ODDS_API_KEY`) traz Pinnacle, Betfair Exchange, Matchbook e Betclic. `sharp-odds.ts` tira a margem à Pinnacle, ou às bolsas quando ela falta, e compara com a Betclic. Há valor a partir de 2%; acima de 15% assume-se erro de dados. As odds são da Betclic francesa: a escrita à mão tem prioridade. A percentagem publicada continua ancorada na ESPN.

## Stakes

`kelly.ts`: um quarto de Kelly vezes v² / (v² + odd²·s²), com v o valor esperado e s o erro da probabilidade (Baker e McHale, 2013). O erro vem dos jogos da equipa com menos histórico. Sem amostra não há stake.

## Outras modalidades

`elo.ts`: Elo com margem de vitória, casa e descanso; no ténis, geral e por piso.

| Teste | Jogos | Elo | Percentagem de vitórias | Diferença (IC 95%) |
|---|---|---|---|---|
| NBA 2009–2015 | 8956 | 0,593 | 0,616 | −0,024 (−0,029 a −0,019) |
| NFL desde 2020 | 994 | | | −0,014 (−0,028 a 0,000) |

Contra o mercado da NFL o Elo perde (0,634 contra 0,608 em 1917 jogos): serve para prever, não para encontrar valor. O teste de cada liga com jogos recentes está em `elo.json`, no ramo `dados`, e muda com cada recolha. A recolha mede cada liga com os jogos dela: escolhe parâmetros nos 60% mais antigos, testa nos 40% mais recentes e só ativa o Elo se o intervalo de 95% for todo melhor.

## Quando a ESPN falha

O quadro do dia passa para a football-data.org (`FOOTBALL_DATA_KEY`, gratuita): 12 competições, resultados com atraso, sem odds nem estatísticas. O aviso aparece no topo da app.

## Limites

- Não há vantagem comprovada contra as casas. Com a previsão ancorada no mercado, a odd dessa casa nunca aparece como valor; só outra casa que pague acima do preço justo.
- As odds do teste são da Bet365 antes do jogo; as da app vêm da ESPN.
- Com o jogo a decorrer, o ponto de partida são as odds de fecho; sem elas, as de abertura.

## Aprendizagem contínua

`src/lib/learning.ts`, corrido pela recolha gratuita, lê os prognósticos gravados e os resultados e escreve `aprendizagem.json` no ramo `dados`.

- **Mercados:** desvio em logit por cima da calibração de origem, com peso inicial de cerca de 150 casos e meia-vida de 600. Só entra em uso com 60 casos e se tiver reduzido o erro em jogos que ainda não conhecia. Os mercados presos ao 1X2 ficam de fora, para o cartão bater certo.
- **Agentes:** o peso no voto (0,4 a 1,6) sobe com os acertos acima do que a odd de fecho previa. Quem repete o favorito nunca passa de 1. Os pesos não alteram as percentagens 1X2.
- **Registo:** guarda a probabilidade antes da correção aprendida, para não aprender com os próprios ajustes.

## Conversa das apostas ao vivo

`src/lib/conversa.ts` escolhe, segue e fecha as apostas; `server/conversa.ts` fá-la avançar no máximo uma vez a cada 45 segundos, com o relógio da app (`server/relogio.ts`), sem ninguém a ter aberta. O relógio é uma fila da Vercel: cada volta marca a seguinte, de minuto a minuto com jogos a decorrer e até 10 minutos sem nada, e abranda sozinho para gastar no máximo metade do plano gratuito. Se parar, qualquer visita à app o repõe. `GET /health` mostra a última volta. As odds ao vivo leem-se no máximo de 3 em 3 minutos e uma aposta recusada pelo preço não se volta a propor durante 10. A recolha guarda-as em `vivo.json` (`scripts/vivo.ts`), sela-as ao chegarem e junta-as à contagem, ao arquivo e à evolução.

Só entram os tipos que bateram certo ao intervalo. Escolha de `liveChoices` em 22 115 jogos desde julho de 2023, com odds de partida: 75,8% previsto, 77,6% real. Mais golos 75,3/78,5; não perder 76,9/76,4; poucos golos 76,2/75,8; golo de uma equipa 76,5/80,3. "Vence" e "não há empate" prometiam 3 a 5 pontos a mais e ficaram de fora. A medição é ao intervalo; noutros minutos ainda não foi medida.

Quem perde por um empata mais vezes do que os golos dizem (19,9% previsto, 22,9% real): `liftDraw` soma 0,18 em logit. Em 18 126 jogos posteriores ao ajuste a previsão 1X2 melhorou (z 3,1).

## Centro de cada categoria (dezembro de 2026)

O centro das faixas passou de 1,16/1,42/2,00 para 1,13/1,35/1,75. Em 511 dias (2555 apostas por categoria) o acerto subiu de 85,7/70,6/52,1% para 87,8/75,0/57,9%, com odds médias mais baixas. É troca de risco, não é vantagem sobre a casa. "Ambas marcam" acertou 52% em 994 escolhas, como previsto: a série de 2 em 10 foi azar.

## Futebol ao vivo, odds altas e odd mínima (27 de dezembro de 2026)

**Campeonatos abertos.** Ao começar o jogo, estes jogos perdiam a previsão e a odd de golos e passavam a contar com cerca de 2,7 golos, fosse qual fosse a liga. `open-games.ts` guarda agora ambas até ao fim.

**Total de golos pela odd do empate.** Sem odd de mais/menos golos, `totalFromDraw` tira o total da probabilidade do empate e pesa 80% contra 20% do modelo. Em 64 mil jogos: 2,6736 previsto, 2,6737 real.

**Odds altas.** `highChoices` propõe apostas entre 42% e 66,5%, marcadas com `alta` e contadas à parte (grupos com `+`). Só saem tipos com pelo menos 150 casos medidos e sem prometer a mais. `odd-vivo.ts` guarda a odd mínima de cada pessoa, na app e no bot (`a:o:<odd>`); quem não escolhe recebe só as habituais.

**Prioridade.** O futebol vem primeiro na lista e na conversa. Na volta em que envia, as outras modalidades esperam pela seguinte.

**Voleibol português.** `scripts/voleibol-pt.ts` lê os resultados da federação e só publica as previsões com 20 jogos testados e perda até 0,62.

**Neon.** Com a memória cifrada do agendador recente (menos de uma hora), o bot não abre a base de dados e acerta-se com ela de seis em seis horas.

## Vozes, ritmo e odd de fecho (27 de dezembro de 2026)

**Vozes.** Nos 109 jogos gravados pela app, os agentes sem ligação ao favorito que leem os mesmos dados deram o mesmo voto em 95% a 100% das vezes. `VOICES` em `agent-evidence.ts` junta-os: últimos resultados, golos recentes, classificação, movimento da odd, onze inicial e finalização. Mais onze agentes passaram para o grupo dos que seguem o favorito. As percentagens do jogo não mudam; muda o acordo entre agentes, que deixa de contar ecos.

**Ritmo ao vivo.** `TIP_GAP`: pelo menos 6 minutos entre duas apostas de futebol, começando pela mais forte. As outras modalidades esperam pelo futebol e pelo mesmo intervalo entre si.

**Odd de fecho nos golos.** `closingGoalsChance` tira a hipótese dos mercados de golos da diferença e do total que as odds de fecho implicavam. Até aqui só se comparavam os mercados 1X2, 12 das 78 escolhas decididas. Os campeonatos abertos continuam sem comparação: não há odd de fecho.

**Prognósticos entre 50% e 60%.** Tinham acertado 50,2% contra 54,8% previstos em 227 casos dos mesmos 92 jogos. Em 15 406 jogos desde julho de 2024, com a correção que já existia, a diferença por mercado fica entre 0 e 1,8 pontos nos tipos com mais de mil casos (ambas marcam 54,6 previsto e 54,5 real; mais de 2,5 golos 54,5 e 54,0). Não se mexeu: a série curta não chega para contrariar esta.

**Ficheiros.** `evolution-agents`, `football` e `agent-prematch` foram partidos em `evolucao-modelos`, `matriz-golos`, `previsao-ao-vivo` e `estudo-pre-jogo`. O resultado de 80 jogos simulados ficou igual ao de antes, carácter a carácter.

## Preços reais, odd de fecho e Aposta do dia (27 de dezembro de 2026, segunda parte)

**Odd real e de fecho.** `bestPrices` lê as casas de cada escolha publicada e volta a ler uma vez nos 45 minutos antes do início. A melhor odd fica em `melhor`; a hipótese das casas sem margem fica em `fechoP` quando não há outra odd de fecho. Assim também os campeonatos pequenos e as outras modalidades passam a ter as duas. O relógio de `/api/avisos/passagem` faz a leitura sem ninguém ter a app aberta, dentro do limite gratuito.

**Aposta do dia.** 877 a 900 dias desde julho de 2018, 12 campeonatos, vitória com uma casa a pagar o justo:

| Regra | Dias | Certas | Retorno | Certas até jul/2023, 2023–25, 2025–26 |
|---|---|---|---|---|
| 1,25 a 1,60, a que paga melhor (anterior) | 877 | 70,2% | +0,9% (±4,4) | 69,6 / 70,6 / 75,4 |
| **1,20 a 1,40; sem nenhuma, até 1,60** | 900 | 73,8% | +2,2% (±4,0) | 73,1 / 74,0 / 79,7 |
| Só 1,20 a 1,40 | 531 | 78,5% | +3,4% | 78,4 / 79,0 / 78,6 |
| Com mais/menos 2,5 golos | 944 | 70,8% | +2,1% | 69,9 / 73,3 / 71,2 |

A nova acerta mais 3,5 pontos (±2,0) nos mesmos dias. É em boa parte troca de risco: a odd média desce de 1,45 para 1,39. O retorno não se distingue de zero (a diferença é +1,7 ± 2,8 pontos), depende da forma de tirar a margem, e a regra foi escolhida entre várias nos mesmos jogos. Só escolhe depois de comparadas todas as candidatas, ou a 90 minutos do primeiro jogo.

**Golos ao vivo por campeonato.** Em 26 410 jogos até 2024 mediu-se quanto cada campeonato marca a mais ou a menos na 2.ª parte e aplicou-se aos 11 926 seguintes: perda 0,87823 contra 0,87801 sem isso. Fica de fora.

**A casa nas contas ao vivo.** `bookWeight` começa em zero e passa a metade quando, em pelo menos 60 apostas decididas com preço, a média das duas contas errar menos do que a nossa sozinha.

**Voleibol português.** A recolha junta as épocas de 2023/24 a 2025/26 da federação aos jogos desta época.

**Odds de 1,65 para cima, ao vivo.** As apostas de odd alta passam a ter pelo menos 1,65 (hipótese entre 42% e 60,6%): até 4 por hora e 14 por dia no futebol, 2 e 7 nas outras modalidades, alternadas com as habituais. Em 25 tipos e momentos medidos no futebol, só um prometia mais 2,7 pontos do que cumpria; os que passam o limite não saem.

**Páginas.** O cartão de um jogo ficou em `CartaoJogo`, o que se vê ao abri-lo em `DetalheJogo` e o motor dos agentes só se carrega quando é preciso (`useMotor`). A página Hoje passou de 120 para 24 KB e a Jogos de 112 para 21 KB.

## Tipos em pausa e teste em segredo (27 de dezembro de 2026)

`src/lib/tipos.ts` refaz a história de cada tipo de aposta pela ordem em que as apostas se decidiram:

- **Para** quando, em pelo menos 8 das últimas 25, acertou menos 1,2 desvios-padrão do que o previsto. É um limite curto de propósito: um tipo bom também pode parar por azar, e então o teste devolve-o depressa.
- **Em pausa** não se envia, não se mostra e não conta nos resultados. Continua a ser proposto à parte, sem limite por hora (`teste` em `advance` e `advanceSports`), e fecha-se com os resultados reais. Guarda-se em `vivo-teste.json`.
- **Volta** com pelo menos 20 apostas de teste, mais certas do que as prometidas por meio desvio-padrão e uma percentagem melhor do que quando parou. Depois recomeça do zero.

Antes dos jogos vale a mesma regra; o teste usa a hipótese gravada em `previsoes` para todos os jogos posteriores à pausa. O estado sai sempre dos registos, por isso não se perde se a memória do servidor falhar. A página Ao vivo mostra-o em "Onde acertamos"; o Acerto mostra-o em "Acerto por tipo de aposta".

## Voleibol português: jogos repetidos (27 de dezembro de 2026)

A página da federação dava cada jogo duas vezes: uma linha certa e outra com um árbitro no lugar da equipa ou com as equipas trocadas. As contas anteriores ficaram inválidas. `onlyReal` retira as linhas falsas ao ler e também do que já estava guardado.

Com os dados limpos (638 jogos masculinos e 648 femininos desde 2023/24), nos jogos de 2025/26 e 2026/27, previstos antes de serem conhecidos:

| Prova | Jogos | Vencedor certo | Perda |
|---|---|---|---|
| Masculino | 235 | 77,0% | 0,474 |
| Feminino | 248 | 78,6% | 0,444 |

**Simulador.** Já não carrega odds sozinho: só diz se compensa a odd que a pessoa escreve. Retirou-se a simulação por sorteio, que repetia as contas exatas com menos rigor.

## Múltiplas (27 de dezembro de 2026)

`src/lib/multiplas.ts` junta, em cada recolha a partir das 8 da manhã, as apostas mais seguras de todos os jogos do dia: futebol (a melhor cautelosa e a melhor normal de cada jogo, já com as contas dos agentes e o que se aprendeu) e as escolhas das outras modalidades.

- **Hipótese mínima de 65%** (`FLOOR`), produto das hipóteses de cada jogo. O número de jogos, de 2 a 5, é o que couber nessa conta. Acima de 80% a odd não compensa.
- Cada jogo tem de 78% a 94% e só entra numa múltipla. Primeiro vão as apostas que os agentes também escolheram e os jogos com odds publicadas; sem odds, só um por múltipla.
- Até 6 por dia, em grupos de 3 com pelo menos 2 horas e meia entre eles.
- **Travão** (`braked`): se, em pelo menos 8 das últimas 20, acertarem menos 1,2 desvios-padrão do que o previsto, passa a sair uma de cada vez, com 72% no mínimo e jogos a partir de 84%.
- Só se diz a odd mínima, porque odds de casas diferentes não se podem juntar.
- Uma errada perde a múltipla logo. Um jogo adiado sai da conta e a odd desce. Se um jogo for a prolongamento e não se souber o resultado aos 90 minutos, a múltipla não conta, a não ser que outra perna já tenha falhado.
- Os tipos em pausa não entram. O acerto conta-se à parte (`x` em `contagem.json`), para não contar duas vezes a mesma aposta.

Medido com `buildMultis` em jogos passados, com a hipótese das odds sem margem, em vitórias e dupla hipótese:

| Período | Dias | Por dia | Certas | Prometidas |
|---|---|---|---|---|
| jul/2018 a jun/2023 | 1 458 | 4,0 | 69,3% | 69,1% (±1,2) |
| jul/2023 a jun/2025 | 510 | 3,9 | 70,7% | 69,1% (±2,0) |
| desde jul/2025 | 218 | 3,8 | 72,9% | 69,1% (±3,2) |

No total, 70,0% para 69,1% (±1,0): cumprem o que prometem. A odd média justa é 1,45. Os golos e as outras modalidades dentro das múltiplas não foram medidos. Isto mede as odds e não a hipótese da app. Com a da app há 95 jogos fechados: nas apostas entre 78% e 95%, 157 certas em 182 (86,3%, previstas 84,0%); nas que os agentes também escolheram, 43 em 49 (87,8%, previstas 80,8%). São poucas e várias são do mesmo jogo.

**Lucro.** Não está provado. As regras anteriores (tripla a 44%, quádrupla a 28%) acertavam o que prometiam, mas o dono quer acerto alto e saíram.

**Ao vivo não há múltiplas.** Juntando cada aposta ao vivo de 27 de dezembro à seguinte, acertavam 13 em 35, quando a conta prometia 20; com todos os pares de jogos diferentes, 248 em 656 para 377 prometidas.

**Cartão do resultado.** Cada aposta decidida, certa ou errada, tem um cartão próprio na página Ao vivo e no Telegram, em resposta ao cartão da aposta (`resultSvg`, `multiSvg`).

**Aviso.** `pushMultis` avisa o telemóvel uma vez quando só falta um jogo para a múltipla ficar certa.

## Ao vivo: o que falhou a 27 de dezembro de 2026

Das primeiras 42 apostas acertaram 25, para 31 prometidas. A falha está quase toda nos campeonatos da fonte aberta: 4 em 13 para 9,2. Nos outros, 21 em 29 para 21,8.

- **Causa.** Até à versão das 20:40, um jogo desses campeonatos a decorrer perdia os golos esperados do campeonato e usava a média geral. Em Bechem–Medeama contava com 2,55 golos em vez de 2,11. Nove das 13 saíram assim.
- **Agora.** Esses campeonatos contam-se também à parte (`SMALL`). Com 4 em 13 ficam em pausa e só voltam depois de passarem o teste em segredo, já com as contas certas. O teste não tem os limites da prova (campeonato conhecido ou odd à vista) e lê também o registo guardado, para não se perder ao fim de dois dias e meio.
- **Mais seguras.** O centro passa de 0,77 para 0,80 e o mínimo da prova de 0,72 para 0,76. Em 5 534 jogos de julho de 2026 em diante, 82,1% certas (previstas 81,4%); antes 79,2%. A odd média desce de 1,28 para 1,23: é troca de risco.
- **Odds altas.** Deixam de se procurar as de cerca de 2,10 (48% certas); ficam entre 1,65 e 2,00.

## Ao vivo e Telegram iguais; mensagens do administrador (27 de dezembro de 2026)

- O bot recebe tudo o que a página Ao vivo mostra: apostas (também as de odd alta), resultados, múltiplas, resumo do dia, golos, expulsões e "Começam daqui a pouco". Golos e avisos seguem sem som. `/alertas` deixa cada conversa escolher.
- `server/mensagens.ts`: o administrador escreve na página Ao vivo (`POST /api/conversa`) ou na conversa privada do dono com o bot (`/mensagem texto`). O servidor exige a sessão de administrador e a mesma origem. Guardam-se 10 dias na memória do servidor, à parte da conversa. Apagar retira da app e do Telegram. Os identificadores das conversas nunca saem do servidor.

## Odds de 1,20 a 4 e múltiplas grandes (28 de dezembro de 2026)

- **Ao vivo** há três faixas, cada uma com a sua vez: habituais (1,20 a cerca de 1,35), odd alta (1,65 a 2) e odd de 2 a 4 (`longChoices`, grupos com "++"). As últimas saem no máximo 2 por hora e 8 por dia.
- **Prova.** 13 859 jogos, seis momentos cada um, hipóteses de 25% a 50%, julho de 2025 em diante (real / previsto): vence o favorito 39,4/37,7; mais 2 golos 36,8/37,4; mais 3 golos 35,2/35,3; golo de uma equipa 38,7/38,2; ambas marcam 39,1/37,6; vence sem sofrer 36,2/35,3; favorito e mais de 2,5 golos 36,8/35,2. Ficaram de fora por prometerem a mais: empate 33,0/34,3, "menos golos" 34,2/36,0 e "não sofre golos" 35,8/37,6.
- `medir-vivo.ts` passa a medir estes grupos (edição 8); sem medição não se envia nenhum.
- **Antes dos jogos** há até quatro por dia (`buildLongPicks`, campo `grande`), de jogos e tipos diferentes e só com odds publicadas. Prova em 14 337 jogos, com os tipos usados a menos de 1,3 pontos do previsto. Contam nos resultados, mas não na categoria Arriscadas; aprendem, param e voltam com chave própria (`marketKey`, "++").
- **Coerência.** Duas apostas no mesmo jogo têm de poder acertar as duas (`canBoth`), ao vivo e antes do jogo.
- **Múltiplas grandes** (`buildBig`): 7 a 10 jogos, cada um com 82% ou mais, até duas por dia, sem repetir jogos entre elas. Prova em 2 318 múltiplas (real / previsto): 7 jogos 60,7/62,2; 8 jogos 57,5/58,0; 9 jogos 54,2/54,1; 10 jogos 50,7/50,3. Não inclui jogos sem odds nem outras modalidades. Contam-se à parte das normais (`grandes`).
- **Testado e recusado:** baixar os golos esperados nos campeonatos onde se marca pouco. Em 14 337 jogos a previsão piorava 1,7 ± 0,5 por mil, e também nos próprios campeonatos de poucos golos.
- **Acontecimentos.** Golo, golo anulado, expulsão e fim do jogo saem em cartão para os jogos com apostas ao vivo, das múltiplas abertas e das escolhas do dia, com o estado de cada aposta. No Telegram seguem só imagens; texto só o do administrador, ou quando a imagem não se consegue desenhar.

## Jogadores, cantos, combinadas e 2.ª parte (28 de dezembro de 2026)
O dono pediu mais mercados, no futebol e nos outros desportos.

**Cantos e remates das equipas** (`src/lib/especiais.ts`). Aprendem-se por ordem de tempo com `historico/` e a diferença de forças das odds. A fonte traz 1 150 jogos com tudo a zero, porque não publicou os números: não contam. Medidos em 16 045 jogos que ainda não conheciam, 35 dos 36 tipos ficam a menos de 1,8 pontos do prometido. "Menos cantos no jogo" de odd baixa falhou (74,7 previsto, 72,4 certo) e não sai.

**Jogadores** (remates e remates à baliza no futebol; pontos, triplos, ressaltos e assistências na NBA; remates na NHL). `scripts/especiais.ts` lê os números de cada jogo na ESPN, com um limite de pedidos por volta (90 NBA, 60 NHL, 110 futebol), e guarda-os em `jogadores/`. O histórico enche-se aos poucos.
- Cada tipo é medido em jogos anteriores, por ordem de tempo. Só sai com 250 casos ou mais e a prometer o que cumpre.
- Só entram titulares habituais. Se o jogador não entrar em campo, a aposta não conta.
- Até 8 por dia de cada fonte (4 na NHL), dois por jogo e um por jogador.
- Odd justa, sem margem: não há preço gratuito destes mercados para comparar.

**Combinadas e 2.ª parte ao vivo.** Medidas em jogos posteriores aos do ajuste (previsto / certo, em %):

| Grupo | Odd | Previsto | Certo |
|---|---|---|---|
| combinada | baixa | 75,8 | 76,2 |
| combinada+ | 1,65 a 2 | 55,2 | 55,2 |
| combinada++ | 2 a 4 | 35,4 | 36,6 |
| parte | baixa | 75,5 | 75,4 |
| parte+ | 1,65 a 2 | 54,5 | 54,9 |
| parte++ | 2 a 4 | 37,0 | 37,0 |

As apostas da 2.ª parte guardam o resultado ao intervalo no nome (`2P 1 @0-1`) e fecham com o resultado final.

**Fechos.** Quando os números finais chegam com a recolha, a conversa e o Telegram recebem um só cartão com o que se decidiu. Contam à parte, na contagem "Jogadores e cantos".

**Deixado de fora.**
- Baixar os golos esperados nos campeonatos de poucos golos: piorou 1,7 por mil (margem 0,5) em jogos novos.

**Zeros falsos no histórico.** Os mesmos jogos contavam na força das equipas como jogos sem remates. Tirá-los não mudou o acerto (−0,14 ± 0,44 por mil em 1 589 jogos), por isso saem só para os números das equipas ficarem certos.

## Cantos ao vivo, NFL, fecho rápido e ausentes (28 de dezembro de 2026)
**Minuto de cada lance** (`src/lib/ritmo.ts`, `jogadores/ritmo.json`). O relato da ESPN traz o minuto de cada canto e remate. Só se aceita um jogo cujo relato bata certo com os totais oficiais, com folga de um: foi assim em 99% dos jogos com relato.

**Cantos e remates ao vivo** (`src/lib/cantos-vivo.ts`, `src/lib/conversa-cantos.ts`). Junta o que se esperava antes do jogo, o que já houve e o resultado do momento. Os pesos foram escolhidos com 489 jogos (28 de novembro a 28 de dezembro de 2026). Prova em 241 jogos fora desse ajuste, que são mais antigos do que ele, em sete minutos de cada um:

| Tipo | Previsto | Certo |
|---|---|---|
| cantos no jogo, mais, segura | 77,2 | 79,3 ± 2,1 |
| cantos no jogo, menos, segura | 77,2 | 75,1 ± 2,2 |
| à baliza no jogo, mais, segura | 77,0 | 77,3 ± 2,2 |
| à baliza da equipa, menos, segura | 77,0 | 75,4 ± 1,4 |
| remates da equipa, mais, segura | 76,9 | 79,8 ± 1,3 |

Falta a prova em jogos posteriores a 28 de dezembro; os resultados reais dão-na. Os tipos que prometem a mais ficam bloqueados: com 934 jogos eram sete, todos de "menos". Durante o minuto 45 e os descontos não se propõe nada, porque o relato junta os descontos ao minuto 45 e aí a conta falhava 6 a 7 pontos. Não há preço destes mercados para comparar: só se pode falar em acerto, nunca em vantagem.

A prova repete-se em cada recolha (`ritmo.json`). Um tipo só sai com 1 500 medições e a cumprir. Uma aposta por jogo, entre os minutos 20 e 75. Um canto só conta depois de confirmado na leitura seguinte.

**Com menos um jogador.** Medido em 79 jogos de 1 de novembro a 28 de dezembro. A equipa com dez faz menos 35% cantos, menos 40% remates e menos 50% à baliza. A outra faz mais 50% de cada. Esses jogos serviram para medir o efeito, por isso não contam como prova. A prova vem dos jogos anteriores (a recolha vai buscá-los aos poucos) e dos novos. Pede as mesmas 1 500 medições. Até lá não sai nenhuma aposta destas. Dez contra dez e dois a menos ficam de fora.

**Jogadores da NBA durante o jogo** (`src/lib/nba-vivo.ts`). No fim do 1.º período, ao intervalo e no fim do 3.º, junta-se o que se esperava do jogador ao que já fez. Com o jogo desnivelado conta-se com menos. Medido em 457 jogos, cada previsão feita só com os jogos anteriores:

| Pontos | Previsto | Certo |
|---|---|---|
| fim do 1.º, segura | 76,8 | 77,1 (1 993) |
| intervalo, segura | 76,3 | 75,9 (1 671) |
| fim do 3.º, segura | 76,2 | 73,2 (890), fica bloqueada |
| intervalo, odd alta | 38,9 | 42,1 (2 480) |

Dos 35 tipos medidos, 29 cumprem com casos que cheguem. Um tipo só sai com 500 casos e a cumprir; a prova repete-se em cada recolha. Uma aposta por jogador, duas por jogo, e o futebol fala primeiro. A tabela do jogo só se pede nas pausas e no fim. Não há preço destes mercados para comparar.

**Cartões amarelos** (`scripts/cartoes.ts`). Os mesmos cálculos dos cantos, com os amarelos de cada equipa. Medido em 1 552 jogos: os 12 tipos cumprem.

| Tipo | Previsto | Certo |
|---|---|---|
| equipa, mais, segura | 76,9 | 80,5 (1 795) |
| equipa, menos, segura | 76,6 | 78,4 (2 736) |
| jogo, mais, segura | 76,0 | 75,3 (1 343) |
| jogo, menos, segura | 77,3 | 78,3 (1 523) |

Ainda não se conta com o árbitro: não há essa informação grátis de forma regular. Não há preço destes mercados para comparar.

**Cantos antes do minuto 10.** Dão-se antes do jogo, com a mesma regra dos outros tipos (250 casos). Pelo menos 1 no jogo: 61,3 previsto, 62,8 certo em 603.

**NFL** (`scripts/nfl-jogadores.ts`). Dados nflverse, licença CC BY 4.0, com a ligação à vista na página. A lista de presenças dá os zeros que faltavam. Medido em 524 jogos: passe, corrida, receção e receções cumprem; touchdowns só em odd alta (35,1 previsto, 35,0 certo). Quem está dado como ausente não entra.

**Fecho rápido** (`server/especiais.ts`). Quando o jogo acaba, o relógio vai buscar os números à ESPN e fecha à segunda leitura. A recolha confirma depois.

**Ausentes.** Até 75 minutos antes do jogo vê-se se o jogador está no onze (futebol) ou dado como ausente (NBA, NHL e NFL). Avisa-se uma vez. Se houver no mesmo jogo outra aposta provada, com hipótese parecida (até 12 pontos de diferença) e de um jogador que joga, entra no lugar dela. As duas ficam no registo: se o ausente não jogar, a dele fica nula.

**Múltiplas.** Cantos e jogadores só entram tipo a tipo, depois de 60 apostas a sério decididas desse tipo e a acertar pelo menos o prometido, uma por múltipla. Nas grandes não entram.

## Remates ao vivo, preço das casas, NHL e árbitros (28 de dezembro de 2026, noite)

**Remates e golos que faltam** (`src/lib/remates-vivo.ts`). A equipa que rematou mais do que se esperava marca mais até ao fim (peso à volta de 0,22, igual em cinco períodos seguidos). Em 2 303 jogos que a conta não conhecia, o ganho é 1,08 ± 1,03 por mil golos esperados: está no limite, e ver a mesma conta todos os dias pode dar um "sim" por acaso. Por isso não mexe em nada e não se liga sozinho. Cada recolha volta a medir; quando passar 2,3 erros-padrão, o registo diz "PRONTO" e medem-se então os tipos de aposta com os remates dentro, antes de mudar `APPROVED`. A recolha vai buscar 250 jogos antigos por volta, de todos os campeonatos.

**Preço das casas.** 97 577 apostas de vitória e de golos entre 50% e 88%, desde julho de 2018:

| Preço | Até junho de 2024 | Depois |
|---|---|---|
| Uma casa só | −3,6% | −4,5% |
| A melhor de todas | +0,1% (± 0,6) | −2,1% (± 1,1) |
| A melhor, só quando paga menos de 97% do justo | −4,5% | −5,2% |
| A melhor, entre 97% e o justo | −0,3% | −0,7% (± 1,5) |
| A melhor, do justo até 2% acima | +1,8% (± 1,5) | +3,5% (± 4,3) |

Comparar casas corta quase toda a perda. O ganho acima do justo não está provado no período recente, e a app não o promete. Em Prognósticos cada aposta diz "Compensa", "Quase no mínimo" ou "Abaixo do mínimo", e há um filtro só com as que compensam. Os Resultados mostram à parte o que renderam essas.

**Futebol antes do jogo.** 96 decididas: 67,7% certas, 67% previstas. A falha do futebol vinha das apostas ao vivo de 27 de dezembro (14 em 27), antes das regras novas; no dia 28 foram 6 em 8. Não se mexeu nas contas.

**NHL durante o jogo.** A mesma conta da NBA com os remates à baliza, no fim do 1.º e do 2.º períodos (`readPeriods`, `nhl-vivo.json`). Sai só com 500 casos e a cumprir.

**Árbitros** (`src/lib/arbitros.ts`). A recolha guarda o árbitro de cada jogo, quando a ESPN o diz, e mede se ajuda a prever os amarelos. Só passa a contar depois de provado.

## Quanto gasta cada volta do relógio

- Em 29/12 cada volta gastava 3,3 segundos de processador e o orçamento do dia (240) acabou antes da noite: o passo caiu para 10 minutos em pleno Benfica–Sporting.
- Campeonatos sem jogos a decorrer nem a começar nos 6 minutos seguintes só se voltam a pedir passados 5 minutos (20 se não tiverem jogos nesse dia). O quadro copia-se sem passar por texto. No teste local uma volta passou de 0,58 para 0,34 segundos.
- O orçamento reparte-se por peso: das 14h às 23h cada hora vale por duas da madrugada.
- Cantos e jogadores: até 8 jogos por volta, e um jogo acabado há mais de 25 minutos fecha à primeira pergunta.

## Pré live na conversa

- `src/lib/pre-vivo.ts` leva à conversa e ao Telegram os prognósticos da página Prognósticos: futebol, outras modalidades, cantos e jogadores. Cartão azul, por jogo, com a hipótese de cada aposta no anel.
- Entram na hora anterior ao jogo, de 25 em 25 minutos, até 8 apostas por cartão. Um jogo nunca se parte em dois cartões.
- Cada aposta fica marcada como certa ou errada no próprio cartão. O resultado anuncia-se uma vez: no cartão do fim do jogo ou, quando esse não existe, no cartão "Pré live, resultados".
- Contam só como prognósticos de antes do jogo: o acerto ao vivo não muda.

## Odds mais fortes e múltiplas altas (30 de dezembro de 2026)

- **Simples de odd 2 a 4 antes dos jogos** (`buildLongPicks`): até 8 por dia em vez de 4, no máximo duas do mesmo género. Os tipos e a prova são os mesmos (14 337 jogos). Ao vivo passam a sair até 3 por hora e 14 por dia. Nas primeiras 59 apostas com odd de 2 ou mais acertaram 32, para 25 previstas: ainda são poucas.
- **Múltiplas altas** (`buildHigh`): 4 a 6 jogos entre 55% e 80%, com odd justa a rodar entre 5, 8, 12 e 20. Até três por dia; um jogo só entra numa. Prova em 799 múltiplas feitas com jogos passados (real / previsto): total 11,8/11,5 (±2,2); odd 5, 19,0/20,0; odd 8, 15,5/12,5; odd 12, 7,0/8,3; odd 20, 5,5/5,1. Só entra futebol com odds publicadas e, no máximo, dois jogos de outras modalidades, que não fizeram parte desta prova. Contam-se à parte (`altas`) e não mexem no travão das seguras.
- **Tipos fora das altas** por prometerem a mais entre 55% e 80%, em 14 430 jogos (real / previsto): não há empate 73,2/74,3; mais de 2,5 golos 61,8/63,4; menos de 2,5 golos 58,0/60,9; pelo menos uma não marca 55,9/58,3.
- **Lucro.** Não está provado em nenhuma delas: a prova diz que acertam o que prometem, não que as casas paguem mais do que isso.

## Da aposta ao Telegram

- As leituras de cada volta pedem-se ao mesmo tempo, as imagens começam a fazer-se logo e as conversas recebem em paralelo. O segundo de espera é por mensagem e não por conversa.
- Só com outras modalidades a decorrer, a volta é de dois em dois minutos: o que se poupa fica para o futebol. O orçamento do dia passa de 240 para 300 segundos.
- O quadro do futebol gastava 1,4 dos 1,7 segundos de processador de cada volta, com cerca de 60 pedidos. A lista única do dia da ESPN traz os mesmos jogos e odds: só se pede à parte um campeonato principal que lá não apareça.
- Sem nada a decorrer, a volta passa a cada meia hora de madrugada e a cada quarto de hora de manhã. Com o servidor parado cada volta custa cerca do dobro, e de madrugada eram todas assim: o que se poupa encurta o passo à tarde e à noite.
- O relógio guarda à parte o custo de uma volta com o servidor ainda ligado (`aQuente`). A partir das 11h, se com esse custo o orçamento permite voltas até cinco minutos, é esse o passo: antes, um passo lento encarecia a volta e obrigava a continuar lento.
- `/api/health` mostra em `etapas` o tempo e o processador de cada parte da última volta.

## Resultados em falta

- `server/resultados.ts` pergunta à API-Sports pelo que devia ter acabado há mais de três horas e meia: um pedido por desporto e dia, de duas em duas horas. No futebol valem os 90 minutos.
- O que sobrar aparece ao administrador em Resultados. O pedido exige a sessão dele. Cada resultado fica marcado com a origem (`posto`) e a recolha guarda-o em `manuais.json`.
- Um resultado que já veio da fonte habitual só se troca com o botão Corrigir do administrador (`corrige`), e nunca para "Não conta". O antigo fica em `antes`, à vista de todos, no arquivo e no selo. A mudança de um resultado já selado continua a acusar no selo.

- **Um resultado fecha o jogo** (2 de janeiro de 2027): o administrador escreve o resultado final uma vez e fecham-se todas as apostas desse jogo que dependem dele (`outcomeFromScore`), também nas múltiplas em aberto. Cantos, remates, jogadores, ténis e voleibol continuam uma a uma, porque o resultado não chega para os decidir.
- **Cantos antes do minuto 10** (`timedCornerLeagues`): só saem em campeonatos onde a fonte deu o minuto dos cantos em pelo menos 5 jogos e 80% dos últimos 60 dias. Até 1 de janeiro, 5 das 6 publicadas eram da League One e da Arábia Saudita, onde a fonte nunca o deu: duas tiveram de ser fechadas à mão e três ficaram sem resultado.
- **Jogadores da NBA e da NHL:** com apostas por fechar, a recolha volta a ler os jogos do mês ao fim de 50 minutos, em vez de seis horas.

## Contagem por dia
- Uma aposta conta no dia em que o jogo começa em Portugal, das 00:00 às 23:59 (`gameDay` em `hora.ts`). Antes, as outras modalidades contavam pelo dia dos Estados Unidos e as ao vivo pela hora do envio: a mesma noite aparecia em dois dias. Com os dados de 30/12, 46 apostas mudaram de dia e o total ficou igual (410).
- O registo guardado e selado não muda: o dia certa-se ao ler. A contagem tem o número da regra (`regra: 2`) e refaz-se quando a regra muda. Isto só é seguro enquanto o registo tiver todos os dias (60).
- Uma múltipla é uma aposta só e conta no dia em que foi feita.
- **Uma só conta** (2 de janeiro de 2027): Hoje, Resultados e o Telegram leem `contagem.ts` (na app, por `useContagem`). Resultados e Hoje mostram tudo, Prognósticos só as de antes do jogo e Ao vivo só as feitas a decorrer. O teste das páginas falha se as partes não derem o total.
- Cada conta guarda também quantas se esperava acertar (quarto número). Nas múltiplas é o produto das pernas. Se faltar numa parte, o previsto fica por dizer. Com os dados de 2/1: 1030 saíram, 583 certas, 263 erradas, 184 por decidir, 544 esperadas.
- **Lucro ou perda** (2 de janeiro de 2027): cada dia guarda em `g`, por parte, `[apostas, lucro, apostas com preço de casa, lucro dessas]`, com uma unidade em cada. A odd é a mínima guardada; numa múltipla é o produto das pernas que contam. Anuladas e por decidir ficam de fora. Um dia só recebe lucro se as apostas lidas baterem com a contagem desse dia. Medido a 2/1: +12,2% em 855 à odd mínima, mas −14,6% nas 27 com o preço real de uma casa. O primeiro número não prova lucro, e a app diz isso ao abrir a conta.
- Os tipos parecidos mostram-se juntos (`groupTypes` em `tipos.ts`). É só no ecrã: as pausas continuam por tipo.
- As linhas "por tipo" e "por desporto" somam sempre o total do painel; as múltiplas têm linha própria porque juntam desportos.
- O dia escolhido manda em tudo: a semana, o mês e o ano mostrados são os desse dia.
- Os especiais (cantos e jogadores) passam pela mesma regra do dia ao ler, como os outros.
- A evolução soma sempre todos os meses do arquivo, para um jogo da madrugada na viragem do mês não contar duas vezes.

## Acessos e administração (2 de janeiro de 2027)
- `server/acessos.ts` guarda em `marborobets_acessos` os controlos, as sessões e o registo. A cópia na memória partilhada evita acordar a base em cada pedido; cada servidor confirma-a de 10 em 10 segundos e relê a base de 6 em 6 horas.
- Com a base parada vale a última cópia conhecida. A assinatura da sessão é sempre verificada, mas uma sessão terminada pode voltar a valer se a memória partilhada também se perder.
- A sessão leva a hora a que foi feita. Terminar todas é guardar uma hora: as feitas até aí deixam de valer. Terminar uma guarda o resumo do número dela.
- O segundo passo (`codigo.ts`) segue a RFC 6238. A chave está só na Vercel e entra na assinatura: ligá-lo fecha as sessões antigas do administrador. Uma chave mal escrita fecha a porta.
- As contas pessoais (`contas.ts`) estão na mesma tabela. A sessão leva o número da conta e tem assinatura própria, por isso não depende da palavra-passe comum. Fechar as sessões de uma conta é guardar uma hora, como nas outras.
- **Administrador pelo email** (`isAdminName`): o pedido de entrada já não diz o tipo. Só `APP_ADMIN_EMAIL` com a palavra-passe do dono dá sessão de administrador. A recuperação por email nunca muda essa palavra-passe.
- **Recuperar a palavra-passe** (`startReset`, `finishReset`): usa os mesmos pedidos e limites de criar conta. Um código de um lado não serve no outro. O email segue depois da resposta, para o tempo não dizer quem tem conta. Mudar a palavra-passe fecha as sessões abertas e não salta a aprovação.
- **Confirmar o jogo** (`confirmar-jogo.ts`): cada jogo tem uma ligação para a página da ESPN (futebol) ou para uma procura com os nomes e o dia.
- **Telemóvel** (`styles-telemovel.css`, a última folha): `scripts/paginas.mjs` mede os extremos, 320 e 436 px.
- **Emails desligados** (`EMAIL_LIGADO`, 02/01/2027): o Brevo pausou a conta. `signupWithoutCode` cria a conta logo, com `porConfirmar`, e a aprovação do administrador é a única barreira. Aqui um email repetido vê-se no ecrã, porque não há outra forma de avisar.
- **Limite de emails** (`email.ts`): pára aos 250 por dia. O plano grátis dá 300.
- **Criar conta** (`registo.ts`, `email.ts`): os dados ficam num pedido à parte (`p:` na mesma tabela) e só passam a conta com o código do email. Guarda-se o resumo do código, e a tentativa conta-se antes de o comparar. Um email que já tem conta recebe outra mensagem, mas a resposta é igual: não se descobre quem usa a app. Os limites estão em `tentativas.ts`, os mesmos da entrada.
- A pausa vale para a app, os avisos e o Telegram, pelo mesmo caminho de `RECOMMENDATIONS_PAUSED`. A recolha continua a registar as escolhas: aparecem nos resultados depois de decididas. `server/dados.ts` só carrega os controlos quando precisa deles, porque a recolha corre sem pacotes.
- O lucro por desporto (`gd` em `contagem.json`) só conta apostas simples. As múltiplas juntam desportos e vêm à parte.
- A página de administração não envia nada pelo Telegram.

## As casas do dono
- Só se mostra o preço mais alto entre Betano, 1xBet e BetAndYou. A 1xBet e a BetAndYou não têm licença em Portugal: o servidor só as envia à conta de administrador e nunca vão para o ramo `dados`.
- Os preços vêm da API-Sports. `/api/health` diz em `casas` quais delas a fonte trouxe.

## Travões das odds altas
- Simples de odd alta: com 100 casos ou mais, se falharem claramente mais do que o prometido (2 desvios), o dia passa de 8 para 4. Múltiplas altas: com 25 ou mais, passa de 3 para 1.
- Falta a prova: em 30/12 havia 8 simples de odd alta decididas e nenhuma múltipla alta. Com 1,3 desvios, uma simulação com um modelo certo travava em 32% das vezes até aos 300 casos; por isso o limite é 2.

## Cancelar na conversa
- O administrador pode tirar qualquer linha da página Ao vivo e do Telegram. A aposta continua a contar nos resultados. O Telegram só deixa apagar mensagens com menos de dois dias.

## Telegram só com cartões
- O bot só envia imagens por iniciativa própria: apostas, resultados, múltiplas, golos e resumo do dia, os mesmos da página Ao vivo. Uma imagem que falha tenta-se outra vez, e sem emblemas se for preciso; nunca segue texto no lugar dela.
- Texto só em dois casos: o que o administrador escreve e a resposta a um comando.
- Deixaram de seguir a lista de jogos da meia-noite, os prognósticos em texto, os resultados em texto, o resumo das 23:59 e os relatórios. A leitura do bot de cinco em cinco minutos passou a uma por hora quando não tem nada por fechar.

## Fonte desligada: API-Sports
- A conta foi suspensa pela fonte. Desde 30/12/2026 está desligada em `src/lib/fontes.ts` (`API_SPORTS_LIGADA`). Não se faz nenhum pedido e nada dela aparece na app: preços das casas, odds ao vivo, ausências, andebol e voleibol da Europa e segunda procura de resultados.
- O código ficou todo, com os testes a correr. Para voltar: conta ativa, chave na Vercel e `API_SPORTS_LIGADA` a `true`.
- Sem preços para comparar, a Aposta do dia escolhe-se perto do primeiro jogo, com as odds do quadro.

## Mais jogos, odd de 1,50 para cima (30 de dezembro de 2026)
- **O que travava.** A 26/12 estudaram-se mais de 70 jogos e só 21 tiveram apostas: o limite eram as cinco por categoria, não o estudo.
- **Futebol** (`buildWidePicks`, campo `mais`): uma aposta de 1,50 a cerca de 2,15 em cada jogo que ainda não tem nenhuma assim. Até 24 por dia, no máximo 4 do mesmo género e 8 em jogos sem odds publicadas. Nos campeonatos pequenos cada equipa precisa de 10 jogos na época.
- **Prova, dia a dia e só com o passado de cada jogo** (previsto / real): com odds publicadas, 9 550 apostas, 57,9/57,9; sem odds, 4 938 apostas em ligas grandes, 58,0/57,6; campeonatos pequenos, 355 apostas, 58,2/60,0, ainda poucas. Sem o mínimo de 10 jogos por equipa eram 766 apostas e 58,0/55,1. A lista de tipos foi escolhida com estes mesmos jogos, por isso a prova a sério é a que começa agora.
- **Fora da lista** por prometerem a mais: ambas não marcam, menos de 2,5 golos, não sofre golos, vence sem sofrer, ambas marcam e mais de 2,5 golos.
- **Outras modalidades** (`pickWideSports`): até 12 por dia em jogos sem nenhuma, só tipos que nesse campeonato ficaram a menos de 2 pontos do prometido em 300 jogos ou mais.
- **Jogadores, cantos e cartões:** até 14 por dia no futebol (equipas e jogadores), 12 na NBA e na NFL e 8 na NHL. As que se juntam são todas de 1,50 para cima e de tipos provados.
- Aprendem, param e voltam com chave própria (`marketKey`, "+"): uma série má aqui não pára as cautelosas do mesmo tipo.
- Contam nos resultados e têm linha própria; não mexem nos números das três categorias nem nas múltiplas. Com 60 decididas, se falharem claramente mais do que o prometido (2 desvios), saem metade.
- Não abrem cartões de golos na conversa: num sábado eram dezenas. O resultado sai no cartão "Pré live, resultados".
- **Ao vivo ficou igual.** Nas odds de 1,50 a 2 do futebol ao vivo estavam certas 2 em 9, para 5 previstas: ainda é pouco para concluir, mas não é altura de enviar mais.
- **Lucro.** Não está provado: a prova diz que acertam o que prometem.

## Os 5 pontos de 30 de dezembro de 2026
- **Odds de 1,50 a 2 ao vivo.** No futebol estavam certas 2 em 9, para 5 previstas. Não se encontrou falha no modelo: em 15 535 casos ao intervalo, "a equipa marca" prometia 54,9% e deu 56,3%, e no teste em segredo iam 9 em 13. Tipos que ficavam mais de 1 ponto abaixo nessa altura do jogo deixam de sair (6 144 casos, 54,2/52,4); os que ficam dão 55,3/56,3 em 76 406 casos.
- **Enviar mais** só com prova: 30 decididas nas últimas 60, a acertar pelo menos o prometido, passam os limites de 4 por hora e 14 por dia para 6 e 20 (`highProven`). Cantos e remates não contam para isto.
- **Campeonatos novos:** quatro ingleses do sétimo escalão e as duas segundas de Gales. A prova é curta: 457 jogos, 2 510 casos, 57,3/57,1 nos tipos usados, e a Isthmian e o Norte de Gales um pouco abaixo. Valem as mesmas defesas: 10 jogos por equipa, 8 por dia sem odds e o travão. As odds só aparecem perto do jogo.
- **Aviso rápido:** um jogo de futebol sem marcador 2 h 20 depois da hora avisa o telemóvel do administrador, uma vez, e aparece na página Hoje dele. Nas taças e nas provas da ESPN espera 3 h 30.
- **Código da Betclic:** `CodigoBetclic.tsx`, na barra lateral, marcado como publicidade, com as condições, a licença e a ajuda.

## Mensagens repetidas (1 de janeiro de 2027)

- **A falha.** Um jogo de uma escolha ou de uma múltipla que acabava ficava guardado como se ainda estivesse a dar. Em cada volta repetiam-se o último golo e o "Fim do jogo". No hóquei o golo saía com um nome novo de cada vez, e por isso o Telegram também o repetia.
- **A correção.** `advanceSports` deixa de guardar jogos acabados. Além disso, tudo passa por `semRepetidos` antes de ir para a página e para o Telegram: um fim por jogo (com o último marcador), o mesmo golo ou a mesma expulsão só se passarem 15 minutos, cada aposta uma vez em cada espécie de cartão.
- **Um só cartão no fim** (`umSoFim`). Durante o jogo não há limite total de apostas por jogo: saem as que fizerem sentido, com golos e resultados à medida que acontecem. Depois do apito sai um único cartão, com o resultado e todas as apostas desse jogo. O golo visto só depois do apito, os resultados soltos e os cartões de jogadores e cantos desse jogo deixam de sair à parte. O que se decidir mais tarde corrige-se no mesmo cartão do Telegram, sem mensagem nova. Se o envio falhar, tenta-se de novo só em quem falta (até seis vezes). Vale também com prolongamento, e as apostas canceladas não entram.

## Agentes novos das modalidades (2 de janeiro de 2027)

Três ideias novas, medidas com o código da app em jogos posteriores aos da aprendizagem. Os números são a redução do erro face ao modelo base; entre parênteses retos, o intervalo de 95%. Entram e saem sozinhas, como os outros especialistas.

- **Calendário** (`scripts/calendario.ts`): resolve o ataque e a defesa de todas as equipas ao mesmo tempo, em cada dia. Assim sabe quem jogou contra adversários fortes. Os jogos perdem metade do peso ao fim de 150 dias.
- **Quem começa a lançar** (basebol): quantas pancadas e pontos costuma permitir cada lançador inicial.
- **Conselho do voleibol** (`conselho-voleibol.ts`): três especialistas (firmeza, calendário e vitórias), a aprender com homens e mulheres em conjunto.

| Prova | Antes | Depois | O que muda |
|---|---|---|---|
| Basquetebol universitário, homens: vencedor | 6,97% | 7,95% | melhor |
| Basquetebol universitário, homens: total | 0,56% | 1,10% [0,68 a 1,52] | melhor |
| Basquetebol universitário, mulheres: vencedor | 5,63% | 5,64% | igual |
| Basquetebol universitário, mulheres: total | 1,20% | 2,37% [1,67 a 3,10] | melhor |
| Futebol americano universitário: vencedor | 5,02% | 5,29% | melhor |
| Futebol americano universitário: total | 0,98% | 1,55% [0,86 a 2,21] | melhor |
| MLB: vencedor (7341 jogos) | 0,14%, por provar | 0,33% [0,12 a 0,53] | passa a provado |
| MLB: total | 0,13%, por provar | 0,36% [0,03 a 0,68] | passa a provado |
| NFL: vencedor | 1,12% | 1,26% | melhor |
| NBA: vencedor | 0,90% | 0,93% | quase igual |
| NHL: vencedor | 0,52% | 0,58% | quase igual |
| Râguebi de clubes: total | 4,71% | 5,02% | melhor |
| Voleibol (4649 jogos) | sem conselho | 1,62% [0,97 a 2,26] | novo |

Em vencedores certos o ganho é pequeno: MLB de 55,7% para 56,1%; voleibol feminino de 73,8% para 74,3%; no masculino ficou igual, perto de 78%. Os totais da WNBA e do futebol australiano e o vencedor da G League pioraram um pouco, mas não estavam nem ficam em uso.

**Medido e deixado de fora:**
- Guarda-redes titular na NHL (golos sofridos ou defesas): 0,52% para 0,54%, sem mais vencedores certos.
- Um "juiz" que aprende quanto confiar no Elo e nos pontos: nada na NBA, NHL, MLB, WNBA, universitários e G League. Na NFL 0,45%, no limite do intervalo; não se usou.

### Segunda ronda, no mesmo dia: jogos, pontos e goleadas

Três agentes que leem dados já guardados e que ninguém usava. Cada previsão só vê o passado. A escolha fez-se no terceiro quarto dos jogos e a prova no último, que não serviu para escolher.

- **Jogos ganhos** (ténis): o calendário resolvido com a percentagem de jogos ganhos em cada encontro. Homens e mulheres têm notas próprias.
- **Pontos por set** (voleibol): o mesmo, com os pontos por set.
- **Goleadas travadas** (basquetebol): o calendário outra vez, mas a diferença encolhe a partir de 1,2 desvios (`cappedScore`).

| Prova | Antes | Depois | Vencedores certos | No último quarto, face ao que havia |
|---|---|---|---|---|
| Ténis (9318 encontros) | 0,22% [0,00 a 0,45] | 0,84% [0,36 a 1,29] | 63,5% → 64,1% | melhor: −0,0036 [−0,0065 a −0,0008] |
| Voleibol universitário (4649 jogos) | 1,62% [0,97 a 2,26] | 3,51% [2,66 a 4,38] | 74,9% → 75,6% | melhor: −0,0116 [−0,0156 a −0,0074] |
| Basquetebol universitário, homens (6317) | 7,95% [6,63 a 9,40] | 8,60% [7,15 a 10,13] | 70,9% → 70,9% | melhor: −0,0010 [−0,0017 a −0,0003] |
| Basquetebol universitário, mulheres | 5,63% | 5,62% | 75,9% → 75,9% | igual |
| NBA | 0,93% | 0,96% | 66,5% → 66,4% | igual |

O ganho do ténis vem todo das mulheres (−0,0072 [−0,0100 a −0,0046]). Nos homens ficou igual (+0,0013 [−0,0024 a +0,0048]). Um peso só para os homens não ajudou. Foram vistas doze variantes no ténis. As nove que leem jogos ganhos melhoraram todas; ficou uma das mais simples.

**Medido e deixado de fora:**
- Ignorar o último período, para tirar os minutos já decididos: na NBA 0,93% passou a 0,67% e perdeu a prova; no hóquei e no futebol americano não mudou.
- Goleadas travadas no futebol americano, hóquei, basebol e futebol australiano: igual ou por provar. No râguebi de clubes o teste passou à justa, mas nos pesos finais o agente não falava.
- Ténis só com vitórias, só com sets, com memória mais curta ou com notas por piso: pior ou igual aos jogos ganhos.

### Ténis: um conselho para os homens

Os dois circuitos aprendiam os mesmos pesos, e quem mandava eram as mulheres, com mais encontros. Nos homens o conselho quase não mexia no erro (−0,0003 [−0,0047 a +0,0038] face ao Elo). Agora cada circuito aprende os seus pesos e faz a sua prova.

| Circuito | Encontros de prova | Redução do erro face ao Elo | Vencedores certos, Elo → conselho |
|---|---|---|---|
| Homens | 3855 | 0,54% [0,10 a 0,95] | 63,3% → 63,5% |
| Mulheres | 5464 | 1,49% [0,93 a 2,06] | 63,7% → 64,9% |

Face ao conselho partilhado, os homens melhoram 0,0031 no terceiro quarto dos encontros e 0,0031 no último, mas os dois intervalos ainda passam pelo zero ([−0,0065 a +0,0007] e [−0,0073 a +0,0013]). As mulheres ficam iguais.

**Medido nos homens e deixado de fora:** pontos ganhos no último ano, como um ranking (sem efeito); nível das provas que joga (sem efeito); vitórias no próprio torneio (pior); passado no mesmo torneio (sem efeito); menos certeza com jogadores pouco conhecidos (0,57%, igual); jogos disputados nos últimos três dias (pior). Nas mulheres, o nível das provas baixou o erro para 1,72%, mas com menos vencedores certos (64,2%) e sem se confirmar no último quarto.

**Registo público até 2 de janeiro** (663 apostas simples decididas quando se mediu): prometido 66,2%, real 70,4%. São poucos dias: não prova que continue assim, e as percentagens não se mexeram por causa disto.

## Dúvidas, palavra-passe forte e aprendizagem vigiada (2 de janeiro de 2027)

- **Assistente** (`src/lib/assistente.ts`): respostas escritas por nós e o estado verdadeiro da app (última recolha, pausa, apostas por começar, resultados em falta). Não usa a base de dados nem serviços de fora. Se o servidor falhar, corre no aparelho. `/api/health` mostra o teste que faz a si próprio.
- **IA externa** (`server/assistente.ts`): só com `GROQ_API_KEY`, só quando o assistente não sabe, 80 pedidos por dia no máximo. Emails, números compridos e ligações são tirados antes. O plano grátis do Gemini não serve aqui: os termos não o permitem em apps para utilizadores na Europa.
- **Administrador** (`server/duvidas.ts`): a conversa com o assistente não se guarda; fica o que a pessoa envia ao administrador e, sem dizer de quem, as perguntas sem resposta (100 no máximo, 60 dias), para ele as ensinar. Apaga-se com a conta, a pedido ou ao fim de 180 dias. Ao responder, ele pode ensinar a resposta ao assistente.
- **Palavra-passe** (`src/lib/senha-forte.ts`): a mesma conta no ecrã e no servidor. Nomes, clubes, datas, filas do teclado e repetições valem pouco. As contas antigas entram como antes; só as palavras-passe novas têm de ser fortes.
- **Aprendizagem**: o ao vivo passou a ser medido todos os dias (era de 7 em 7). Nada muda na regra: uma correção só entra se acertar mais em jogos que não conhecia.
- **Resultados que ninguém dá** (`src/lib/resultados-verificados.ts`): cantos dos primeiros minutos sem minuto em nenhuma fonte deixam de contar ao fim de 2 dias; números de jogadores, ao fim de 6. Os confirmados à mão num relato público ficam nesse ficheiro. O que o administrador puser vale sempre mais.
- **Pedidos a menos**: o histórico das nossas ligas vem só do ramo `dados`, e as fontes opcionais sem chave pedem-se de 6 em 6 horas em cada aparelho. Antes repetiam-se em cada abertura.
