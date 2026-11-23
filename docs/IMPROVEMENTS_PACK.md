# Pack de melhorias (sessão completa)

## Implementado

1. **Quality gates + pesos dinâmicos de agentes**
2. **CLV** — local capture, enrich UI, persist no ledger (`persistLocalClvToLedger`)
3. **Notificações** — tips A+/A, golos live, consenso ≥75%
4. **Closing odds** — entry + closing perto do kickoff / live
5. **Backtest offline** — `buildBacktestReport` (overall, grau, liga, mercado, holdout)
6. **Multi-sport gates** — `applySportQualityGate` (futebol, ténis, basket, esports)
7. **CI** — `test-lib.yml` em PR/push main

## Testes

```bash
npm run test:lib
# ou
node --experimental-strip-types --test src/lib/*.test.ts
```

## Modularização

- `scanner-side-effects.ts` — helpers extraídos do scanner
- `live-side-effects.ts` — closing tick + golo notify
- `backtest.ts` / `multi-sport-gates.ts` — novos módulos puros

A divisão completa de `App.tsx` / `DecisionScanner.tsx` fica como evolução contínua (ficheiros grandes; wiring via helpers).
