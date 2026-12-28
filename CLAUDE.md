# Marb0r0Bets

App de prognósticos desportivos. React 19 + Vite, Express na Vercel (uma função pública, `api/router.ts`, e o relógio do ao vivo, `api/relogio.ts`, chamado só pela fila da Vercel), Neon para as contas, bot do Telegram. Os dados gratuitos vêm da recolha no GitHub (`recolher-dados.yml`), que escreve no ramo `dados`.

## Regras do dono
- Responder e escrever tudo em português de Portugal, em frases curtas e sem jargão.
- Só serviços gratuitos. Nada que peça cartão.
- No ao vivo o futebol vem sempre primeiro; as outras modalidades continuam todas ativas.
- Mostrar só o essencial em cada página.
- Cada entrega termina com a lista do que ainda se pode melhorar.

## Regras do projeto
- Uma previsão só muda se melhorar em jogos que não conhecia. Os números ficam em `docs/AGENT_ARCHITECTURE.md`.
- Nunca prometer lucro nem mostrar uma vantagem que não esteja provada.
- Chaves e senhas só nas variáveis da Vercel ou nos segredos do GitHub: nunca no código, no ramo `dados` ou na conversa.
- Não enviar mensagens pelo bot nem correr o workflow do Telegram sem ordem expressa.
- O ramo `dados` é público: nada de apostas pessoais nem de identificadores de conversas.
- A ligação "Powered by SportScore" fica visível: é a condição de uso dos dados.

## Trabalhar no código
- Node 22 ou mais; dependências com `bun install`. O registo é `bun.lock`: apagar qualquer `package-lock.json`.
- `npm run verify` corre tipos, testes, build e tamanhos. `npm run test:paginas` abre todas as páginas em telemóvel e computador (precisa do build e de `CHROME=` com o caminho do Chromium).
- Importações usadas nos testes e na recolha levam a extensão `.ts`.
- Em `src/` não usar `Object.hasOwn`: há telemóveis antigos.
- Publicar: comando `/publicar`.
