# Marb0r0Bets

Aplicação independente de inteligência desportiva, inspirada nos módulos analíticos do APP1/Pitchline e com uma interface simplificada.

## Funcionalidades implementadas
- Dashboard com contagem real de jogos, encontros em direto e disponibilidade de odds.
- Scoreboards ESPN para 18 competições de futebol.
- Atualização automática do feed e cache no browser.
- Detalhe expansível por jogo com estatísticas e acontecimentos publicados pela ESPN.
- Modelo independente Poisson/Dixon–Coles com correção para resultados de baixa contagem.
- Scanner 1X2: compara probabilidades independentes do modelo com odds decimais publicadas no feed.
- Simulador Monte Carlo com xG ajustável e distribuição de resultados.
- Interface responsiva e estados explícitos para feed vazio, parcial ou indisponível.

## Fontes e limitações
A aplicação consulta diretamente os endpoints públicos não oficiais da ESPN. Estes endpoints não constituem uma API pública contratualmente garantida e podem mudar ou ficar indisponíveis. A cobertura de odds varia por competição e jogo; quando não existem odds, o scanner não inventa cotações nem apresenta sinais.

O modelo atual é uma primeira implementação estatística, ainda **não calibrada historicamente**. Os xG derivam da forma recente publicada no scoreboard quando existe, com baseline explícita quando não existe. As probabilidades são estimativas de investigação, não aconselhamento de apostas nem garantias de resultado.

## Próximas fases
1. Persistência de previsões e resultados para backtesting walk-forward.
2. Calibração por competição e período, com Brier Score, Log Loss e curvas de calibração.
3. Integração de fornecedor de odds dedicado e normalização de mercados.
4. Scanner multi-mercado, alertas de risco e agentes com validação histórica.
5. Expansão multi-desporto depois de estabilizar o pipeline de futebol.

## Requisitos e execução local
- Node.js 20+
- npm

```bash
npm install
npm run dev
```

Build de produção:

```bash
npm run build
npm run preview
```

APP2 é independente do repositório APP1.