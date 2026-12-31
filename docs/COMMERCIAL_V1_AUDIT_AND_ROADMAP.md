# Auditoria e plano de implementação — Marb0r0bets 1.0 comercial

Data da auditoria: 2026-12-31
Branch de trabalho: `feature/commercial-v1-audit`
Branch de referência: `main`

## Objetivo

Evoluir a aplicação existente para uma plataforma pública de inteligência desportiva com acesso gratuito e funcionalidades premium, preservando a identidade visual, o frontend, os modelos e as integrações que já funcionam.

O lançamento inicial será centrado no futebol. A arquitetura mantém a cobertura de outras modalidades, mas não ativa previsões comerciais para uma modalidade sem validação específica.

## 1. Constatações da auditoria inicial

### Stack e execução

- Frontend: React 19 + Vite 8 + TypeScript.
- Backend: Express 5 em TypeScript, encaminhado por `api/router.ts`.
- Hosting: Vercel, com configuração `framework: vite`.
- Runtime/dependências: Node.js 22+ e Bun lockfile.
- Base de dados atual: Neon Postgres através de `@neondatabase/serverless`.
- PWA já configurada através de `vite-plugin-pwa`.
- Existem scripts de verificação: `npm run verify`, testes, typecheck, build e verificações de tamanho.
- O produto já tem uma área extensa de jogos, estatísticas, modelos, histórico e várias modalidades. Não há motivo para substituir o frontend por uma aplicação nova.

### Autenticação e persistência

A autenticação atual é baseada em palavras-passe configuradas por variáveis de ambiente (`APP_ACCESS_PASSWORD`, `APP_USER_PASSWORD` e variantes hash), com sessão assinada e papéis `admin` / `user`.

A persistência atual usa, entre outras, a tabela `marborobets_workspace` com a chave fixa `primary`. O próprio README descreve um único espaço privado e uma palavra-passe partilhada.

**Conclusão:** a autenticação atual não é uma base multiutilizador comercial. Não deve ser exposta a clientes pagantes como se cada pessoa tivesse conta, dados, favoritos e histórico isolados. É necessária uma migração para identidade individual e dados associados a um utilizador.

### Dados desportivos e direitos de utilização

O README documenta várias fontes:
- ESPN: endpoints públicos não oficiais, sujeitos a alterações; os termos e direitos de utilização comercial têm de ser confirmados antes de cobrar por funcionalidades que dependam desses dados.
- SportsAPI e GGScore: planos gratuitos e limites documentados no projeto; confirmar condições comerciais e de redistribuição atuais com os fornecedores.
- SportScore: o README refere atribuição visível como condição de utilização.
- open-matchday: o README identifica expressamente uma licença de utilização não comercial para determinados campeonatos. Esses dados não podem integrar uma oferta paga enquanto não existir autorização comercial ou substituição por uma fonte licenciada.
- Emblemas/logótipos: o README identifica repositórios de origem; é necessária auditoria de licenças, marcas e permissões antes da exploração comercial.

**Bloqueio comercial P0:** inventariar cada feed, imagem, logótipo, histórico e campo mostrado ao utilizador, registando fornecedor, licença, atribuição exigida, limites, retenção e autorização de redistribuição. Remover ou substituir fontes sem direitos comerciais antes de lançar o plano pago.

### Previsões e transparência

O projeto já tem documentação de validação multidesportiva e gates para impedir recomendações sem amostra suficiente. Preservar esta lógica.

- Futebol: manter o modelo atual apenas nos mercados e competições em que a validação e os dados são adequados.
- Outras modalidades: manter estatísticas e calendário; não ativar prognósticos recomendados até cumprir os gates específicos.
- Guardar previsões pré-evento imutáveis, timestamp, versão do modelo, probabilidades, fonte de dados e resultado.
- Mostrar amostra, período, métricas e incerteza; nunca prometer lucro.

### Pagamentos e publicidade

Não foi identificada uma integração de checkout/subscrições no `package.json` ou no inventário inicial de rotas.

Não adicionar Stripe ou outro processador sem confirmação escrita de que aceita este produto e a descrição real das funcionalidades. O modelo deve manter-se como subscrição de software/análise, sem aceitar apostas, gerir fundos de jogo ou executar apostas.

A promoção de operadores, links de afiliados e publicidade de jogo exige análise jurídica específica por mercado. Não ativar afiliados como parte do MVP.

## 2. Arquitetura alvo sem reconstrução

### Camada de interface

Preservar React/Vite, navegação, componentes e identidade existentes. Acrescentar progressivamente:
- página pública de apresentação e preços;
- conta individual;
- estado do plano e gestão da subscrição;
- etiquetas de funcionalidades FREE/PRO;
- páginas e conteúdo em português e inglês.

### Backend

Preservar Express e o router atual. Acrescentar módulos isolados:
- autenticação individual;
- autorização por utilizador e plano;
- subscrições e eventos de faturação;
- webhooks do fornecedor de pagamentos aprovado;
- telemetria de produto.

As rotas comerciais devem ser encaminhadas pelo router existente para não ultrapassar o limite de funções configurado na Vercel.

### Persistência

Preservar Neon inicialmente, desde que os requisitos operacionais e de segurança sejam cumpridos. Criar migrações SQL versionadas para:
- `users` / identidade externa;
- `user_profiles`;
- `user_preferences`;
- `user_favorites`;
- `subscriptions`;
- `billing_events`;
- `entitlements` ou permissões calculadas;
- dados pessoais e históricos com `user_id` e políticas de retenção.

Não reutilizar a linha `workspace_key = 'primary'` para dados pessoais de clientes. A migração deve manter compatibilidade com a área privada atual até à transição validada.

### Dados desportivos

Criar uma camada de fornecedores com adaptadores e metadados de licença. Separar:
1. dados públicos autorizados;
2. dados premium autorizados;
3. dados internos de modelos;
4. dados pessoais dos utilizadores.

A interface deve indicar indisponibilidade, origem e idade dos dados. Não mostrar odds como atuais se não existir timestamp e confirmação da fonte.

## 3. Oferta comercial inicial proposta

### FREE

- Calendário, jogos e resultados das fontes autorizadas.
- Estatísticas básicas.
- Acesso limitado a análises e histórico.
- Favoritos básicos, quando existir conta.

### PRO — preço a testar

- Análises detalhadas e filtros avançados.
- Histórico e relatórios de desempenho.
- Ferramentas de comparação apenas com dados e direitos confirmados.
- Alertas e preferências pessoais.

Preço experimental a validar com utilizadores: 4,99 €/mês ou 49,90 €/ano. Não publicar preço nem ativar checkout até a aprovação do processador, análise legal e definição de impostos, faturação, cancelamento e reembolsos.

Não lançar plano VIP no MVP.

## 4. Plano de execução

### Fase 0 — Auditoria comercial e segurança (P0)

1. Inventariar feeds, licenças, atribuições e limites.
2. Rever a branch `dados` e a pipeline de recolha; confirmar que dados pessoais não são publicados.
3. Identificar todas as leituras/escritas de `localStorage` e sincronização do workspace.
4. Mapear rotas de autenticação e ações administrativas.
5. Rever a política de privacidade, cookies, termos, retenção e exportação/apagamento.
6. Confirmar processador de pagamentos e enquadramento jurídico.

Critério de saída: lista de fornecedores aprovados para uso comercial, lista de dados excluídos e desenho de identidade individual.

### Fase 1 — Contas individuais (P0)

1. Implementar identidade individual com fornecedor apropriado ou autenticação própria robusta.
2. Migrar de palavra-passe partilhada para contas pessoais.
3. Associar perfis, favoritos, preferências e histórico a `user_id`.
4. Isolar dados no servidor; validar autorização em cada endpoint.
5. Adicionar recuperação de conta, verificação de email, eliminação e exportação de dados.
6. Manter papel administrativo separado e protegido.

Critérios de aceitação:
- dois utilizadores não conseguem ler ou alterar dados um do outro;
- não existe acesso por IDOR;
- sessão, logout e revogação funcionam;
- testes de isolamento e permissões passam.

### Fase 2 — Planos e permissões (P0)

1. Criar catálogo de planos FREE e PRO.
2. Criar matriz de permissões no servidor, não apenas esconder componentes no frontend.
3. Criar estados: trial (se aprovado), active, past_due, cancelled, expired.
4. Implementar ecrã de plano, estado e gestão de conta.
5. Adicionar logs de alterações de entitlement.

Critério de aceitação: utilizador FREE não consegue aceder a endpoints PRO alterando a interface ou chamando a API diretamente.

### Fase 3 — Pagamentos (P1, dependente de aprovação)

1. Selecionar processador após aprovação escrita da atividade.
2. Implementar checkout hospedado e portal de cliente, se suportados.
3. Validar assinatura dos webhooks e idempotência.
4. Sincronizar pagamentos com subscrições e permissões.
5. Tratar cancelamento, falha, reembolso, chargeback e renovação.
6. Não guardar dados de cartão.

Critério de aceitação: testes sandbox completos e reconciliação entre webhook, estado de subscrição e permissões.

### Fase 4 — Produto público e internacionalização (P1)

1. Página pública com proposta de valor, demonstração e preços.
2. Português de Portugal como idioma inicial; inglês como segunda língua.
3. Datas, fusos horários, moedas e termos localizados.
4. SEO técnico e páginas públicas indexáveis sem expor dados privados.
5. Analytics de ativação, retenção e conversão com consentimento adequado.

### Fase 5 — Beta e lançamento (P1)

1. Beta fechado com 20–30 adultos.
2. Testes de acessibilidade, dispositivos móveis e estados de erro.
3. Medir ativação, retenção, uso das funcionalidades e conversão.
4. Abrir o PRO apenas depois de passar os bloqueios de direitos, segurança e pagamentos.
5. Rever métricas semanalmente.

## 5. Métricas do primeiro ciclo

Metas experimentais para 90 dias, não previsões:
- 300 registos;
- 100 utilizadores ativos mensais;
- 20 clientes PRO;
- receita recorrente bruta de cerca de 100 €/mês ao preço experimental de 4,99 €;
- medir ativação na primeira semana, retenção a 30 dias, cancelamentos e custo de dados por utilizador.

A meta de 500–1.000 €/mês é uma etapa posterior, dependente de retenção e procura demonstradas.

## 6. Verificações técnicas obrigatórias

Antes de qualquer lançamento:
- `npm run lint`
- `npm run typecheck:server`
- `npm run test:all`
- `npm run build`
- `npm run check:bundle`
- `npm run check:size`
- testes manuais de isolamento multiutilizador;
- testes de permissões FREE/PRO;
- teste de webhooks com eventos repetidos e fora de ordem;
- revisão de CSP, cookies, rate limits e logs;
- verificar atribuições obrigatórias em todos os ecrãs aplicáveis.

Não correr workflows de Telegram nem enviar mensagens durante a auditoria sem ordem explícita.

## 7. Decisões que ficam deliberadamente em aberto

- Fornecedor de autenticação individual.
- Processador de pagamentos aprovado.
- Fontes de dados autorizadas comercialmente para cada competição.
- Política final de preços e IVA.
- Âmbito e jurisdições de afiliados/publicidade.
- Migração dos dados existentes para contas pessoais.

## Estado desta entrega

Esta branch contém o plano e os resultados da auditoria documental inicial. Ainda não foram alterados os fluxos de autenticação, dados ou pagamentos, nem foi executado o conjunto de testes. O lançamento comercial permanece bloqueado até resolver os pontos P0.
