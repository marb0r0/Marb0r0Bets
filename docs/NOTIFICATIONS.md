# Notificações locais e closing odds

## Notificações (browser)

- **Sem push server** — Notification API do browser.
- Preferência: `marb0ro-bets:notify-enabled:v1`.
- Dedup 6h: `marb0ro-bets:notify-dedup:v1`.
- UI: **Ativar alertas** no header (`NotificationToggle`).

### Eventos

| Evento | Onde |
|--------|------|
| Tips A+/A no diário | `DecisionScanner` → `notifyActionableTips` |
| Golo em live | `notifyGoalEvent` (`live-side-effects.ts`) — wiring no App |
| Consenso forte | `notifyStrongConsensus` (disponível) |

## Closing odds (local)

- Entry: `captureEntryOdds` (primeira odd no scanner).
- Closing: `captureClosingFromMatches` (≤20 min kickoff ou live).
- Storage: `marb0ro-bets:closing-odds:v1`.
- CLV: `computeMarketClv`.
- Tick global: `runClosingCaptureTick`.

## Testes

```bash
node --test src/lib/app-notifications.test.ts
node --test src/lib/closing-line.test.ts
node --test src/lib/live-side-effects.test.ts
```
