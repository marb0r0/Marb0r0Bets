# Marb0r0Bets

App de prognósticos desportivos. Estuda os jogos do dia, diz a hipótese de cada aposta e guarda em público se acertou. Usa só dados gratuitos.

As percentagens são estimativas, nunca garantias. A app não promete lucro. Só para maiores de 18 anos.

## Índice

1. [O que a app faz](#o-que-a-app-faz)
2. [Como se contam as apostas](#como-se-contam-as-apostas)
3. [Os agentes](#os-agentes)
4. [Como funciona por dentro](#como-funciona-por-dentro)
5. [Instalar e correr](#instalar-e-correr)
6. [Variáveis](#variáveis)
7. [Testes](#testes)
8. [Segurança](#segurança)
9. [Fontes e limites](#fontes-e-limites)
10. [Documentação](#documentação)
11. [Jogo responsável](#jogo-responsável)
12. [Créditos](#créditos)

## O que a app faz

| Página | Para que serve |
|---|---|
| **Hoje** | O dia num relance: aposta do dia, as mais arriscadas e os jogos |
| **Jogos** | Todos os jogos de um dia, com percentagens e análise |
| **Prognósticos** | As apostas feitas antes do jogo, por jogo e por hora |
| **Ao vivo** | As apostas feitas com o jogo a decorrer, em conversa (como no Telegram) ou em tabela. Pergunta na primeira visita e guarda a escolha |
| **Resultados** | *Contagem*: quantas saíram e como acabaram. *Estatísticas*: se as percentagens são de confiança |
| **Múltiplas** | Todas juntas, com filtros por dia, tipo, resultado, desporto, odd e equipa |
| **Apostas** | As apostas que cada pessoa registou e a sua banca |
| **Equipas** | Equipas seguidas, classificações e fim de época |
| **Dúvidas** | Um assistente que responde na hora e, se não chegar, conversa com o administrador |
| **Análise avançada** | Só para o administrador: provas e agentes |
| **Administração** | Só para o administrador: quem está dentro, o que os utilizadores veem, avisos e registo de entradas |

O lucro ou a perda de todas as apostas está no topo de todas as páginas. Uma aposta ao vivo entra sozinha no cartão do jogo em Prognósticos, sem mexer no acerto dessa página.

Desportos: futebol, basquetebol, ténis, hóquei, futebol americano, basebol, râguebi, voleibol, andebol, futsal, futebol australiano, lacrosse, MMA e CS2 (só calendário). Nem todos têm jogos ou prognósticos todos os dias.

O bot do Telegram envia os mesmos cartões que aparecem em *Ao vivo*.

## Como se contam as apostas

Há uma só conta, em `src/lib/contagem.ts`. Cada página mostra a sua parte, e um teste confirma que batem certo:

| Página | O que conta |
|---|---|
| **Resultados** e **Hoje** | Tudo: antes do jogo, ao vivo, jogadores e cantos, múltiplas |
| **Prognósticos** | Só as feitas antes do jogo |
| **Ao vivo** | Só as feitas com o jogo a decorrer |

| Número | O que é |
|---|---|
| **Saíram** | Apostas publicadas. As anuladas não contam |
| **Certas** e **Erradas** | As que já têm resultado |
| **Por decidir** | As que ainda não têm |
| **Previsto** | Quantas se esperava acertar: a soma das percentagens das decididas |
| **Acerto** | Certas a dividir pelas decididas |

- Uma aposta conta no dia em que o jogo começa em Portugal.
- Uma múltipla é uma aposta só e conta no dia em que foi feita.
- O lucro supõe o mesmo valor em todas as apostas já decididas e usa a **odd mínima** que indicamos. Não é o que uma casa pagou: esse resultado aparece à parte, nas poucas apostas em que temos o preço real. Não prova lucro.
- Há conta por dia, semana, mês, ano e desde o início, repartida por tipo e por desporto.
- A repartição soma sempre o total.

## Os agentes

Cada agente é um especialista que olha para uma coisa. Só entra nas contas se errar menos do que o modelo sem ele em jogos que ainda não conhecia. É testado de novo na recolha de dados e sai sozinho se deixar de o provar.

| Grupo | O que estuda | Código |
|---|---|---|
| Futebol | 20 especialistas de força e de golos | `src/lib/conselho.ts` |
| Basquetebol, hóquei, basebol, futebol americano, râguebi e outros | Forma, ataque, defesa, descanso, calendário e, no basebol, quem começa a lançar | `src/lib/conselho-modalidades.ts`, `scripts/calendario.ts` |
| Ténis | Piso, forma e cansaço | `src/lib/conselho-tenis.ts` |
| Voleibol | Firmeza, calendário e vitórias | `src/lib/conselho-voleibol.ts` |
| Ao vivo | Golos, cantos e pontos que faltam, pelo marcador e pelo tempo | `src/lib/conversa.ts`, `src/lib/cantos-vivo.ts` |
| Jogadores e cantos | Remates, cantos, cartões e pontos | `src/lib/especiais.ts` |

**Aprendizagem contínua.** Em cada recolha os agentes voltam a estudar os resultados. `scripts/vigiar-agentes.ts` aponta o que cada grupo aprendeu (`agentes.json`). Se um falhar, fica com o que já sabia e tenta na recolha seguinte. Falhas seguidas ou 12 horas sem recolha dão um alerta ao administrador. Vê-se em *Administração*.

Os números de cada prova, e o que foi testado e não serviu, estão em [docs/AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md).

## Como funciona por dentro

```text
Fontes gratuitas (ESPN, open-matchday, SportScore…)
        │
        ▼
Recolha no GitHub Actions ──► ramo público "dados" (escolhas, resultados, contagem, provas)
  scripts/recolher.ts                    │
                                         ▼
                        Servidor na Vercel (Express) ◄──► Neon (contas e apostas pessoais)
                          api/ e server/      │
                                 ┌────────────┴───────────┐
                                 ▼                        ▼
                          App (React + Vite)         Bot do Telegram
                                src/
```

| Pasta | O que tem |
|---|---|
| `src/components` | Páginas e peças do ecrã |
| `src/hooks` | Dados partilhados entre páginas (`useRegisto`, `useContagem`…) |
| `src/lib` | Modelos, agentes, contagem e regras, com os testes ao lado |
| `src/estilos`, `src/styles-*.css` | Aspeto |
| `server` | Rotas, contas, Telegram e leitura dos dados |
| `api` | Os dois pontos de entrada na Vercel: `router.ts` e `relogio.ts` |
| `scripts` | Recolha de dados, aprendizagem, medições e testes das páginas |
| `docs` | Documentação; `docs/arquivo` guarda planos antigos |

Workflows em `.github/workflows`: `ci.yml` (testes), `recolher-dados.yml` (recolha, de 8 em 8 minutos) e `telegram-scheduler.yml` (bot).

## Instalar e correr

Precisa de Node.js 22 ou mais e de [Bun](https://bun.sh/).

```bash
bun install --frozen-lockfile
npm run dev
```

A app abre em `http://localhost:3000`. Copia `.env.example` para `.env` e define pelo menos as variáveis obrigatórias. O comando `dev` usa a escrita do Linux e do macOS; no Windows corre-o no Git Bash, com `npm config set script-shell` a apontar para ele.

Versão de produção: `npm run build` e depois `npm run start`.

## Variáveis

Na Vercel: **Project → Settings → Environment Variables**, em Production e Preview. Depois volta a publicar.

**Obrigatórias**

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Ligação à base gratuita da [Neon](https://neon.tech/). As tabelas criam-se sozinhas |
| `APP_ADMIN_EMAIL` | O email do dono: só com ele e a palavra-passe de administrador se entra como administrador. Enquanto faltar, escreve-se `admin` no lugar do email |
| `APP_ACCESS_PASSWORD_HASH` | Palavra-passe do administrador, no formato `scrypt:<salt>:<hash>`. Em alternativa, `APP_ACCESS_PASSWORD` com 16 caracteres ou mais |
| `APP_SESSION_SECRET` | Segredo aleatório com 32 bytes ou mais, diferente da palavra-passe |

**Opcionais: acesso e publicação**

| Variável | Para quê |
|---|---|
| `APP_USER_PASSWORD` ou `APP_USER_PASSWORD_HASH` | A antiga palavra-passe comum (8 caracteres ou mais). Só serve se for ligada em Administração; pode ficar por preencher |
| `APP_ADMIN_TOTP_SECRET` | Liga o segundo passo do administrador: um código no telemóvel. A chave faz-se na página Administração |
| `EMAIL_LIGADO`, `BREVO_API_KEY` e `EMAIL_REMETENTE` | **Desligados desde 02/01/2027**, até haver outro serviço grátis: criar conta não pede código. Com `EMAIL_LIGADO=sim` e as outras duas, enviam os códigos de quem cria conta ou se esqueceu da palavra-passe. A app pára aos 250 emails por dia, antes do limite grátis. A chave faz-se no [Brevo](https://www.brevo.com) (plano grátis, 300 emails por dia) e o remetente é um email confirmado lá. |
| `APP_SESSION_VERSION` | Mudar o número termina todas as sessões |
| `APP_PUBLIC_URL` | Endereço da app nas mensagens |
| `RECOMMENDATIONS_PAUSED` | Com `1`, esconde o que está por jogar e mantém os resultados. O botão em Administração faz o mesmo sem publicar; se a variável estiver a `1`, manda ela |

**Opcionais: fontes e serviços**, todos com plano gratuito

| Variável | Para quê |
|---|---|
| `SPORTS_API_KEY` | Andebol e futsal ([SportsAPI](https://sportsapi.app/)) |
| `GGSCORE_API_KEY` | Calendário de CS2 ([GGScore](https://ggscore.net/)) |
| `FOOTBALL_DATA_KEY` | Quadro de reserva quando a ESPN falha (football-data.org) |
| `THE_ODDS_API_KEY`, `ODDSPAPI_KEY` | Odds de referência |
| `SPORTSCORE_KEY` | Mais pedidos por minuto aos jogos ao vivo |
| `GEMINI_API_KEY` | Copiloto de IA |
| `GROQ_API_KEY` | Opcional e grátis, sem cartão. Ajuda o assistente nas perguntas que ele não conhece. Pára aos 80 pedidos por dia |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET` | Bot do Telegram |
| `API_FOOTBALL_KEY` ou `APISPORTS_KEY` | Desligada no código desde 30/12/2026 (`src/lib/fontes.ts`): a conta foi suspensa |

Sem uma chave opcional, a app continua a funcionar sem essa parte.

## Testes

| Comando | O que faz |
|---|---|
| `npm run verify` | Tipos, todos os testes, versão de produção e tamanhos |
| `npm run test:all` | Só os testes |
| `npm run test:paginas` | Abre as páginas em quatro tamanhos de ecrã. Precisa do `build` e de `CHROME=` com o caminho do navegador |
| `npm run bench:agents` | Mede os agentes |
| `npm run backtest:model`, `backtest:picks`, `backtest:core` | Medem o modelo e as escolhas em jogos passados |

## Segurança

- A entrada é uma só. Quem escreve o email do dono, com a palavra-passe dele, entra como administrador; os outros entram como utilizadores.
- Uma conta criada pela própria pessoa espera pela aprovação do administrador. Ele recebe um alerta. Desliga-se em Administração.
- Com os emails desligados, quem se esquecer da palavra-passe pede uma nova ao administrador. Com eles ligados recebe um código, e a resposta é sempre a mesma, tenha o email conta ou não.
- Em Preferências, cada pessoa muda o nome e a palavra-passe ou apaga a conta, e vê o que a app guarda sobre ela.
- A sessão fica num cookie `HttpOnly`, `SameSite=Lax` e `Secure` em produção, e dura 7 dias ou até fechar o navegador (12 horas no máximo). As escritas confirmam a origem do pedido.
- O administrador tem 5 tentativas em 15 minutos e o utilizador 10. Acertar volta a pôr a conta a zero.
- O administrador vê as sessões abertas e pode terminá-las. Sair fecha a sessão também no servidor. Uma sessão terminada deixa de valer em poucos segundos.
- O segundo passo é opcional. Cada código serve uma vez. Sem telemóvel, apaga `APP_ADMIN_TOTP_SECRET` na Vercel e volta a publicar.
- Cada pessoa pode ter a sua conta: cria-a na entrada, ou cria-a o administrador. Da palavra-passe só fica o resumo cifrado. Desligar, apagar ou mudar a palavra-passe tira logo a pessoa da app.
- Com os emails desligados, a conta nasce sem código e o administrador vê “Email por confirmar”. Um email repetido é recusado no ecrã. Com eles ligados, só se entra depois de escrever o código que chega ao email. O código dura 15 minutos e aceita 5 tentativas. Há limite de pedidos por aparelho, por email e para a app toda.
- Guardam-se o username, o nome e o email. A idade serve para recusar menores de 18 anos e não fica guardada.
- A palavra-passe comum (`APP_USER_PASSWORD`) vem desligada: só entra quem tem conta. Liga-se outra vez em Administração.
- Os termos de utilização e a privacidade estão na entrada e em Preferências. Quem cria conta aceita-os.
- Os aparelhos do administrador com avisos ligados recebem um alerta quando alguém entra como administrador ou fica bloqueado a tentar.
- O registo de entradas guarda o navegador, o sistema e o país durante 90 dias. Não guarda o endereço de internet.
- Fechar a entrada aos utilizadores esconde a app, mas as escolhas continuam no ramo público `dados`.
- Sem as variáveis obrigatórias, as rotas privadas fecham-se.
- As chaves ficam só na Vercel ou nos segredos do GitHub: nunca no código, em variáveis `VITE_*` ou no ramo `dados`.
- O ramo `dados` é público: não leva apostas pessoais nem identificadores de conversas.

## Fontes e limites

| Fonte | O que dá | Limite |
|---|---|---|
| ESPN | Jogos, resultados e odds de muitos campeonatos | Sem chave e não oficial: pode mudar |
| open-matchday | Campeonatos que a ESPN não publica | Uso não comercial |
| SportScore | Ao vivo e resultados desses campeonatos | Exige a ligação visível |
| SportsAPI | Andebol e futsal | 100 pedidos por dia, 10 por minuto |
| GGScore | Calendário de CS2 | 3 pedidos por dia; sem rondas ao vivo |

Os limites podem mudar: confirma na página de cada fornecedor. Quando uma fonte falha, a app diz que falhou; não inventa jogos nem odds.

## Documentação

| Ficheiro | Conteúdo |
|---|---|
| [AGENT_ARCHITECTURE.md](docs/AGENT_ARCHITECTURE.md) | Como se fazem as previsões, com todas as medições |
| [FORECAST_QUALITY_GATES.md](docs/FORECAST_QUALITY_GATES.md) | O que uma previsão tem de provar para sair |
| [MULTISPORT_VALIDATION.md](docs/MULTISPORT_VALIDATION.md) | Regras das outras modalidades |
| [NOTIFICATIONS.md](docs/NOTIFICATIONS.md) | Avisos e odds de fecho |
| [OPERATIONAL_CHECKLIST.md](docs/OPERATIONAL_CHECKLIST.md) | O que confirmar antes de publicar |

## Jogo responsável

A app serve para análise e entretenimento. Não é aconselhamento financeiro. Define antes quanto podes perder, não tentes recuperar perdas e para se deixar de ser divertido. Procura ajuda se precisares.

## Créditos

- **[open-matchday](https://github.com/oladeeayo/open-matchday)**: Liga Portugal 2, Liga 3, Suíça, Polónia e outros. Uso não comercial: não se pode cobrar acesso a estes dados.
- **[SportScore](https://sportscore.com/)**: ao vivo e resultados finais desses campeonatos. Gratuita desde que a ligação “Powered by SportScore” esteja visível em cada ecrã com os seus dados.
- **[nflverse](https://github.com/nflverse/nflverse-data)**: números da NFL, CC BY 4.0.
- **Emblemas** em `public/emblemas`: sobretudo de [JoseArroyave/football-logos](https://github.com/JoseArroyave/football-logos) e, em menor número, de [football-crests](https://github.com/football-logos/football-crests), [EscudosDeFutbol](https://github.com/juanmaioli/EscudosDeFutbol) e [Escudos_Futbol_2025-26](https://github.com/diegosy12/Escudos_Futbol_2025-26). Pertencem aos clubes e servem só para os identificar.
