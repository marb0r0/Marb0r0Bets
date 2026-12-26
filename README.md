# Dados do Marb0r0Bets

Ramo criado pela recolha automática (`scripts/recolher.ts`). Só tem dados públicos de jogos.

- `previsoes/`: prognósticos gravados antes de cada jogo e o resultado.
- `escolhas.json`: as apostas mostradas em Prognósticos, gravadas antes de cada jogo, e se acertaram.
- `arquivo/`: todas as escolhas de futebol e das outras modalidades, um ficheiro por mês, para sempre.
- `evolucao.json`: escolhas decididas, certas e esperadas, por dia e por desporto.
- `epoca.json`: hipóteses de cada equipa ser campeã, ficar no topo ou nos últimos lugares.
- `corrida.json`: hipóteses de título em cada segunda-feira da época.
- `mercado/` e `mercado.json`: diferença e total de golos que as odds de cada jogo implicam, notas das equipas e o teste que as mantém em uso.
- `conselho.json` e `conselho-equipas.json`: pesos, teste e decisões do conselho de especialistas, e as notas de cada equipa.
- `baixas.json`: quanto pesa a falta de titulares, medido nos onzes já conhecidos.
- `clubes.json`: Elo dos clubes, com todas as provas.
- `selos/` e `selo.json`: um bloco por recolha com o código SHA-256 de cada registo e o selo do bloco anterior. Se um número antigo mudar, deixa de bater certo (`src/lib/selo.ts`).
- `carimbos/`: o selo do dia com a prova do OpenTimestamps. Em https://opentimestamps.org escolhe o `.ots` e depois o `.txt` com o mesmo nome.
- `historico/`: resultados e remates por liga.
- `fichas/` e `equipas.json`: pressão e onzes recentes.
- `baixas.json`: quanto pesa a falta de titulares, medido nos onzes já conhecidos.
- `resumo.json`: acerto da previsão e de cada agente.
- `modalidades/` e `elo.json`: resultados de NBA, WNBA, NHL, NFL, MLB, ATP e WTA e a força de cada equipa ou tenista, com o teste que a valida.
- `abertos/`: jogos, resultados e odds dos campeonatos que a ESPN não publica, compilados por [open-matchday](https://github.com/oladeeayo/open-matchday). Uso não comercial; as condições das fontes originais mantêm-se. O `historico/` dessas ligas tem a mesma origem.
