---
name: publicar
description: Testa, publica e confirma na app real uma alteração da Marb0r0Bets.
disable-model-invocation: true
---

# Publicar

1. Partir de `origin/main` atualizado, num ramo com nome curto. Nunca trabalhar diretamente em `main`.
2. `npm run verify` tem de acabar sem erros. Depois, `npm run test:paginas`, com `SHOTS=pasta` se houve mudanças visíveis, e olhar para as imagens de telemóvel e de computador.
3. Uma mudança numa previsão precisa de prova em jogos que o modelo não conhecia. Escrever os números em `docs/AGENT_ARCHITECTURE.md`.
4. Commit, pull request com título e resumo em português, esperar pelo teste "Build" e juntar com "squash". Se o teste falhar, corrigir a causa.
5. Esperar pela publicação na Vercel e abrir https://marb0r0-bets.vercel.app para confirmar o que mudou.
6. Se a recolha mudou, correr o workflow "Recolher dados" e ler o registo até ao fim.
7. Não enviar mensagens pelo bot do Telegram para testar.
8. Relatório curto em português de Portugal: o que mudou, o que foi confirmado, o que não foi, e a lista do que falta melhorar.
