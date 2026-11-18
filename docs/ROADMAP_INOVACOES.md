# Marb0r0 Bets — plano de inteligência de decisão

## Funcionalidades desta entrega

- O scanner só considera jogos futuros em pré-jogo.
- Odds 1X2 têm de estar completas, ser válidas e ser estritamente superiores a 1,40 para a seleção escolhida.
- A margem implícita do conjunto 1X2 tem de estar entre 0% e 18%; cotações anómalas são rejeitadas.
- O limiar de probabilidade começa em 75% e desce um ponto percentual de cada vez. A primeira faixa com pelo menos uma seleção elegível é aplicada a todos os resultados apresentados.
- Uma seleção só passa se tiver edge mínimo de 3 pontos percentuais face à probabilidade de mercado sem margem e valor esperado mínimo de 2%.
- É apresentada no máximo uma seleção por jogo para reduzir duplicação de exposição.
- Jogos live nunca utilizam odds pré-jogo para gerar recomendações.
- O CSV exporta os sinais efetivamente elegíveis, não previsões sem preço.

## Histórico e auditoria

A partir desta versão, o registo de previsões guarda também as odds 1X2 disponíveis no momento em que a previsão é capturada. Quando o resultado final é recebido, a liquidação preserva essas odds. O ROI usa uma unidade fixa por seleção:

- vitória: lucro de odd - 1;
- derrota: perda de 1 unidade;
- ROI: lucro líquido / número de seleções liquidadas.

Só entram previsões com probabilidade válida, odd capturada antes do jogo e resultado final confirmado. A amostra mínima para classificar o histórico é 30 seleções. Os registos antigos sem odds não são usados para calcular ROI e não é possível reconstruir essas cotações retroativamente.

## Próximas áreas do plano de 100 ideias

1. Calibração e validação: correção de probabilidades apenas depois de amostra temporal suficiente, fiabilidade por liga/mercado, intervalos de confiança e comparação com baselines.
2. Live: ingestão de odds live verificadas, estatísticas por minuto, xG observado quando publicado e bloqueio automático quando os dados estão atrasados ou incompletos.
3. Risco: limites de exposição, deteção de correlação entre seleções, simulação de banca e gestão de stake apenas como ferramentas informativas.
4. Dados: qualidade e frescura de cada feed, cobertura por competição, disponibilidade de alinhamentos/lesões e recuperação de falhas.
5. Modelos e agentes: avaliação individual por Brier, Log Loss e ROI com odds capturadas; perfis não são tratados como modelos independentes sem evidência.
6. Cobertura: ampliar competições e modalidades apenas quando houver fonte gratuita sustentável e dados históricos suficientes.

## Princípios

- Não inventar odds, xG, lesões, escalações, estatísticas ou resultados.
- Não afirmar que uma probabilidade é calibrada sem validação fora da amostra.
- Não usar resultados futuros para construir previsões históricas.
- Não tratar uma amostra pequena como evidência de vantagem.
- Não prometer ganhos nem previsões perfeitas.
- Preferir fontes gratuitas e cache controlado para respeitar quotas.
