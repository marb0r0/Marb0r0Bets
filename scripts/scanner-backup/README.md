# DecisionScanner backup

O ficheiro `src/components/DecisionScanner.tsx` foi corrompido no merge do PR #124.

## Restauro rápido (recomendado)

```bash
git checkout 2dced63b49061da5c49094b51f25663b9cbc287b -- src/components/DecisionScanner.tsx
git add src/components/DecisionScanner.tsx
git commit -m "hotfix: restaurar DecisionScanner.tsx"
git push
```

## Alternativa (backup comprimido nesta pasta)

```bash
node scripts/restore-decision-scanner.mjs
```

Isto reconstrói o ficheiro completo (com `notifyActionableTips` + `NotificationToggle`) a partir dos `.b64`.
