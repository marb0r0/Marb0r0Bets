# Scanner side-effects (Sprint 4 wiring)

## Closing + CLV

Num refresh do board (ou intervalo do scanner), chamar:

```ts
import { runScannerSideEffects } from "./lib/scanner-tick";

const report = runScannerSideEffects(window.localStorage, matches);
// report.closingFromTips / closingFromWindow / clvPersisted
```

Isto:
1. Captura closing na janela pré-kickoff
2. Garante closing para tips/bets **abertas** ainda em `phase: "pre"`
3. Persiste CLV no bet-ledger a partir dos snapshots locais

## Portefólio

Ao registar stake de uma tip, preferir:

```ts
import { placeTipStakeWithPortfolio } from "./lib/place-tip-stake";

placeTipStakeWithPortfolio(storage, { matchId, match, market, selection, odds, stakePct, league, kickoff, grade });
```

em vez de `placeTipStake` directo — aplica tetos por liga, hora e correlação **antes** dos limites diários/semanais.
