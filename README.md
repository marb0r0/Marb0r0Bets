# Marb0r0Bets

Aplicação independente de inteligência desportiva, com dados de jogos reais, modelos transparentes e análise estatística.

## Funcionalidades
- Scoreboards ESPN para competições de futebol, basquetebol e ténis.
- Andebol e futsal via SportsAPI, usando o plano gratuito.
- Râguebi, futebol americano universitário e do Canadá, NBA G League, hóquei e voleibol universitários, lacrosse, futebol australiano e MMA via ESPN (`src/lib/ligas-modalidades.ts`).
- Especialistas por modalidade (`src/lib/conselho-modalidades.ts` e `src/lib/conselho-tenis.ts`): reaprendem com os jogos acabados e só corrigem a previsão onde erraram menos do que o modelo em jogos posteriores.
- Calendário de CS2 via GGScore, usando o plano gratuito.
- Atualização automática, cache e estados explícitos para feeds indisponíveis.
- Modelo Poisson/Dixon–Coles para futebol; não é reutilizado noutras modalidades.
- Scanner de valor apenas quando existem odds verificadas; não inventa cotações.

## Fontes gratuitas e limites
- ESPN: endpoints públicos não oficiais, sem chave, sujeitos a alterações.
- SportsAPI: plano gratuito, chave sem cartão; a quota publicada no pricing é 100 pedidos/dia e 10/minuto, com histórico de 7 dias. A aplicação usa cache de 6 horas para calendário e 30 minutos para o feed de jogos em direto, para preservar a quota.
- GGScore: chave gratuita sem cartão, 3 pedidos/dia. A aplicação consulta apenas o calendário de CS2 e aplica cache de 12 horas. O plano gratuito não fornece feed de rondas em direto.
- Não é obrigatório usar Apify, PandaScore pago, API-Sports pago ou qualquer serviço com faturação. Existe suporte opcional para `API_FOOTBALL_KEY` / `APISPORTS_KEY` (ex.: plano gratuito da API-Football para enriquecer odds nos alertas Telegram), mas a aplicação funciona sem essas chaves.
- Os planos gratuitos e os respetivos limites podem mudar; confirma sempre a página de preços do fornecedor.

## Configuração das chaves gratuitas
Cria uma chave gratuita em:
- SportsAPI: https://sportsapi.app/ (sem cartão; andebol e futsal).
- GGScore: https://ggscore.net/ (sem cartão; calendário de CS2).

Na Vercel, abre **Project → Settings → Environment Variables** e adiciona:
- `SPORTS_API_KEY` — chave gratuita da SportsAPI.
- `GGSCORE_API_KEY` — chave gratuita da GGScore.
- `ODDSPAPI_KEY` — opcional, chave gratuita da OddsPapi. Com sessão iniciada, `/api/betclic-source` indica se essa fonte tem a Betclic.
- `API_FOOTBALL_KEY` (ou alias `APISPORTS_KEY`) — opcional, para fallback de odds nos alertas Telegram.

Adiciona as variáveis a Production e Preview e volta a fazer deploy. Não coloques estas chaves em variáveis `VITE_*`, no código do navegador, nem em commits. Sem estas chaves, a aplicação mantém os outros feeds e indica que a integração gratuita ainda não está configurada.

## Requisitos e execução local
- Node.js 22+
- Bun (recomendado — o repositório usa `bun.lock`, tal como o CI) ou npm

```bash
bun install --frozen-lockfile
npm run dev
```

Build de produção:

```bash
npm run build
npm run preview
```

As rotas `/api/*` e `/health` são encaminhadas na Vercel por um único ponto de entrada serverless (`api/router.ts`), que despacha para os handlers tipados em `server/handlers/` e protege todas as chaves no servidor (mantendo o deploy bem abaixo do limite de 12 funções do plano Hobby). O agendamento automático do Telegram corre através do workflow único `.github/workflows/telegram-scheduler.yml` (que também suporta disparo manual para `setup_webhook` e `send_test`).


## Segurança e persistência do espaço privado

A aplicação protege a área de trabalho e as APIs de histórico com uma sessão assinada no servidor. Na Vercel, o histórico e as linhas de fecho são guardados em Neon Postgres; não dependem do disco efémero das funções serverless.

1. Cria uma base de dados PostgreSQL gratuita em [Neon](https://neon.tech/) e copia a connection string.
2. Em **Vercel → Project → Settings → Environment Variables**, define:
   - `DATABASE_URL` — connection string do Neon.
   - `APP_ACCESS_PASSWORD_HASH` *(recomendado)* — hash `scrypt:<salt>:<hash>` da palavra-passe de acesso (ou, em alternativa legacy, `APP_ACCESS_PASSWORD` com pelo menos 16 caracteres).
   - `APP_USER_PASSWORD` — palavra-passe dos utilizadores normais (8 caracteres ou mais, diferente da do admin). Sem ela só o admin entra. Também aceita `APP_USER_PASSWORD_HASH`.
   - `APP_SESSION_SECRET` — segredo aleatório com pelo menos 32 bytes, diferente da palavra-passe.
   - `APP_SESSION_VERSION` — opcional (por omissão `1`); alterar este valor invalida imediatamente todas as sessões ativas.
   - `GEMINI_API_KEY` — chave opcional da API Gemini para o Copiloto IA (sempre no servidor).
3. Define as variáveis em Production e Preview e volta a publicar a aplicação.

As tabelas `marborobets_workspace`, `marborobets_closing_lines` e `marborobets_login_attempts` são criadas automaticamente na primeira utilização. Esta implementação usa um único espaço privado (uma palavra-passe partilhada), não contas separadas nem isolamento multiutilizador. A palavra-passe e o segredo ficam apenas no servidor; a sessão usa cookie `HttpOnly`, `Secure` em produção e `SameSite=Lax`. As operações de escrita também verificam a origem do pedido (`Origin`/`Host`) e aplicam rate limiting.

Sem estas variáveis, as APIs privadas falham de forma fechada e a aplicação apresenta a mensagem de configuração em falta. Não coloques credenciais em variáveis `VITE_*`, no frontend ou em commits. Em execução local, copia estas variáveis para `.env` (não o publiques); o servidor local mantém o armazenamento em `.data`.

## Limitações importantes
Os feeds gratuitos não incluem odds para estas modalidades. O CS2 no plano gratuito da GGScore é apenas calendário, sem live rounds. Não são geradas previsões ou recomendações de aposta sem dados suficientes e modelos próprios validados para cada modalidade. As probabilidades são estimativas, nunca garantias.

## Jogo responsável
A aplicação destina-se a análise e entretenimento, não a aconselhamento financeiro nem a rendimento garantido. Define previamente um limite que possas perder, não persigas perdas e faz uma pausa se apostar deixar de ser entretenimento. Procura apoio local se precisares.

## Validação dos prognósticos multi-desporto

A aplicação distingue estimativas exploratórias de modelos historicamente validados. As recomendações para modalidades fora do futebol ficam bloqueadas até existirem previsões pré-evento auditáveis e evidência fora da amostra de desempenho superior ao mercado sem margem. Consulta [`docs/MULTISPORT_VALIDATION.md`](docs/MULTISPORT_VALIDATION.md) para a metodologia e os critérios de ativação.

## Créditos

Os campeonatos que a ESPN não publica (Liga Portugal 2, Liga 3, Suíça, Polónia e outros) vêm de [open-matchday](https://github.com/oladeeayo/open-matchday), para uso não comercial: não se pode cobrar acesso a esses dados.

Os jogos ao vivo e resultados finais desses campeonatos vêm da [SportScore](https://sportscore.com/), gratuita desde que a ligação “Powered by SportScore” esteja visível em cada ecrã com os seus dados.

Os emblemas em `public/emblemas` vêm sobretudo de [JoseArroyave/football-logos](https://github.com/JoseArroyave/football-logos) e, em menor número, de [football-crests](https://github.com/football-logos/football-crests), [EscudosDeFutbol](https://github.com/juanmaioli/EscudosDeFutbol) e [Escudos_Futbol_2025-26](https://github.com/diegosy12/Escudos_Futbol_2025-26). Pertencem aos respetivos clubes e servem só para os identificar.
