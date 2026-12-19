# Marb0r0Bets — Mapa Honesto de Performance, Design System & UX (200 Pontos)

> Stack real do projeto: **Vite 8 + React 19 + TypeScript 7 + Express 5 + Vercel (`api/router.ts`)**.
> Este documento distingue o que está **implementado e verificado**, o que é **equivalente nativo** neste stack e o que **depende de infraestrutura externa** (Next.js, Redis, Postgres, BullMQ, Storybook).

## Implementado e verificado neste repositório
- **Code splitting / Lazy loading**: 14 módulos/modais carregados via `React.lazy` + `Suspense` em `src/App.tsx`.
- **Memoização & não-bloqueio de filtros**: `useMemo` em matrizes Dixon-Coles e agregações; `useDeferredValue` na pesquisa de `src/components/DecisionScanner.tsx`.
- **Preconnect & fontes**: `preconnect`/`dns-prefetch` para `fonts.googleapis.com`, `fonts.gstatic.com` e `site.api.espn.com`; `font-display: swap` no Google Fonts.
- **Contenção & `content-visibility`**: `contain: layout paint` em cartões (`.kpi-card`, `.clean-card`, `.pick-card`, `.match-card`) e `content-visibility: auto; contain-intrinsic-size: auto 320px;` em `.panel` e `.table-wrap`.
- **Design System & Dark/Light Mode**: tokens CSS em `:root` (cores semânticas, raio, espaçamento `--space-1..6`, sombras `--shadow-1..3`, escala `--z-*`), paleta acessível `:root[data-theme="light"]`, hidratação síncrona sem flash em `index.html` e alternador persistido (`marb0ro-theme`) no cabeçalho.
- **Tipografia & números**: `DM Sans` + `Manrope` + `JetBrains Mono` com `font-variant-numeric: tabular-nums` em tabelas numéricas, KPIs e odds.
- **Micro-interações respeitando `prefers-reduced-motion`**: transições de 150ms em hover, `scale(0.98)` ao premir botões e `.skeleton-shimmer` desativável automaticamente.
- **Acessibilidade**: link `Saltar para o conteúdo principal` (`.skip-to-content` → `#main-content`), `focus-visible` consistente, `aria-label` em ícones clicáveis, `aria-live` em alertas e `CommandPalette` (`Ctrl+K`).
- **Backend / Cache / Observabilidade**: cache em memória com TTL por endpoint, `Cache-Control: immutable` para `/assets/*`, `no-store` para HTML/SW/manifest, `X-Data-Age-Seconds`/`X-Data-Stale` no proxy ESPN, logs estruturados em JSON para respostas `>= 1500 ms` ou `5xx`, e validação estrita de esquemas no servidor.

## Fora do stack atual (documentado como evolução futura)
- Itens específicos de **Next.js** (`next/dynamic`, `next/image`, RSC, Streaming SSR, Partial Prerendering, Edge Runtime, Turbopack, `/_next/static`).
- Itens de **infraestrutura dedicada** (Redis, Postgres/PgBouncer, particionamento, read replicas, BullMQ/Inngest, materialized views, Storybook, Lighthouse CI).
- Itens opcionais que exigiriam novas dependências ou refactor de arquitetura (Zustand/Jotai, `@tanstack/react-virtual`, `cva`, Web Worker dedicado).
