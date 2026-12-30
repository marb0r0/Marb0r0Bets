/**
 * Abre cada página da app compilada, no computador e no telemóvel, com jogos inventados e sem tocar na rede.
 * Falha se uma página der erro, ficar vazia ou sair para fora do ecrã. Uso: npm run build && npm run test:paginas
 * Com SHOTS=pasta guarda também as imagens.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const DIST = path.resolve("dist"), TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
// O teste corre sempre como se fossem 15h: à noite os jogos inventados passavam para o dia seguinte.
const now = Date.parse(`${new Date().toISOString().slice(0, 10)}T15:00:00Z`), at = (minutes) => new Date(now + minutes * 60_000).toISOString(), day = (iso) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
// Perto da meia-noite os jogos de teste mudavam de dia: ficam sempre dentro do dia de hoje.
const today = (iso) => day(iso) === day(at(0)) ? iso : at(iso > at(0) ? 1 : -1);
const team = (id, name, homeAway, score, state) => ({ homeAway, score: state === "pre" ? "0" : String(score), team: { id, displayName: name, abbreviation: name.slice(0, 3).toUpperCase() }, form: "WWDLW", records: [{ type: "total", summary: "8-4-3" }] });
const close = (v) => ({ close: { odds: v > 0 ? `+${v}` : String(v) } });
const game = (id, league, start, state, detail, home, away, odds) => ({
  id, date: today(start), name: `${away[1]} at ${home[1]}`, season: { year: 2026 },
  competitions: [{ id, date: today(start), status: { displayClock: detail, clock: /\d/.test(detail.replace("2nd", "")) ? 3480 : 0, period: 2, type: { id: state === "in" ? "2" : "1", state, completed: state === "post", detail, shortDetail: detail, description: detail } },
    competitors: [team(home[0], home[1], "home", home[2], state), team(away[0], away[1], "away", away[2], state)],
    odds: odds ? [{ provider: { name: "DraftKings" }, moneyline: { home: close(odds[0]), draw: close(odds[1]), away: close(odds[2]) }, overUnder: 2.5, total: { over: { close: { line: "o2.5", odds: "-140" } }, under: { close: { line: "u2.5", odds: "+115" } } } }] : [] }],
  status: { displayClock: detail, period: 2, type: { state, completed: state === "post", detail, shortDetail: detail, description: detail } }, league,
});
const GAMES = {
  "por.1": [game("9001", "por.1", at(150), "pre", "Scheduled", ["1929", "Benfica", 0], ["2994", "Braga", 0], [-250, 380, 650]), game("9002", "por.1", at(-70), "in", "58'", ["437", "FC Porto", 2], ["12216", "Estoril", 0], [-300, 420, 750]), game("9007", "por.1", at(-80), "in", "2nd Half", ["2250", "Sporting CP", 5], ["21581", "Casa Pia", 1]), game("9003", "por.1", at(-300), "post", "FT", ["12215", "Santa Clara", 4], ["21610", "Estrela", 0])],
  "eng.1": [game("9004", "eng.1", at(200), "pre", "Scheduled", ["384", "Crystal Palace", 0], ["359", "Arsenal", 0], [750, 400, -260]), game("9005", "eng.1", at(-200), "post", "Postponed", ["360", "Manchester United", 0], ["393", "Nottingham Forest", 0]), game("9006", "eng.1", at(-280), "post", "FT", ["388", "Coventry City", 1], ["363", "Chelsea", 3])],
};
const pick = (tier, matchId, match, kickoff, market, title, probability, odds, more = {}) => ({ day: day(at(0)), tier, matchId, match, kickoff: today(kickoff), market, title, probability, odds, ...more });
const PICKS = { em: at(-20), desde: at(-4000), escolhas: [
  pick("normais", "9004", "Crystal Palace – Arsenal", at(200), "2", "Arsenal vence", 0.7074, 1.39, { casa: true }), pick("arriscadas", "9004", "Crystal Palace – Arsenal", at(200), "BTTS — Não", "Pelo menos uma equipa não marca", 0.49, 2.03),
  pick("normais", "9001", "Benfica – Braga", at(150), "1", "Benfica vence", 0.69, 1.4, { casa: true }), pick("cautelosas", "9003", "Santa Clara – Estrela", at(-300), "1X", "Santa Clara ou empate", 0.84, 1.19), pick("normais", "9006", "Coventry City – Chelsea", at(-280), "Over 1,5", "Mais de 1,5 golos", 0.79, 1.26),
  pick("arriscadas", "9001", "Benfica – Braga", at(150), "AH Casa -1,5", "Benfica vence por 2 ou mais golos", 0.42, 2.39, { grande: true }), pick("arriscadas", "9004", "Crystal Palace – Arsenal", at(200), "Fora & Over 2,5", "Arsenal vence e há mais de 2,5 golos", 0.38, 2.64, { grande: true }),
], destaques: [{ ...pick("normais", "9004", "Crystal Palace – Arsenal", at(200), "2", "Arsenal vence", 0.7074, 1.38, { casa: true }), liga: "Premier League", livro: "DraftKings" }] };
const STANDINGS = { season: { displayName: "2026-27 Portuguese Primeira Liga" }, children: [{ name: "Liga", standings: { entries: [["437", "FC Porto", "Champions League"], ["1929", "Benfica", "Champions League qualifying"], ["2250", "Sporting CP", "Europa League"], ["21610", "Estrela", ""], ["12216", "Estoril", "Relegation"]].map(([id, name, note], i) => ({ team: { id, displayName: name }, ...(note ? { note: { description: note } } : {}), stats: [["rank", i + 1], ["gamesPlayed", 15], ["wins", 12 - i], ["ties", 1], ["losses", 2 + i], ["pointsFor", 30 - i], ["pointsAgainst", 10 + i], ["pointDifferential", 20 - 2 * i], ["points", 37 - 3 * i]].map(([n, v]) => ({ name: n, displayValue: String(v) })) })) } }] };

/** Outras modalidades a decorrer; no râguebi a fonte deixa o relógio parado em 1'. */
const LIVE = (id, start, detail, home, away, period) => { const g = game(id, "", start, "in", detail, home, away); for (const s of [g.status, g.competitions[0].status]) s.period = period; return g; };
const SPORTS = {
  nba: [LIVE("9101", at(-60), "5:12 - 3rd", ["13", "Los Angeles Lakers", 71], ["2", "Boston Celtics", 68], 3), LIVE("9102", at(-20), "3:40 - 1st", ["9", "Golden State Warriors", 18], ["7", "Denver Nuggets", 22], 1)],
  nhl: [LIVE("9103", at(-50), "11:03 - 2nd", ["1", "Boston Bruins", 2], ["10", "Montreal Canadiens", 1], 2)],
  270559: [LIVE("9104", at(-75), "1'", ["25922", "Stade Toulousain", 17], ["119318", "La Rochelle", 12], 2)],
};
const special = (matchId, match, kickoff, fonte, estat, title, probability, more = {}) => ({ ...pick("normais", matchId, match, kickoff, `${estat} · ${matchId}`, title, probability, Math.round(100 / probability) / 100), fonte, estat, meta: 2, lado: "mais", quem: "casa", liga: "Liga", porque: "Média de 2,8 nos últimos jogos.", ...more });
const SPECIALS = { em: at(-20), desde: at(-4000), prova: {}, jogos: { equipas: 16000 }, escolhas: [
  special("9001", "Benfica – Braga", at(150), "equipas", "cantos", "Mais de 8,5 cantos no jogo", 0.74, { kickoff: at(150) }), special("9001", "Benfica – Braga", at(150), "futebol", "remates", "Vangelis Pavlidis faz 2 ou mais remates", 0.71, { kickoff: at(150) }), special("9190", "Phoenix Suns – Golden State Warriors", at(300), "nba", "pontos", "Devin Booker marca 25 ou mais pontos", 0.47, { fora: true, kickoff: at(300) }),
  special("9003", "Santa Clara – Estrela", at(-300), "equipas", "alvo", "Santa Clara faz 3 ou mais remates à baliza", 0.72, { won: true, fez: 6 }), special("9006", "Coventry City – Chelsea", at(-280), "equipas", "cantos", "Mais de 9,5 cantos no jogo", 0.66, { won: false, fez: 8 }),
] };
const answer = (url) => {
  const { pathname: p, searchParams: q } = url;
  if (p === "/api/auth/session") return { authenticated: true, role: "user", configured: true };
  if (p === "/api/conversa") {
    const tip = (matchId, match, market, title, probability, odds, more = {}) => { const [casa, fora] = match.split(" – "); return { day: day(at(0)), tier: odds > 1.6 ? "arriscadas" : "normais", matchId, match, kickoff: at(-60), market, title, probability, odds, vivo: true, em: at(-12), minuto: "HT", ao: [1, 0], liga: "Liga Portugal", casa_: { nome: casa, logo: null }, fora_: { nome: fora, logo: null }, porque: "Esperamos mais 1,5 golos até ao fim.", ...more }; };
    const leg = (n, match, title, probability, more = {}) => ({ matchId: `77${n}`, match, kickoff: today(at(n * 60)), market: "Over 1,5", title, probability, ...more }), multi = (n, pernas, more = {}) => ({ id: `${day(at(0))}|${n}`, day: day(at(0)), em: at(-30), pernas, ...more });
    const multiplas = [multi(1, [leg(1, "Benfica – Braga", "Mais de 1,5 golos", 0.84), leg(2, "Utah Jazz – Sacramento Kings", "Utah Jazz marca 106 ou mais pontos", 0.72, { sport: "basketball" })]), multi(2, [leg(-2, "Santa Clara – Estrela", "Santa Clara ou empate", 0.8, { won: true, score: "4–0" }), leg(-1, "Coventry City – Chelsea", "Coventry City marca pelo menos 1 golo", 0.75, { won: false, score: "0–3" }), leg(1, "FC Porto – Estoril", "FC Porto vence", 0.73, { ao: [2, 0], minuto: "58'" })], { won: false, fim: at(-10) }), { ...multi(1, Array.from({ length: 10 }, (_, i) => leg(i + 1, "Crystal Palace – Nottingham Forest", "Mais de 1,5 golos", 0.9, { matchId: `88${i}` }))), id: `${day(at(0))}|G1` }, { ...multi(1, [leg(2, "Benfica – Braga", "Benfica vence", 0.69), leg(3, "Crystal Palace – Arsenal", "Arsenal vence", 0.71), leg(4, "Utah Jazz – Sacramento Kings", "Utah Jazz vence", 0.62, { sport: "basketball" }), leg(5, "Lille – Lens", "Lille marca 2 ou mais golos", 0.61)]), id: `${day(at(0))}|A1` }];
    return { conversa: { em: at(0), mensagens: [{ id: "msg-1", em: at(-7), texto: "Boa noite!\nHoje há jogo grande às 20:15." }], multiplas, multiplasConta: { n: 9, certas: 4, previstas: 4.2, desde: day(at(-9000)), grandes: { n: 3, certas: 1, previstas: 1.5 } }, eventos: [{ id: "a:1", em: at(-40), tipo: "antes", pre: true, escolhas: [
      { ...pick("cautelosas", "9002", "FC Porto – Estoril", at(-10), "1X", "FC Porto ou empate", 0.86, 1.17), liga: "Liga Portugal", won: true, score: "2–1" }, { ...pick("normais", "9002", "FC Porto – Estoril", at(-10), "Under 2,5", "Menos de 2,5 golos", 0.58, 1.73), liga: "Liga Portugal", won: false, score: "2–1" },
      { ...pick("normais", "9001", "Benfica – Braga", at(50), "1", "Benfica vence", 0.68, 1.47), liga: "Liga Portugal" }, { ...pick("arriscadas", "9195", "Carolina Hurricanes – Tampa Bay Lightning", at(55), "remates · 1", "Jordan Martinook faz 2 ou mais remates", 0.4, 2.52), liga: "NHL", sport: "hockey", esp: true }] }, { id: "s0", em: at(-4), tipo: "ausentes", escolhas: SPECIALS.escolhas.filter((p) => p.fora).slice(0, 1).map((p) => ({ ...p, entra: "Pepê faz 1 ou mais remates" })) }, { id: "s1", em: at(-5), tipo: "feitos", escolhas: SPECIALS.escolhas.filter((p) => p.won !== undefined) }, ...[["golo", "FC Porto", [1, 0], [0, 0], -48], ["vermelho", "Estoril", [2, 0], [0, 1], -9], ["fim", "", [2, 0], [0, 1], -2]].map(([tipo, equipa, ao, v, when], i) => ({ id: `e${i}`, em: at(when), tipo, jogo: "9002", equipa, texto: tipo, minuto: tipo === "fim" ? "Fim" : "21'", ao, casa_: { nome: "FC Porto", logo: null }, fora_: { nome: "Estoril", logo: null }, liga: "Liga Portugal", v, apostas: [{ titulo: "Mais de 1,5 golos", ...(ao[0] > 1 ? { won: true } : {}) }, { titulo: "Ambas as equipas marcam", ...(tipo === "fim" ? { won: false } : {}) }] }))], jogos: { 9002: { h: 2, a: 0, f: "in", d: "58'", v: [0, 0], g: 0, l: { cantos: [5, 3], alvo: [4, 2], remates: [9, 7] } } }, seguidos: 3, tipos: [{ tipo: "golos", total: { n: 13, certas: 7, previstas: 9.8 }, pausa: { desde: at(-90), antes: { n: 13, certas: 7, previstas: 9.8 }, teste: { n: 6, certas: 4, previstas: 4.5 } } }, { tipo: "dupla", total: { n: 6, certas: 4, previstas: 4.7 } }], apostas: [tip("9002", "FC Porto – Estoril", "Over 2,5", "Mais de 2,5 golos", 0.76, 1.32), tip("9002", "FC Porto – Estoril", "Over 3,5", "Mais de 3,5 golos", 0.54, 1.86, { alta: true, em: at(-5) }), tip("9006", "Coventry City – Chelsea", "Over 0,5", "Mais de 0,5 golos", 0.8, 1.25, { em: at(-50), won: false, score: "0–0", fim: at(-9) })] } };
  }
  if (p === "/api/dados/especiais") return { especiais: SPECIALS };
  if (p === "/api/dados/escolhas") return { escolhas: PICKS };
  if (p.includes("multi-sport/scoreboard")) return { events: (q.get("date") ?? "").replace(/-/g, "") === day(at(0)).replace(/-/g, "") ? SPORTS[q.get("slug")] ?? [] : [] };
  if (p.endsWith("/scoreboard")) { const league = p.split("/").at(-2), date = q.get("dates"); return { events: !date || date === day(at(0)).replace(/-/g, "") ? GAMES[league] ?? [] : [] }; }
  if (p.endsWith("/standings")) return STANDINGS;
  return {};
};
const PAGES = [["hoje", "Hoje"], ["jogos", "Jogos"], ["prognosticos", "Prognósticos"], ["vivo", "Ao vivo"], ["apostas", "Apostas"], ["equipas", "Equipas"], ["resultados", "Resultados"], ["multiplas", "Múltiplas"]];
const SCREENS = [["computador", { width: 1366, height: 900 }], ["janela", { width: 1040, height: 768 }], ["telemovel", { width: 390, height: 844 }], ["telemovel pequeno", { width: 360, height: 740 }]];

const server = http.createServer((req, res) => {
  let file = path.join(DIST, path.normalize(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
  res.end(fs.readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}`, shots = process.env.SHOTS, problems = [], arsenal = new Set();
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
const check = (ok, text) => { if (!ok) problems.push(text); };
for (const [screen, viewport] of SCREENS) for (const [id, title] of PAGES) {
  const context = await browser.newContext({ viewport, serviceWorkers: "block", locale: "pt-PT", timezoneId: "Europe/Lisbon", isMobile: screen.startsWith("telemovel"), hasTouch: screen.startsWith("telemovel") }), page = await context.newPage(), name = `${id}, ${screen}`;
  await context.clock.install({ time: now });
  page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
    if (route.request().resourceType() === "image") return route.abort();
    const body = answer(url);
    return route.fulfill({ status: body ? 200 : 503, json: body ?? {} });
  });
  await page.goto(`${base}/?pagina=${id}`);
  await page.locator("h1").first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForTimeout(3500);
  const seen = await page.evaluate(() => ({ h1: [...document.querySelectorAll("h1")].map((h) => h.textContent), text: document.querySelector("main")?.innerText ?? "", wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  check(seen.h1.some((h) => h?.includes(title)), `${name}: falta o título (${seen.h1.join(", ")})`);
  check(seen.wide <= 1, `${name}: sai ${seen.wide} px para fora do ecrã`);
  check(!/undefined|NaN|\[object|Algo correu mal/.test(seen.text), `${name}: texto estragado`);
  const has = (text) => check(seen.text.includes(text), `${name}: não mostra “${text}”`), hasNot = (text) => check(!seen.text.includes(text), `${name}: não devia mostrar “${text}”`);
  const main = () => page.evaluate(() => ({ text: document.querySelector("main").innerText, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  const choose = async (sport) => { await page.getByRole("group", { name: "Desporto" }).getByRole("button", { name: sport }).click({ timeout: 5000 }).catch(() => check(false, `${name}: não dá para escolher ${sport}`)); await page.waitForTimeout(500); return main(); };
  if (id === "hoje") { has("Aposta do dia"); has("Arsenal vence"); has("Em direto"); has("Terminados"); has("Para arriscar"); has("Múltipla alta 1"); hasNot("Percebi"); }
  // Hoje e Jogos mostram todos os desportos, e dá para ver só um.
  if (id === "hoje" || id === "jogos") {
    has("FC Porto"); has("Los Angeles Lakers"); has("Boston Bruins"); hasNot("100%"); has("Sem o minuto do jogo");
    if (shots) await page.screenshot({ path: path.join(shots, `todos-${id}-${screen}.png`), fullPage: true });
    const nba = await choose("Basquetebol");
    check(nba.text.includes("Los Angeles Lakers") && !nba.text.includes("Estoril"), `${name}: o filtro do basquetebol não filtra`);
    check(nba.wide <= 1, `${name}, basquetebol: sai ${nba.wide} px para fora do ecrã`);
    await choose("Todos");
  }
  if (id === "prognosticos") {
    for (const text of ["A decorrer", "Terminados", "Arsenal vence", "Benfica vence", "Mais de 2,5 golos", "Ao vivo", "Vangelis Pavlidis faz 2 ou mais remates", "Está dado como ausente", "Múltipla 1", "por decidir", "Ao vivo"]) has(text);
    if (shots) await page.screenshot({ path: path.join(shots, `escolhas-${screen}.png`), fullPage: true });
    const nba = await choose("Basquetebol");
    check(nba.text.includes("Devin Booker") && !nba.text.includes("Benfica vence"), `${name}: o filtro do basquetebol não filtra`);
    await choose("Todos");
    await page.getByLabel("Tipo de prognóstico").selectOption("vivo");
    await page.waitForTimeout(400);
    const only = await main();
    check(only.text.includes("Mais de 2,5 golos") && !only.text.includes("Benfica vence"), `${name}: o filtro ao vivo não filtra`);
    await page.getByLabel("Tipo de prognóstico").selectOption("tudo");
    await page.waitForTimeout(400);
  }
  // O código promocional está na barra, com o QR e a informação legal.
  if (id === "equipas") {
    if (screen.startsWith("telemovel")) { await page.getByRole("navigation", { name: "Navegação rápida" }).getByRole("button").last().click(); await page.waitForTimeout(500); }
    if (!screen.startsWith("telemovel")) { const nav = await page.evaluate(() => { const box = document.querySelector(".sidebar-nav"), last = box.querySelector(".nav-item:last-of-type"); return { cut: box.scrollHeight - box.clientHeight, over: last.getBoundingClientRect().bottom - document.querySelector(".promo").getBoundingClientRect().top }; }); check(nav.cut <= 1 && nav.over <= 1, `${name}: o menu fica tapado pelo código`); if (screen === "computador") check(await page.locator(".sidebar").evaluate((e) => e.scrollHeight - e.clientHeight) <= 1, `${name}: a barra não cabe no ecrã`); }
    const promo = page.locator(".promo");
    await promo.scrollIntoViewIfNeeded().catch(() => undefined);
    if (shots) await page.screenshot({ path: path.join(shots, `codigo-barra-${screen}.png`) });
    if (screen !== "janela") { const text = await promo.innerText(); check(text.includes("MARB27FB") && text.includes("+18") && text.includes("Publicidade"), `${name}: falta o código ou a informação legal`); }
    check(await promo.locator('a[href="https://www.betclic.pt/"]').count() === 1, `${name}: falta a ligação à Betclic`);
    await promo.getByRole("button", { name: screen === "janela" ? /ver o código/ : "Código QR" }).click();
    const box = page.getByRole("dialog", { name: "Código promocional da Betclic" });
    check(/1414/.test(await box.innerText()) && await box.locator(".promo-qr").isVisible(), `${name}: o quadro do código não está completo`);
    if (shots) await page.screenshot({ path: path.join(shots, `codigo-quadro-${screen}.png`) });
    check((await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1, `${name}: o quadro do código sai do ecrã`);
    await page.keyboard.press("Escape");
    check(await box.count() === 0, `${name}: o quadro do código não fecha`);
  }
  if (id === "resultados") { check(await page.getByRole("button", { name: /^Corrigir: / }).count() === 0, `${name}: quem não é administrador vê o botão de corrigir`); has("Saíram"); has("Total"); has("Jogadores e cantos"); await page.getByRole("tab", { name: "Estatísticas" }).click(); await page.waitForTimeout(500); { const { text } = await main(); check(text.includes("Quanto acertámos") && text.includes("Cantos, equipas"), `${name}: faltam as estatísticas`); } if (shots) await page.screenshot({ path: path.join(shots, `numeros-${screen}.png`), fullPage: true }); await page.getByRole("tab", { name: "Dia a dia" }).click(); await page.waitForTimeout(500); await page.getByRole("button", { name: "Por desporto" }).click(); await page.waitForTimeout(300); check((await main()).text.includes("múltiplas juntam desportos"), `${name}: falta a contagem por desporto`); if (shots) await page.screenshot({ path: path.join(shots, `desporto-${screen}.png`) }); check(await page.locator(".tabela-contagem table").evaluate((t) => t.scrollWidth <= t.parentElement.clientWidth), `${name}: a tabela da contagem não cabe`); }
  if (id === "multiplas") { has("Múltipla 1"); has("4 em 9"); hasNot("Múltipla alta"); await page.getByRole("tab", { name: /^Altas/ }).click(); await page.waitForTimeout(300); const high = await main(); check(high.text.includes("Múltipla alta 1") && high.wide <= 1, `${name}: faltam as múltiplas altas`); }
  if (id === "vivo") { has("jogos a decorrer"); has("FC Porto"); has("Los Angeles Lakers"); check((await page.locator("main").textContent()).includes("Boston Bruins"), `${name}: falta o hóquei`); has("Stade Toulousain"); hasNot("\n1'\n"); has("Mais de 2,5 golos"); has("Onde acertamos"); has("Cartão vermelho"); has("Fim do jogo"); has("Jogadores e cantos: 1 certa em 2"); has("Múltipla grande 1"); has("Em teste: 4 certas em 6"); has("Hoje há jogo grande"); check(!(await page.getByLabel("Mensagem para a app e para o Telegram").count()), `${name}: uma conta normal não pode ver a caixa de escrita`); has("Múltipla 2 errada"); has("Múltipla 1"); has("0 em 1");
    const pre = page.locator(".vivo-pre");
    check(await pre.count() === 1 && (await pre.innerText()).includes("Pré live") && await pre.locator("section").count() === 3 && await pre.locator("li button").count() === 2, `${name}: os prognósticos pré live não aparecem na conversa`);
    if (shots) await pre.screenshot({ path: path.join(shots, `pre-${screen}.png`) });
    if (shots) await page.locator(".conversa-janela").screenshot({ path: path.join(shots, `conversa-${screen}.png`) });
    await page.getByLabel("Odd mínima").selectOption("1.65");
    await page.waitForTimeout(400);
    const chosen = await page.locator(".conversa-mensagens").innerText();
    check(await page.locator(".mensagem-cancelar").count() === 0, `${name}: quem não é administrador vê o botão de cancelar`);
    check(chosen.includes("Mais de 3,5 golos") && !chosen.includes("Mais de 2,5 golos"), `${name}: a odd mínima não filtra a conversa`);
  }
  if (id === "equipas") { has("época 2026-27"); has("Descida"); hasNot("Portuguese"); }
  // A mesma aposta tem de ter a mesma percentagem em todas as páginas.
  if (id === "hoje" || id === "prognosticos") for (const [, chance] of seen.text.matchAll(/(\d+)%\s+Arsenal vence(?! e)/g)) { arsenal.add(chance); }
  if (shots) await page.screenshot({ path: path.join(shots, `${id}-${screen}.png`), fullPage: true });
  if (id === "jogos") {
    const open = page.locator(".coupon.is-pre").first();
    await open.locator(".coupon-more").click({ timeout: 5000 }).catch(() => check(false, `${name}: não há jogos por começar`));
    await open.getByRole("button", { name: "Análise completa" }).click({ timeout: 5000 }).catch(() => undefined);
    await page.getByRole("dialog").waitFor({ timeout: 10_000 }).catch(() => check(false, `${name}: a análise não abre`));
    await page.waitForTimeout(1200);
    const modal = await page.getByRole("dialog").innerText().catch(() => "");
    check(!/Dixon|ρ|Quartos/.test(modal), `${name}: a análise mostra termos técnicos`);
    if (shots) await page.screenshot({ path: path.join(shots, `analise-${screen}.png`) });
  }
  if (shots && (id === "hoje" || id === "prognosticos")) {
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(shots, `escuro-${id}-${screen}.png`) });
  }
  if (id === "vivo") {
    // A mesma página com a conta de administrador.
    const boss = await context.newPage(), sent = [];
    const results = [], cancelled = [];
    await boss.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
      if (route.request().resourceType() === "image") return route.abort();
      if (url.pathname === "/api/conversa" && route.request().method() === "POST") { const body = route.request().postDataJSON(); sent.push(body); return route.fulfill({ json: { mensagem: { id: body.id, em: at(1), texto: body.texto }, telegram: 2 } }); }
      if (url.pathname === "/api/conversa" && route.request().method() === "DELETE") { cancelled.push(url.searchParams.get("linha")); return route.fulfill({ json: { telegram: 1, falhou: 0 } }); }
      if (url.pathname === "/api/resultados") { results.push(route.request().postDataJSON()); return route.fulfill({ json: { resultado: {} } }); }
      const body = answer(url);
      if (url.pathname === "/api/dados/escolhas-modalidades") return route.fulfill({ json: { escolhas: { em: at(0), desde: at(-9000), escolhas: [pick("cautelosas", "as-volleyball-1", "Warnemunde – VCO Berlin", at(-300), "Pontos", "Warnemunde faz 78 ou mais pontos", 0.91, 1.1, { sport: "volleyball", selection: "Warnemunde", liga: "Alemanha" })] } } });
      return route.fulfill({ status: body ? 200 : 503, json: body && url.pathname.startsWith("/api/auth") ? { ...body, role: "admin" } : body ?? {} });
    });
    await boss.goto(`${base}/?pagina=vivo`);
    const field = boss.getByLabel("Mensagem para a app e para o Telegram");
    if (shots) { await field.waitFor({ timeout: 15_000 }).catch(() => undefined); await boss.waitForTimeout(800); await boss.screenshot({ path: path.join(shots, `dono-antes-${screen}.png`) }); }
    await field.fill("Esta noite há clássico.", { timeout: 15_000 }).catch(() => check(false, `${name}: o administrador não consegue escrever`));
    await boss.getByRole("button", { name: "Enviar mensagem" }).click({ timeout: 5000 }).catch(() => undefined);
    await boss.waitForTimeout(900);
    const text = await boss.locator("main").innerText();
    check(sent.length === 1 && text.includes("Esta noite há clássico.") && text.includes("em 2 conversas do Telegram"), `${name}: a mensagem do administrador não aparece`);
    check(await field.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; }), `${name}: a caixa de escrita está tapada`);
    if (shots) await boss.screenshot({ path: path.join(shots, `dono-${screen}.png`) });
    // Cancelar uma linha pede confirmação e só depois sai.
    const cancels = boss.locator("button.mensagem-cancelar"), many = await cancels.count();
    await cancels.last().click({ timeout: 5000 }).catch(() => undefined);
    check(many > 0 && cancelled.length === 0, `${name}: falta o botão de cancelar ou não pede confirmação`);
    if (shots) await boss.screenshot({ path: path.join(shots, `cancelar-${screen}.png`) });
    await boss.getByRole("button", { name: "Cancelar mensagem" }).click({ timeout: 5000 }).catch(() => undefined);
    await boss.waitForTimeout(600);
    check(cancelled.length === 1 && await cancels.count() < many, `${name}: a mensagem cancelada não sai`);
    await boss.goto(`${base}/?pagina=resultados`);
    const missing = boss.locator(".em-falta");
    await missing.waitFor({ timeout: 15_000 }).catch(() => check(false, `${name}: faltam os resultados por pôr`));
    await missing.getByRole("button", { name: "Certa", exact: true }).first().click({ timeout: 5000 }).catch(() => undefined);
    await missing.getByLabel("Resultado do jogo, se souberes").fill("3-0", { timeout: 5000 }).catch(() => undefined);
    if (shots) await missing.screenshot({ path: path.join(shots, `falta-${screen}.png`) }).catch(() => undefined);
    await missing.getByRole("button", { name: "Guardar" }).click({ timeout: 5000 }).catch(() => undefined);
    await boss.waitForTimeout(500);
    check(results.length === 1 && results[0].won === true && results[0].score === "3-0" && results[0].chave === "as-volleyball-1|Warnemunde faz 78 ou mais pontos", `${name}: o administrador não consegue pôr um resultado`);
    // Corrigir um resultado que já se conhecia.
    const fix = boss.getByRole("button", { name: /^Corrigir: / }).first();
    if (await fix.count()) {
      await fix.click();
      const box = boss.locator(".corrigir").first();
      await box.getByRole("button", { name: "Errada" }).click();
      if (shots) await boss.locator(".apostas-dia").screenshot({ path: path.join(shots, `corrigir-aberto-${screen}.png`) }).catch(() => undefined);
      await box.getByRole("button", { name: "Guardar" }).click();
      await box.getByText("Guardado.").waitFor({ timeout: 5_000 }).catch(() => check(false, `${name}: a correção não ficou guardada`));
      if (shots) await boss.locator(".day-results li", { has: boss.locator(".corrigir small") }).first().screenshot({ path: path.join(shots, `corrigir-${screen}.png`) }).catch(() => undefined);
      check(results.length === 2 && results[1].corrige === true && results[1].won === false, `${name}: o administrador não consegue corrigir um resultado`);
      check(await boss.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: a correção sai do ecrã`);
    } else check(false, `${name}: falta o botão de corrigir`);
  }
  await context.close();
}
// Cópia antiga: o ficheiro principal já não existe. A app tem de se recuperar sozinha.
{
  const context = await browser.newContext({ serviceWorkers: "block" }), page = await context.newPage();
  let opened = 0;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === "/") opened += 1;
    if (opened === 1 && /\/assets\/index-[^/]+\.js$/.test(url.pathname)) return route.fulfill({ status: 404, body: "" });
    return url.pathname.startsWith("/api/") ? route.fulfill({ status: 503, json: {} }) : route.continue();
  });
  await page.goto(`${base}/`);
  await page.waitForFunction(() => !/A iniciar/.test(document.getElementById("root")?.textContent ?? "A iniciar"), null, { timeout: 12_000 }).catch(() => undefined);
  check(opened === 2 && !(await page.locator("#root").innerText()).includes("A iniciar"), `uma cópia antiga da app fica presa no arranque (${opened} aberturas)`);
  await context.close();
}
check(arsenal.size === 1, `a mesma aposta aparece com percentagens diferentes: ${[...arsenal].join(", ")}`);
await browser.close();
server.close();
if (problems.length) { console.error(`Páginas com problemas:\n- ${problems.join("\n- ")}`); process.exit(1); }
console.log(`Páginas: ${PAGES.length} abertas em ${SCREENS.length} tamanhos, sem erros.`);
