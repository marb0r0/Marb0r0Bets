# Notificações locais

Módulo `src/lib/app-notifications.ts` + botão `NotificationToggle` em `PWAStatus`.

## Comportamento
- Usa a API `Notification` do browser (sem servidor push).
- Preferência em `localStorage` (`marb0ro-bets:notify-enabled:v1`).
- Deduplicação 6h por chave (`tip:matchId:market` / `cons:matchId`).

## Ativar na UI
Coloca o botão onde já usas o PWA install:

```tsx
import { NotificationToggle, PWAInstallButton } from "./components/PWAStatus";

// no header / toolbar:
<NotificationToggle />
<PWAInstallButton />
```

## Ligar ao scanner (opcional)
Quando registas tips A+/A no diário:

```tsx
import { notifyActionableTips } from "../lib/app-notifications";

notifyActionableTips(
  tips.filter((t) => t.grade === "A+" || t.grade === "A").map((t) => ({
    match: t.match,
    selection: t.selection,
    grade: t.grade,
    odds: t.odds,
    matchId: t.matchId,
    market: t.market,
  })),
  window.localStorage
);
```

O utilizador tem de conceder permissão no browser na primeira vez.
