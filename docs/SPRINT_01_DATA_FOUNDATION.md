# Sprint 01 — Data Intelligence Foundation

## Objetivo

Introduzir uma camada PostgreSQL canónica e provider-neutral sem interromper os feeds, a persistência ou os consumidores existentes da Marb0r0Bets.

## Estado atual confirmado no repositório

- A aplicação utiliza `@neondatabase/serverless` e `DATABASE_URL`.
- `server/db.ts` cria automaticamente tabelas legadas no schema `public` (`marborobets_workspace`, `marborobets_closing_lines`, `marborobets_login_attempts` e `marborobets_telegram_store`).
- `server/workspace-repository.ts` implementa persistência do workspace com optimistic concurrency control.
- Em local, parte do estado ainda utiliza ficheiros em `.data`.
- Os feeds ESPN, SportsAPI e GGScore têm contratos e testes próprios.
- O projeto já dispõe de testes Node.js/TypeScript e de comandos `lint`, `typecheck:server`, `test:all` e `build`.

A base atual já é PostgreSQL através do Neon. Esta sprint não troca o fornecedor nem o driver. Introduz um schema de domínio separado (`sports_intelligence`) e uma base para migrations versionadas, snapshots e proveniência. A eventual mudança de hosting/driver é uma decisão posterior, baseada em requisitos operacionais.

## Entregáveis desta branch

1. `db/migrations/0001_sports_intelligence_foundation.sql`: migration aditiva para schema, eventos, participantes, competições, mapeamentos de IDs de fornecedores, observações, snapshots, odds e saúde dos fornecedores.
2. `server/sports-data-contracts.ts`: contratos canónicos e validação runtime sem dependência adicional.
3. `server/sports-data-contracts.test.ts`: testes dos contratos de eventos e odds.
4. Este documento: plano de rollout e critérios de aceitação.

## Modelo de dados

| Tabela | Responsabilidade |
|---|---|
| `sports_intelligence.schema_migrations` | Registo de versões/checksums aplicados |
| `competitions` | Competições e épocas canónicas |
| `participants` | Equipas e atletas |
| `events` | Identidade e estado canónico dos eventos |
| `event_participants` | Participantes e papéis por evento |
| `provider_event_mappings` | Relação única provider/event ID → event ID |
| `provider_observations` | Payloads observados por fornecedor |
| `event_snapshots` | Estado histórico de eventos |
| `odds_snapshots` | Histórico append-only de preços |
| `provider_health` | Estado operacional dos fornecedores |

Os IDs canónicos são UUID gerados pela aplicação. Os IDs externos são preservados como strings, nunca usados como chave primária global.

## Plano de execução

### DATA-001 — Provider Adapter Layer
- Definir adapters por fornecedor, sem alterar os handlers atuais nesta primeira entrega.
- Normalizar erros, timestamps e metadados de origem.
- Não expor chaves no browser nem nos logs.

### DATA-002 — Canonical Event Schema
- Usar os contratos TypeScript deste PR.
- Mapear os payloads ESPN/SportsAPI/GGScore em tarefas subsequentes.
- Manter o payload original para auditoria e reprocessamento.

### DATA-003 — Event Identity
- Resolver primeiro por mapping explícito `provider + provider_event_id`.
- Não fazer merge automático baseado apenas em nomes semelhantes.
- Ambiguidades vão para revisão/quarentena.

### DATA-004 — Snapshots
- Inserir snapshots; não atualizar nem apagar histórico.
- Cada previsão futura deve guardar o identificador do snapshot usado.
- O checksum permite detetar payloads repetidos/integridade.

### DATA-005 — Data Quality
- Validar identidade, modalidade, datas com timezone, participantes e odds.
- Dados inválidos não alimentam previsões; devem ser registados para diagnóstico.

### DATA-006 — Provider Health
- Guardar último check, latência, falhas consecutivas e último sucesso.
- Uma falha de fornecedor não deve bloquear outros fornecedores.

## Estratégia de migração e rollback

1. Fazer backup/snapshot da base Neon antes de aplicar qualquer migration.
2. Aplicar a migration no ambiente Preview/staging, nunca diretamente em produção como primeiro passo.
3. Confirmar schema, índices e constraints.
4. Executar testes de integração e smoke tests.
5. Ativar escrita paralela apenas depois de validar o schema.
6. Comparar contagens e integridade entre o caminho legado e o novo.
7. Migrar leitores individualmente, com feature flag e fallback.
8. Só remover tabelas/código legado numa fase futura, com migração de dados verificada e aprovação explícita.

Rollback inicial: desativar a escrita/leitura da nova camada. A migration não altera nem elimina as tabelas legadas; o schema `sports_intelligence` pode permanecer inativo. Não executar DROP como procedimento normal de rollback.

## Critérios de aceitação

- [ ] Migration apenas aditiva e isolada em `sports_intelligence`.
- [ ] Aplicação atual continua a usar o caminho legado sem alterações.
- [ ] Constraints rejeitam estados e preços inválidos.
- [ ] Mapeamentos de fornecedor impedem IDs externos duplicados por fornecedor.
- [ ] Snapshots mantêm histórico e timestamps de origem.
- [ ] Contratos TypeScript validam eventos e odds em runtime.
- [ ] Testes unitários dos contratos passam.
- [ ] `npm run lint`, `npm run typecheck:server`, `npm run test:all` e `npm run build` passam.
- [ ] Migration é testada numa base PostgreSQL temporária/Preview antes de produção.

## Fora do âmbito desta sprint

- Trocar Neon por outro fornecedor PostgreSQL.
- Substituir `@neondatabase/serverless` por `pg`/ORM.
- Migrar ou apagar tabelas legadas.
- Alterar modelos, previsões, stakes ou decisões.
- Reescrever handlers e feeds em bloco.
- Criar contas multiutilizador.

## Próxima sprint

Implementar adapters concretos para ESPN e SportsAPI, Event Identity Service com regras conservadoras e persistência de provider observations/event snapshots em ambiente Preview.
