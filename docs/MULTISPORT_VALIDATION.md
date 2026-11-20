# Validação multidesportiva e gates de prognóstico

## Objetivo

A aplicação cobre futebol, basquetebol, ténis, hóquei, basebol, futebol americano, MMA, andebol, futsal e CS2. A existência de um feed ou de odds não significa que exista um modelo preditivo validado para essa modalidade.

A regra do produto é: **não transformar uma estimativa exploratória num prognóstico recomendado**.

## Alterações já introduzidas nesta branch

- As estimativas Log5 W-L de modalidades não futebolísticas são identificadas como baselines exploratórios, não calibrados.
- O número apresentado na interface passa a ser descrito como qualidade/cobertura dos dados, não como fiabilidade preditiva.
- A geração de picks e stakes multi-desporto fica bloqueada enquanto o modelo não demonstrar desempenho fora da amostra.
- O baseline W-L exige pelo menos oito jogos registados por lado antes de emitir uma probabilidade exploratória.
- Foi criada uma biblioteca de validação binária para snapshots pré-evento, remoção de margem em odds de dois resultados, Brier Score e Log Loss.
- A validação só considera registos marcados como fora da amostra, emitidos antes do início do evento e já liquidados.
- A elegibilidade exige, por defeito, pelo menos 100 previsões comparáveis e que o modelo supere o mercado sem margem tanto em Brier como em Log Loss, nos mesmos eventos.
- A função de elegibilidade de valor exige ainda edge face à probabilidade de mercado sem margem e EV positivo à odd realmente disponível.

## Implementação da fase de histórico

Já existe um primeiro registo multi-desporto separado do diário de apostas de futebol:
- snapshots pré-evento com ID determinístico, modalidade, competição, evento, kickoff, hora da previsão, versão do baseline, probabilidades e probabilidade de mercado sem margem;
- deduplicação por ID para que atualizações do calendário não reescrevam uma previsão anterior;
- liquidação do resultado final sem alterar as probabilidades originais;
- armazenamento local e sincronização com o estado persistente do servidor;
- resumo por modalidade com número de previsões, liquidadas, pendentes e Brier Score.

A captura automática atual limita-se às estimativas exploratórias Log5 que já existem. Não cria previsões artificiais para modalidades sem modelo independente. Empates, resultados sem score final e eventos cancelados ficam por resolver até existir uma regra de liquidação específica para cada desporto.

### P0 — Integridade dos dados
1. Criar snapshots imutáveis por evento e modalidade: hora da previsão, kickoff, versão do modelo, features, fonte e odds.
2. Não atualizar uma previsão pré-jogo com informação live ou pós-jogo.
3. Associar cada resultado à previsão original e registar cancelamentos/adiamentos como estados próprios.
4. Registar bookmaker, mercado, odd e timestamp; nunca inferir odds em falta.

### P1 — Modelos próprios por modalidade
- Basquetebol: ratings de força, eficiência ofensiva/defensiva, pace, descanso, lesões e alinhamentos confirmados.
- Ténis: Elo por superfície, hold/break, formato e fadiga; Markov de pontos apenas quando os dados de serviço forem reais.
- Hóquei: força de equipa, expected goals/shots, goalie confirmado, descanso e home ice.
- Basebol: pitcher inicial, bullpen, park factor, splits e lineups.
- Futebol americano: EPA/play, success rate, QB, lesões, descanso e clima.
- MMA: rating por atleta, striking/grappling, defesa, alcance, idade e qualidade dos adversários.
- Andebol/futsal: golos esperados, ritmo, força casa/fora e ratings por liga.
- CS2: ratings por mapa, roster, veto/picks-bans, formato BO1/BO3/BO5 e resultados por ronda.

Não partilhar parâmetros entre modalidades. Se faltarem features essenciais, o modelo deve abster-se.

### P2 — Calibração e comparação
1. Usar walk-forward por data, nunca divisão aleatória.
2. Comparar baseline próprio, mercado sem margem e modelo combinado nos mesmos eventos.
3. Publicar Brier, Log Loss, curva de calibração, tamanho da amostra e intervalo de confiança.
4. Só calibrar com dados anteriores ao período de teste.
5. Exigir estabilidade por competição e por mercado antes de ativar recomendações.

### P3 — Scanner de valor e risco
- Calcular edge contra probabilidade de mercado sem margem.
- Calcular EV à odd disponível e guardar CLV.
- Aplicar limites por modalidade, evento e correlação.
- Stake simulada conservadora, com opção de stake zero.
- Nunca automatizar a colocação de apostas.

### P4 — Operação e experiência
- Mostrar estado dos feeds, idade dos dados e campos em falta.
- Separar previsão, probabilidade de mercado, edge, EV e confiança estatística.
- Alertar quando um modelo degrada e suspender automaticamente o mercado afetado.
- Dashboard de desempenho por modalidade, competição, mercado e versão do modelo.

## Critérios para ativar prognósticos

Uma modalidade/competição só passa a elegível quando:
- existem snapshots pré-evento e resultados auditáveis;
- há pelo menos 100 previsões fora da amostra com comparação de mercado (limiar inicial, a rever por modalidade);
- Brier e Log Loss superam o mercado sem margem nos mesmos eventos;
- a calibração não revela sobreconfiança material;
- a vantagem se mantém em janelas temporais sucessivas e não depende de um pequeno grupo de eventos.

O limiar de 100 é um bloqueio mínimo de engenharia, não uma garantia de significância estatística. A interface deve mostrar sempre a dimensão da amostra e a incerteza.

## Limitações atuais

O histórico persistente multi-desporto e a captura/liquidação inicial estão implementados nesta branch. Ainda é necessário verificar a execução em CI, validar a cobertura de resultados finais por modalidade e ligar a avaliação de calibração ao histórico persistente. As recomendações multi-desporto permanecem bloqueadas nesta fase. Isto é intencional: é preferível não sugerir uma aposta do que apresentar como vantagem uma diferença não validada.
