# Registo crítico de 500 melhorias

Este registo consolida o trabalho existente e acrescenta uma auditoria acionável. **Não significa que existam 500 defeitos**: os pontos 1–300 são capacidades/ideias já catalogadas e têm de conservar o estado indicado nas fontes; os pontos 301–500 são verificações e propostas, não falhas confirmadas. Nunca se deve desbloquear prognósticos ou stakes só para marcar um ponto como concluído.

## Como contar e manter o registo

- **1–200:** `QUANT_200_POINTS.md`, manter a numeração e o conteúdo nessa fonte.
- **201–300:** inovações com IDs 1–100 em `src/lib/innovations.ts`; `Implementada` não substitui validação fora da amostra.
- **301–500:** novos pontos abaixo. Marcar `[x]` apenas depois de implementar e validar; `A validar` significa que a auditoria ainda não confirmou lacuna nem conformidade.
- Prioridade: **P0** integridade/risco, **P1** qualidade dos dados e evidência, **P2** experiência/operação, **P3** melhorias condicionais.

## 301–320 — Dados e feeds (P0/P1)

301. P0 — Mostrar a idade do feed junto de cada scoreboard, não só o estado agregado.
302. P0 — Definir um limite de frescura por endpoint e modalidade. `[x] trust-audit.ts + testes`
303. P0 — Diferenciar falha de rede, quota, resposta inválida e feed vazio. `[x] espn-proxy.ts (espn_timeout/espn_invalid_json/espn_rate_limited/espn_upstream_error)`
304. P0 — Preservar a última resposta válida sem a apresentar como live atual. `[x] X-Data-Stale + X-Data-Cached-At`
305. P0 — Indicar timestamp de observação quando se serve conteúdo em cache. `[x] X-Data-Cached-At + X-Data-Age-Seconds`
306. P0 — Validar IDs, timestamps, fases e placares na fronteira de cada fornecedor. `[x] validateMatchSnapshot + validação JSON no proxy`
307. P0 — Rejeitar placares negativos e estados contraditórios antes da liquidação. `[x] validateMatchSnapshot + testes`
308. P0 — Guardar a origem e o timestamp de cada campo externo usado num prognóstico.
309. P1 — Medir cobertura por liga, mercado, janela temporal e fornecedor.
310. P1 — Distinguir estatística indisponível de estatística com valor zero.
311. P1 — Exibir campos ausentes que reduzem a qualidade do contexto.
312. P1 — Detetar mudanças de schema dos fornecedores antes de contaminar o ledger.
313. P1 — Aplicar limites de concorrência por fornecedor e endpoint.
314. P1 — Usar backoff com jitter em respostas de quota e falhas transitórias.
315. P1 — Evitar tentativas repetidas enquanto o fornecedor está em circuit-breaker.
316. P1 — Medir hit rate, idade e taxa de erro de cada cache. `[x] getEspnProxyStats() + /api/health?deep=1`
317. P1 — Definir política de invalidação por tipo de dado, não uma TTL universal.
318. P2 — Permitir atualizar um feed sem reiniciar os restantes painéis.
319. P2 — Exibir a última atualização e a próxima tentativa automática.
320. P2 — Documentar as dependências externas e respetivos limites no ecrã de estado.

## 321–340 — Previsões e proveniência (P0/P1)

321. P0 — Tornar imutável o snapshot original de cada previsão emitida. `[x] createForecastProvenanceSnapshot (Object.freeze)`
322. P0 — Guardar versão do código/modelo e hash dos parâmetros no snapshot. `[x] hashConfigDeterministic`
323. P0 — Guardar features observadas e respetivas fontes sem incluir dados futuros.
324. P0 — Rejeitar previsões cujo timestamp seja posterior ao início do evento. `[x] guarda anti-leakage pré-kickoff`
325. P0 — Separar previsão exploratória, previsão validada e recomendação elegível. `[x] campo tier no snapshot`
326. P0 — Impedir que correções de resultado alterem probabilidade ou odd original.
327. P0 — Registar revisões de resultado como eventos auditáveis, não sobrescritas silenciosas.
328. P1 — Identificar a unidade de cada probabilidade e garantir normalização. `[x] validação simplex`
329. P1 — Guardar odd, operador, mercado e timestamp como uma observação indivisível.
330. P1 — Não preencher odds, escalações ou lesões por inferência quando faltam.
331. P1 — Mostrar a probabilidade de mercado sem margem ao lado da do modelo.
332. P1 — Distinguir edge percentual, EV à odd disponível e confiança estatística.
333. P1 — Exibir o tamanho da amostra e o intervalo de confiança junto às métricas.
334. P1 — Registar explicitamente abstenções e o motivo de cada uma.
335. P1 — Detetar e impedir duplicados por evento, mercado e instante de captura.
336. P1 — Preservar a previsão quando o evento é adiado ou muda de identificador.
337. P1 — Definir liquidação própria para cancelamentos, abandonos e prolongamentos.
338. P2 — Permitir exportar snapshots com esquema, versão e metadados documentados.
339. P2 — Criar comparação reproduzível entre duas versões do modelo.
340. P2 — Publicar um glossário de métricas e estados exibidos ao utilizador.

## 341–360 — Validação estatística (P0/P1)

341. P0 — Exigir divisão temporal walk-forward em qualquer alegação de desempenho.
342. P0 — Impedir treino, calibração e seleção de limiares com o período de teste.
343. P0 — Comparar modelo e mercado nos mesmos eventos, mercados e timestamps.
344. P0 — Incluir intervalo de incerteza e amostra nos testes de superioridade.
345. P0 — Não tratar ROI observado como prova de vantagem preditiva.
346. P0 — Separar dados de desenvolvimento, validação e teste final por data.
347. P1 — Medir Brier e Log Loss por liga, mercado, estação e versão.
348. P1 — Medir calibração com bins de tamanho mínimo e incerteza visível.
349. P1 — Auditar sobreconfiança em favoritos, underdogs e odds extremas.
350. P1 — Reportar cobertura e desempenho em conjunto para evitar cherry-picking.
351. P1 — Testar estabilidade do edge em janelas temporais consecutivas.
352. P1 — Aplicar correção para múltiplas comparações ao avaliar muitos mercados. `[x] applyBenjaminiHochberg (FDR)`
353. P1 — Separar métricas brutas, ajustadas e condicionadas a filtros.
354. P1 — Detetar degradação gradual e não apenas limiares absolutos. `[x] detectModelDegradation`
355. P1 — Suspender automaticamente combinações modelo/mercado degradadas.
356. P1 — Exigir evidência independente antes de reativar uma combinação suspensa.
357. P2 — Versionar datasets e seeds de cada backtest.
358. P2 — Tornar os relatórios determinísticos e exportáveis.
359. P2 — Incluir testes de sensibilidade a priors, margem e missing data.
360. P2 — Rever periodicamente se os limiares de elegibilidade ainda são adequados.

## 361–380 — Odds, exposição e liquidação (P0/P1)

361. P0 — Impedir stake positiva sem odd atual, válida e associada ao mercado correto.
362. P0 — Revalidar limites de banca no servidor imediatamente antes da colocação.
363. P0 — Garantir idempotência em colocação, liquidação e repetição de pedidos.
364. P0 — Bloquear liquidação conflitante sem revisão explícita.
365. P0 — Manter banca, exposição, P&L e ledger na mesma transação lógica.
366. P0 — Explicar ao utilizador cada veto de stake sem sugerir contorno.
367. P1 — Cobrir odds decimais inválidas, extremas e alterações durante o fluxo.
368. P1 — Calcular e guardar CLV a partir de preços comparáveis e timestamps válidos.
369. P1 — Diferenciar linha de fecho ausente de CLV igual a zero.
370. P1 — Aplicar limites também à exposição correlacionada por evento. `[x] bankroll-placement.ts + testes`
371. P1 — Testar simultaneidade de pedidos de stake em separadores distintos.
372. P1 — Definir regras consistentes para void, meia vitória e meia derrota.
373. P1 — Exibir exposição aberta, realizada e disponível sem dupla contagem. `[x] BankrollPanel + reconcileBankrollLedger`
374. P1 — Reconciliar a soma do ledger com o saldo apresentado. `[x] reconcileBankrollLedger + alerta`
375. P1 — Alertar para falhas de sincronização antes de permitir nova colocação.
376. P2 — Exportar histórico de banca com dados mínimos para auditoria pessoal.
377. P2 — Mostrar drawdown e perdas em termos absolutos e percentuais. `[x] BankrollPanel (€ e %)`
378. P2 — Distinguir banca configurada de fundos realmente disponíveis no operador.
379. P3 — Não adicionar colocação automática de apostas.
380. P3 — Não recomendar aumento de stake para recuperar perdas.

## 381–400 — Operação live e notificações (P1/P2)

381. P0 — Desativar sinais live quando placar ou relógio forem inconsistentes.
382. P0 — Não usar dados live atrasados como se fossem atuais.
383. P1 — Deduplicar notificações por evento, tipo, score e janela temporal.
384. P1 — Permitir desligar cada categoria de notificação separadamente. `[x] app-notifications.ts (tips/consensus/live/settlement)`
385. P1 — Explicar a origem e o timestamp do evento que gerou cada alerta.
386. P1 — Cancelar pedidos live obsoletos quando o utilizador muda de data/competição.
387. P1 — Limitar a concorrência e a frequência de polling em separadores ocultos.
388. P1 — Reconciliar alterações de fase sem duplicar snapshots live.
389. P1 — Cobrir golos anulados, correções de score e eventos fora de ordem.
390. P1 — Identificar explicitamente feeds live degradados nos estudos.
391. P2 — Permitir pausar polling sem interromper a leitura dos dados já carregados.
392. P2 — Apresentar um indicador de ligação que inclua idade real do último dado.
393. P2 — Evitar toasts que cubram controlos em ecrãs móveis.
394. P2 — Tornar notificações acessíveis a leitores de ecrã sem repetição excessiva.
395. P2 — Registar falha de entrega de alerta sem repetir notificações em loop.
396. P2 — Testar perda e recuperação de rede durante jogo em direto.
397. P2 — Definir comportamento explícito quando o browser suspende timers.
398. P2 — Restringir atualização intensiva a eventos visíveis/selecionados.
399. P3 — Não converter momentum ou alertas em promessa de vantagem.
400. P3 — Não emitir um sinal quando o feed não permite confirmar o estado do jogo.

## 401–420 — Persistência, API e consistência (P0/P1)

401. P0 — Garantir que sincronização antiga não sobrescreve estado confirmado no servidor.
402. P0 — Testar conflitos entre escrita offline, várias tabs e hidratação do servidor.
403. P0 — Definir versão de esquema e migrações reversíveis para dados persistidos.
404. P0 — Validar limites de tamanho e formato em todas as rotas que aceitam JSON.
405. P0 — Aplicar autenticação e autorização no servidor, nunca confiar na UI.
406. P1 — Medir latência e taxa de erro por rota sem registar conteúdo privado.
407. P1 — Limitar payloads de resposta e consultas históricas por paginação.
408. P1 — Aplicar timeout explícito a cada chamada externa e consulta de base de dados.
409. P1 — Cancelar trabalho quando o cliente fecha o pedido, se a operação permitir.
410. P1 — Uniformizar erros HTTP e mensagens seguras para o utilizador.
411. P1 — Não converter erro de persistência em resposta com aparência de sucesso.
412. P1 — Testar recuperação após Neon indisponível e retomada sem duplicados.
413. P1 — Confirmar que caches de DDL e rate limits funcionam entre instâncias serverless.
414. P1 — Verificar origem, CORS e cookies em Preview e Production.
415. P2 — Documentar retenção, exportação e eliminação dos dados pessoais.
416. P2 — Definir política de limpeza para caches, snapshots e ledgers crescentes.
417. P2 — Evitar hidratações completas quando basta sincronizar deltas.
418. P2 — Tornar a sincronização resiliente a versões diferentes de cliente.
419. P2 — Instrumentar tamanho de armazenamento local e avisar antes do limite.
420. P3 — Manter o modo sem configuração externo funcional e com falhas fechadas.

## 421–440 — UX, acessibilidade e idioma (P1/P2)

421. P1 — Rever fluxos críticos com teclado, sem rato ou ecrã tátil.
422. P1 — Garantir foco visível em todos os botões, links, campos e diálogos. `[x] styles.css :focus-visible`
423. P1 — Devolver foco ao acionador após fechar modal ou drawer. `[x] PWAStatus modal iOS`
424. P1 — Impedir foco de escapar de diálogos modais abertos. `[x] PWAStatus modal iOS`
425. P1 — Dar rótulo acessível a ícones sem texto e gráficos interativos.
426. P1 — Comunicar erros de formulário junto ao campo e em região anunciável.
427. P1 — Não depender apenas de cor para estados de risco ou resultados.
428. P1 — Verificar contraste em estados normal, hover, disabled e warning.
429. P1 — Rever zoom a 200% e larguras pequenas sem perda de ações.
430. P1 — Usar datas e fusos horários consistentes entre feed, histórico e exportação.
431. P2 — Padronizar termos de aposta, mercados e modalidades em pt-PT.
432. P2 — Mostrar skeleton apenas quando há carregamento real, não em estado vazio.
433. P2 — Distinguir vazio, erro, sem configuração e sem resultados.
434. P2 — Preservar filtros ao navegar entre painéis relacionados.
435. P2 — Evitar que atualizações live movam o foco ou o scroll do utilizador.
436. P2 — Explicar siglas técnicas com definições curtas e consistentes.
437. P2 — Rever mensagens para não sugerirem certeza ou causalidade indevida.
438. P2 — Testar fluxos essenciais em telemóvel e desktop.
439. P2 — Oferecer alternativa textual para informação comunicada apenas em gráficos.
440. P3 — Fazer testes de usabilidade com utilizadores antes de reordenar navegação.

## 441–460 — Performance e PWA (P1/P2)

441. P1 — Medir LCP, INP e CLS em dispositivo móvel real antes de otimizar.
442. P1 — Definir orçamento de JS inicial comprimido e alertar regressões no CI.
443. P1 — Lazy-load de motores pesados apenas quando os seus fluxos são necessários. `[x] agente separado em chunk dinâmico; validar efeito no runtime`
444. P1 — Evitar trabalho estatístico pesado no thread principal durante interação.
445. P1 — Medir custo de renderizações e eliminar atualizações sem alteração visual.
446. P1 — Paginar ou virtualizar tabelas e ledgers de grande dimensão.
447. P1 — Definir estratégia de cache para deploy novo sem servir chunks incompatíveis.
448. P1 — Testar recuperação de chunk antigo após atualização da PWA.
449. P1 — Não precachear painéis pesados que o utilizador nunca abriu.
450. P2 — Confirmar que offline distingue cache disponível de dados atualizados. `[x] OfflineIndicator com tempo sem rede`
451. P2 — Testar instalação, atualização e remoção da PWA em iOS e Android.
452. P2 — Evitar que cache de API persista dados privados após logout.
453. P2 — Otimizar imagens por tamanho de exibição e formato suportado.
454. P2 — Verificar bundles após adicionar cada dependência nova.
455. P2 — Configurar alertas para dependências transitivas abandonadas ou vulneráveis.
456. P2 — Testar memória após sessão longa com polling live.
457. P2 — Limpar timers, listeners e canais ao desmontar componentes.
458. P2 — Respeitar preferências de movimento reduzido nas animações. `[x] styles.css prefers-reduced-motion`
459. P2 — Testar rede lenta, modo economia e suspensão do browser.
460. P3 — Manter métricas de bundle visíveis no CI sem esconder avisos.

## 461–480 — Jogo responsável e confiança (P0/P1)

461. P0 — Manter avisos claros de risco perto da banca e das decisões de stake. `[x]`
462. P0 — Repetir que estimativas e simulações não garantem resultados. `[x]`
463. P0 — Não usar contagens regressivas, urgência artificial ou linguagem de “recuperação”.
464. P0 — Não representar sequência aleatória como padrão previsível em slots.
465. P1 — Rever toda a interface para remover mensagens que incentivem perseguir perdas.
466. P1 — Tornar limites de risco visíveis antes da ação, não apenas após o bloqueio.
467. P1 — Distinguir stake simulada de aposta colocada com dinheiro real.
468. P1 — Não celebrar perdas ou vitórias como prova de qualidade do modelo.
469. P1 — Permitir desativar desafios de progressão que incentivem escalada de stake.
470. P1 — Fornecer acesso a recursos locais de apoio após validação por país. `[x] PT: Linha Vida 1414 / SRIJ em BankrollPanel`
471. P1 — Não recolher mais dados de banca do que o necessário para a função pedida.
472. P1 — Explicar que ¼-Kelly continua sujeito a perda e erro de modelo. `[x] BankrollPanel`
473. P1 — Evitar que a cor verde de “valor” seja interpretada como baixo risco.
474. P2 — Pedir confirmação antes de aumentar limites configurados pelo utilizador. `[x] confirmação inline em BankrollPanel`
475. P2 — Permitir ocultar valores monetários em ecrãs partilhados. `[x] botão Ocultar/Mostrar € em BankrollPanel`
476. P2 — Dar saída simples para terminar sessão e pausar notificações.
477. P2 — Testar linguagem e acessibilidade dos avisos em ecrãs pequenos.
478. P2 — Rever conteúdo e requisitos legais por jurisdição antes de lançamento.
479. P3 — Não incluir monetização baseada em perdas, urgência ou reativação compulsiva.
480. P3 — Rever o produto com especialista de jogo responsável antes de ampliar funcionalidades.

## 481–500 — Testes, release e operação (P0/P1)

481. P0 — Manter typecheck de frontend e servidor obrigatório no CI.
482. P0 — Executar testes de API, armazenamento e liquidação em cada pull request.
483. P0 — Cobrir falhas, timeout e payload inválido nos fluxos críticos.
484. P0 — Confirmar build de produção e ausência de warnings de bundle regressivos.
485. P0 — Testar manualmente login, logout, hidratação, banca e liquidação no Preview.
486. P1 — Criar smoke tests de navegação para cada painel principal.
487. P1 — Testar a aplicação com feeds mockados e sem rede externa.
488. P1 — Criar testes de contrato para cada fornecedor de dados suportado.
489. P1 — Adicionar testes para corrida entre atualização live e liquidação final.
490. P1 — Testar migrações e compatibilidade com dados persistidos de versões anteriores.
491. P1 — Definir critérios de rollback e confirmar a versão anterior ainda compatível.
492. P1 — Validar variáveis de ambiente obrigatórias antes do deploy.
493. P1 — Separar logs operacionais de dados de utilizador e credenciais.
494. P1 — Verificar alertas de disponibilidade e erros sem expor conteúdo privado.
495. P1 — Fazer revisão de dependências antes de alterações de versão.
496. P2 — Registar decisão, responsável e evidência para cada gate estatístico.
497. P2 — Manter documentação sincronizada com comportamento testado.
498. P2 — Adicionar checklist de release para Preview, Production e PWA.
499. P2 — Executar teste de regressão após alterações no service worker.
500. P3 — Só declarar “100% funcional” para os fluxos efetivamente testados e no ambiente indicado.

## Melhorias aplicadas nesta iteração

- **P0 — Jogo responsável e privacidade:** aviso com recursos oficiais em Portugal (Linha Vida 1414 / SRIJ), nota sobre risco de ¼-Kelly, confirmação inline antes de aumentar a banca e botão para ocultar valores (€) em ecrãs partilhados.
- **P0 — Dados, frescura e proxy ESPN:** cabeçalhos `X-Data-Age-Seconds`, `X-Data-Cached-At` e `X-Data-Stale`, validação de JSON na fronteira, códigos de erro diferenciados (`espn_timeout`, `espn_invalid_json`, `espn_rate_limited`, `espn_upstream_error`) e telemetria de cache em `/api/health?deep=1`.
- **P0/P1 — Proveniência, risco e estatística (`src/lib/trust-audit.ts`):** validação de snapshots, frescura por modalidade/fase, snapshots imutáveis pré-kickoff com hash determinístico, reconciliação de banca/exposição, correção Benjamini–Hochberg (FDR) e deteção de degradação de Brier.
- **P0 — Exposição correlacionada no servidor (`server/bankroll-placement.ts`):** teto de exposição aberta por `matchId` (50% do teto diário) e deteção de duplicados mesmo sem `tipId`.
- **P1/P2 — Notificações, acessibilidade e offline:** preferências por categoria em `app-notifications.ts`, focus-trap/retorno de foco no modal iOS, `aria-live="assertive"` em erros críticos e indicador offline com idade aproximada dos dados.
- **P1 — Carregamento inicial:** `agent-engine` mantido em chunk dinâmico.
- **Próximo gate:** validação contínua fora da amostra, testes E2E Playwright em telemóvel/desktop e verificação manual no ambiente Preview/Production com feeds reais.
