# Checklist Operacional e Arquitetura

## 1. Mapa de dependências (alto nível)
- `src/lib/` — funções puras (modelos, gates, calibração, FDR, validação, exportação, feature flags). Sem imports exclusivos de Node.js (`node:*`).
- `src/hooks/` — ciclo de vida React reutilizável (`usePageVisibility`, futuros `useBoard`, `useAuthSession`, `useServerSync`).
- `src/components/` — interface modular (`StateViews`, `EvidenceAndGlossaryPanel`, `ResponsibleGamingFooter`, hubs).
- `server/` — resiliência de feeds (`feed-resilience.ts`), auth (`auth.ts`), validação de ambiente (`env.ts`), persistência e liquidação atómica.
- `api/router.ts` — única função pública na Vercel.
- `api/relogio.ts` — chamada só pela fila da Vercel (tópico `relogio`): faz a passagem do ao vivo e marca a seguinte (`server/relogio.ts`).

## 2. Contratos de entrada e saída dos módulos principais
- `entry-gate.ts`: `evaluateUnifiedEntryGate(input)` → `{ allowed, vetoReasons, edge, ev, recommendedStakePct }`.
- `feed-validation.ts`: `validateMatchBoundary(match)` → `{ ok, errors, canSettle }`; `parseStatValue(raw)` distingue zero real de indisponível.
- `fdr-correction.ts`: `applyBenjaminiHochbergFdr(items, alpha)` → ajuste monotónico de múltiplos testes.
- `evidence-summary.ts`: `buildEvidenceSnapshot(records, closingLines)` → CLV rolling 30d, modo só observação e slices walk-forward.
- `abstention-report.ts`: `buildAbstentionReport(records)` → contagem agregada dos motivos de abstenção.
- `audit-export.ts`: schema versionado `1.0.0` (JSON com checksum determinístico e CSV seguro contra fórmulas).

## 3. Checklist por tipo de PR
### Motor estatístico / risco
- [ ] Funções puras separadas de I/O.
- [ ] Testes unitários de fronteira (odd ≤ 1.40, divergência ≥ 20 pp, amostra curta, placar negativo).
- [ ] Não altera UI em massa no mesmo PR.
- [ ] Sem valores inventados quando falta odd/feature.

### UI / UX
- [ ] Usa `StateViews` (loading, vazio, erro, stale, sem configuração).
- [ ] Ícone + texto para estados de risco/resultado (não apenas cor).
- [ ] Foco visível, rótulos acessíveis e linguagem sem urgência artificial.
- [ ] `npm run check:bundle` sem regressão do entry chunk.

### Infra / segurança
- [ ] `npm run typecheck:server` e `npm run test:all` verdes.
- [ ] Segredos exclusivamente em variáveis de ambiente do servidor.
- [ ] `/api/health?deep=1` autenticado sem expor credenciais.
- [ ] `api/` contém apenas `api/router.ts` e `api/relogio.ts`.

## 4. Retenção, rotação e eliminação de dados
- Snapshots imutáveis (`agentAuditRecords`): teto de 4000 registos com merge imutável no servidor.
- Exportação auditável: disponível em **Modelos e auditoria → Evidência** (JSON v1.0 / CSV).
- Rotação de sessão: incrementar `APP_SESSION_VERSION` invalida imediatamente todas as sessões ativas.
- Migração de password: suporta hash `scrypt` através de `APP_ACCESS_PASSWORD_HASH`.

## 5. Checklist de release (Preview / Production / PWA)
- [ ] `DATABASE_URL`, `APP_SESSION_SECRET` (≥32) e `APP_ACCESS_PASSWORD_HASH` (ou password ≥16) configurados.
- [ ] `VERCEL_ENV=production` usa cookie isolado `__Host-mb_session` (`HttpOnly`, `Secure`, `SameSite=Lax`).
- [ ] Multi-desporto bloqueado até `n≥100` e superioridade ao mercado em walk-forward.
- [ ] Avisos de jogo responsável (Linha Vida 1414 / SRIJ) visíveis.
