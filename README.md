# Marb0r0Bets

Aplicação independente de inteligência desportiva, com dados de jogos reais, modelos transparentes e análise estatística.

## Funcionalidades
- Scoreboards ESPN para competições de futebol, basquetebol e ténis.
- Andebol e futsal via SportsAPI, usando o plano gratuito.
- Calendário de CS2 via GGScore, usando o plano gratuito.
- Atualização automática, cache e estados explícitos para feeds indisponíveis.
- Modelo Poisson/Dixon–Coles para futebol; não é reutilizado noutras modalidades.
- Scanner de valor apenas quando existem odds verificadas; não inventa cotações.

## Fontes gratuitas e limites
- ESPN: endpoints públicos não oficiais, sem chave, sujeitos a alterações.
- SportsAPI: plano gratuito, chave sem cartão; a quota publicada no pricing é 100 pedidos/dia e 10/minuto, com histórico de 7 dias. A aplicação usa cache de 6 horas para calendário e 30 minutos para o feed de jogos em direto, para preservar a quota.
- GGScore: chave gratuita sem cartão, 3 pedidos/dia. A aplicação consulta apenas o calendário de CS2 e aplica cache de 12 horas. O plano gratuito não fornece feed de rondas em direto.
- Não é usado Apify, PandaScore pago, API-Sports pago ou qualquer serviço com faturação obrigatória.
- Os planos gratuitos e os respetivos limites podem mudar; confirma sempre a página de preços do fornecedor.

## Configuração das chaves gratuitas
Cria uma chave gratuita em:
- SportsAPI: https://sportsapi.app/ (sem cartão; andebol e futsal).
- GGScore: https://ggscore.net/ (sem cartão; calendário de CS2).

Na Vercel, abre **Project → Settings → Environment Variables** e adiciona:
- `SPORTS_API_KEY` — chave gratuita da SportsAPI.
- `GGSCORE_API_KEY` — chave gratuita da GGScore.

Adiciona as variáveis a Production e Preview e volta a fazer deploy. Não coloques estas chaves em variáveis `VITE_*`, no código do navegador, nem em commits. Sem estas chaves, a aplicação mantém os outros feeds e indica que a integração gratuita ainda não está configurada.

## Requisitos e execução local
- Node.js 22+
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

As rotas `/api/multi-sport`, `/api/multi-sport-live` e `/api/cs2` são funções serverless da Vercel e protegem as chaves dos fornecedores no servidor.

## Limitações importantes
Os feeds gratuitos não incluem odds para estas modalidades. O CS2 no plano gratuito da GGScore é apenas calendário, sem live rounds. Não são geradas previsões ou recomendações de aposta sem dados suficientes e modelos próprios validados para cada modalidade. As probabilidades são estimativas, nunca garantias.


## Validação dos prognósticos multi-desporto

A aplicação distingue estimativas exploratórias de modelos historicamente validados. As recomendações para modalidades fora do futebol ficam bloqueadas até existirem previsões pré-evento auditáveis e evidência fora da amostra de desempenho superior ao mercado sem margem. Consulta [`docs/MULTISPORT_VALIDATION.md`](docs/MULTISPORT_VALIDATION.md) para a metodologia e os critérios de ativação.
