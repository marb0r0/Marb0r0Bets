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
  pick("normais", "9002", "FC Porto – Estoril", at(-70), "1", "FC Porto vence", 0.75, 1.34),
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
/** Dias anteriores já contados: servem para a semana, o mês e o desde o início. */
const COUNTS = { em: at(-20), regra: 2, dias: Object.fromEntries([[1, 30, 21, 8, 20.4], [2, 24, 15, 9, 16.1], [3, 41, 29, 12, 27.3], [9, 18, 12, 6, 12.2]].map(([back, out, won, lost, wanted]) => [day(at(-1440 * back)), { f: [out, won, lost, wanted], d: { football: [out, won, lost, wanted] }, x: [3, 2, 1, 1.9] }])) };
const answer = (url) => {
  const { pathname: p, searchParams: q } = url;
  if (p === "/api/auth/session") return { authenticated: true, role: "user", configured: true };
  if (p === "/api/conversa") {
    const tip = (matchId, match, market, title, probability, odds, more = {}) => { const [casa, fora] = match.split(" – "); return { day: day(at(0)), tier: odds > 1.6 ? "arriscadas" : "normais", matchId, match, kickoff: at(-60), market, title, probability, odds, vivo: true, em: at(-12), minuto: "HT", ao: [1, 0], liga: "Liga Portugal", casa_: { nome: casa, logo: null }, fora_: { nome: fora, logo: null }, porque: "Esperamos mais 1,5 golos até ao fim.", ...more }; };
    const leg = (n, match, title, probability, more = {}) => ({ matchId: `77${n}`, match, kickoff: today(at(n * 60)), market: "Over 1,5", title, probability, ...more }), multi = (n, pernas, more = {}) => ({ id: `${day(at(0))}|${n}`, day: day(at(0)), em: at(-30), pernas, ...more });
    const multiplas = [multi(1, [leg(1, "Benfica – Braga", "Mais de 1,5 golos", 0.84), leg(2, "Utah Jazz – Sacramento Kings", "Utah Jazz marca 106 ou mais pontos", 0.72, { sport: "basketball" })]), multi(2, [leg(-2, "Santa Clara – Estrela", "Santa Clara ou empate", 0.8, { won: true, score: "4–0" }), leg(-1, "Coventry City – Chelsea", "Coventry City marca pelo menos 1 golo", 0.75, { won: false, score: "0–3" }), leg(1, "FC Porto – Estoril", "FC Porto vence", 0.73, { ao: [2, 0], minuto: "58'" })], { won: false, fim: at(-10) }), { ...multi(1, Array.from({ length: 10 }, (_, i) => leg(i + 1, "Crystal Palace – Nottingham Forest", "Mais de 1,5 golos", 0.9, { matchId: `88${i}` }))), id: `${day(at(0))}|G1` }, { ...multi(1, [leg(2, "Benfica – Braga", "Benfica vence", 0.69), leg(3, "Crystal Palace – Arsenal", "Arsenal vence", 0.71), leg(4, "Utah Jazz – Sacramento Kings", "Utah Jazz vence", 0.62, { sport: "basketball" }), leg(5, "Lille – Lens", "Lille marca 2 ou mais golos", 0.61)]), id: `${day(at(0))}|A1` }];
    return { conversa: { em: at(0), mensagens: [{ id: "msg-1", em: at(-7), texto: "Boa noite!\nHoje há jogo grande às 20:15." }], multiplas, multiplasConta: { n: 9, certas: 4, previstas: 4.2, desde: day(at(-9000)), grandes: { n: 3, certas: 1, previstas: 1.5 } }, eventos: [{ id: "a:1", em: at(-40), tipo: "antes", pre: true, escolhas: [
      { ...pick("cautelosas", "9002", "FC Porto – Estoril", at(-10), "1X", "FC Porto ou empate", 0.86, 1.17), liga: "Liga Portugal", won: true, score: "2–1" }, { ...pick("normais", "9002", "FC Porto – Estoril", at(-10), "Under 2,5", "Menos de 2,5 golos", 0.58, 1.73), liga: "Liga Portugal", won: false, score: "2–1" },
      { ...pick("normais", "9001", "Benfica – Braga", at(50), "1", "Benfica vence", 0.68, 1.47), liga: "Liga Portugal" }, { ...pick("arriscadas", "9195", "Carolina Hurricanes – Tampa Bay Lightning", at(55), "remates · 1", "Jordan Martinook faz 2 ou mais remates", 0.4, 2.52), liga: "NHL", sport: "hockey", esp: true }] }, { id: "s0", em: at(-4), tipo: "ausentes", escolhas: SPECIALS.escolhas.filter((p) => p.fora).slice(0, 1).map((p) => ({ ...p, entra: "Pepê faz 1 ou mais remates" })) }, { id: "s1", em: at(-5), tipo: "feitos", escolhas: SPECIALS.escolhas.filter((p) => p.won !== undefined) }, ...[["golo", "FC Porto", [1, 0], [0, 0], -48], ["vermelho", "Estoril", [2, 0], [0, 1], -9], ["fim", "", [2, 0], [0, 1], -2]].map(([tipo, equipa, ao, v, when], i) => ({ id: `e${i}`, em: at(when), tipo, jogo: "9002", equipa, texto: tipo, minuto: tipo === "fim" ? "Fim" : "21'", ao, casa_: { nome: "FC Porto", logo: null }, fora_: { nome: "Estoril", logo: null }, liga: "Liga Portugal", v, apostas: [{ titulo: "Mais de 1,5 golos", ...(ao[0] > 1 ? { won: true } : {}) }, { titulo: "Ambas as equipas marcam", ...(tipo === "fim" ? { won: false } : {}) }] }))], jogos: { 9002: { h: 2, a: 0, f: "in", d: "58'", v: [0, 0], g: 0, l: { cantos: [5, 3], alvo: [4, 2], remates: [9, 7] } } }, seguidos: 3, tipos: [{ tipo: "golos", total: { n: 13, certas: 7, previstas: 9.8 }, pausa: { desde: at(-90), antes: { n: 13, certas: 7, previstas: 9.8 }, teste: { n: 6, certas: 4, previstas: 4.5 } } }, ...[["dupla", 6, 4], ["poucos", 5, 4], ["vence", 4, 3], ["ambas", 3, 2], ["jogadores", 21, 15], ["tennis", 2, 1]].map(([tipo, n, certas]) => ({ tipo, total: { n, certas, previstas: n * 0.7 } }))], apostas: [tip("9002", "FC Porto – Estoril", "Over 2,5", "Mais de 2,5 golos", 0.76, 1.32), tip("9002", "FC Porto – Estoril", "Over 3,5", "Mais de 3,5 golos", 0.54, 1.86, { alta: true, em: at(-5) }), tip("9006", "Coventry City – Chelsea", "Over 0,5", "Mais de 0,5 golos", 0.8, 1.25, { em: at(-50), won: false, score: "0–0", fim: at(-9) })] } };
  }
  if (p === "/api/duvidas") return q.get("novas") ? { novas: false } : { fio: { estado: "respondida" }, mensagens: [{ id: "a", de: "pessoa", texto: "O resultado do Benfica está mal.", em: Date.parse(at(-1500)) }, { id: "b", de: "admin", texto: "Já corrigi. Obrigado por avisares.", em: Date.parse(at(-30)) }] };
  if (p === "/api/dados/especiais") return { especiais: SPECIALS };
  if (p === "/api/dados/escolhas") return { escolhas: PICKS };
  if (p === "/api/dados/contagem") return { contagem: COUNTS };
  if (p === "/api/dados/multiplas") { const old = (back, n, match, title, won) => ({ id: `${day(at(-1440 * back))}|${n}`, day: day(at(-1440 * back)), em: at(-1440 * back), won, fim: at(-1440 * back + 60), pernas: [["a", match, title], ["b", "Lille – Nice", "Lille vence"]].map(([id, m, titulo]) => ({ matchId: `${back}${n}${id}`, match: m, kickoff: at(-1440 * back), market: "1", title: titulo, probability: 0.8, won, score: "1–0" })) }); return { multiplas: { em: at(0), desde: at(-9000), lista: [old(2, 1, "Atlético Madrid – Sevilha", "Atlético Madrid vence", true), old(2, "A1", "Roma – Lazio", "Roma vence", false), old(3, 1, "Ajax – PSV", "Ajax vence", true)] } }; }
  if (p.includes("multi-sport/scoreboard")) return { events: (q.get("date") ?? "").replace(/-/g, "") === day(at(0)).replace(/-/g, "") ? SPORTS[q.get("slug")] ?? [] : [] };
  if (p.endsWith("/scoreboard")) { const league = p.split("/").at(-2), date = q.get("dates"); return { events: !date || date === day(at(0)).replace(/-/g, "") ? GAMES[league] ?? [] : [] }; }
  if (p.endsWith("/standings")) return STANDINGS;
  return {};
};
const PAGES = [["hoje", "Hoje"], ["jogos", "Jogos"], ["prognosticos", "Prognósticos"], ["vivo", "Ao vivo"], ["apostas", "Apostas"], ["equipas", "Equipas"], ["resultados", "Resultados"], ["multiplas", "Múltiplas"], ["duvidas", "Dúvidas"]];
// Os dois extremos dos telemóveis: o que cabe nos dois cabe nos do meio.
const SCREENS = [["computador", { width: 1366, height: 900 }], ["janela", { width: 1040, height: 768 }], ["telemovel", { width: 436, height: 900 }], ["telemovel pequeno", { width: 320, height: 640 }]];

const server = http.createServer((req, res) => {
  let file = path.join(DIST, path.normalize(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
  res.end(fs.readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}`, shots = process.env.SHOTS, problems = [], arsenal = new Set(), totals = new Map(), liveTotals = new Set(), preTotals = new Set();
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
    for (const text of ["A decorrer", "Terminados", "Arsenal vence", "Benfica vence", "Vangelis Pavlidis faz 2 ou mais remates", "Está dado como ausente", "Múltipla 1", "por decidir"]) has(text);
    // A aposta ao vivo entra sozinha no cartão do jogo, à frente, e não mexe na conta da página.
    const card = page.getByRole("article", { name: "FC Porto – Estoril" }).first(), first = await card.locator(".prog-aposta").first().innerText().catch(() => "");
    check(/Ao vivo/.test(first) && /Mais de \d,5 golos/.test(first), `${name}: a aposta ao vivo não está no cartão do jogo (${first.slice(0, 60)})`); has("o acerto ao vivo está em Ao vivo");
    if (shots) await page.screenshot({ path: path.join(shots, `escolhas-${screen}.png`), fullPage: true });
    const nba = await choose("Basquetebol");
    check(nba.text.includes("Devin Booker") && !nba.text.includes("Benfica vence"), `${name}: o filtro do basquetebol não filtra`);
    await choose("Todos");
    await page.getByLabel("Tipo de prognóstico").selectOption("especial");
    await page.waitForTimeout(400);
    const only = await main();
    check(only.text.includes("Vangelis Pavlidis") && !only.text.includes("Benfica vence"), `${name}: o filtro dos jogadores não filtra`);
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
  if (id === "resultados") { check(await page.getByRole("button", { name: /^Corrigir: / }).count() === 0, `${name}: quem não é administrador vê o botão de corrigir`); has("Saíram"); has("De onde vêm"); has("Jogadores e cantos"); has("Porque falharam 2 apostas simples");
    // As linhas da tabela têm de somar o que está no painel, por tipo e por desporto.
    const adds = async (view) => { await page.getByRole("button", { name: view }).click(); await page.waitForTimeout(300); const { head, rows, fits } = await page.evaluate(() => ({ head: [...document.querySelectorAll(".tip-counter dd")].map((e) => Number(e.textContent)), rows: [...document.querySelectorAll(".tabela-contagem tbody tr")].map((r) => [...r.querySelectorAll("td")].slice(0, 4).map((e) => Number(e.textContent))), fits: (() => { const t = document.querySelector(".tabela-contagem table"); return t.scrollWidth <= t.parentElement.clientWidth; })() })); check(head.length === 4 && head.every((n, i) => n === rows.reduce((s, r) => s + r[i], 0)), `${name}: ${view} não soma o total`); check(fits, `${name}: a tabela da contagem não cabe`); };
    const spans = page.getByRole("group", { name: "Período" });
    for (const span of ["Semana", "Mês", "Ano", "Sempre", "Dia"]) { await spans.getByRole("button", { name: span }).click(); await adds("Por desporto"); await adds("Por tipo"); if (shots && span !== "Dia") await page.screenshot({ path: path.join(shots, `contagem-${span}-${screen}.png`), fullPage: true }); }
    check(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${name}: a contagem sai do ecrã`); await page.getByRole("tab", { name: "Estatísticas" }).click(); await page.waitForTimeout(500); { const { text } = await main(); check(text.includes("Quanto acertámos") && text.includes("Cantos, equipas"), `${name}: faltam as estatísticas`); } if (shots) await page.screenshot({ path: path.join(shots, `numeros-${screen}.png`), fullPage: true }); check(await page.locator(".date-switcher").count() === 0, `${name}: as estatísticas não dependem do dia`); await page.getByRole("tab", { name: "Contagem" }).click(); await page.waitForTimeout(500); }
  // O lucro está no topo de todas as páginas, diz a que odd foi feito e abre a conta.
  {
    if (await page.locator(".sidebar.open").count()) { await page.locator(".sidebar .mobile-close").click(); await page.waitForTimeout(400); }
    const pill = page.locator(".lucro-topo > button"); await pill.waitFor({ timeout: 10_000 }).catch(() => undefined);
    check(/^(Lucro|Perda) de todas as apostas: [+−]?\d+,\d%, à odd mínima/.test(await pill.getAttribute("aria-label").catch(() => "") ?? ""), `${name}: falta o lucro no topo`);
    const order = await page.evaluate(() => { const x = (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect())[0]; const find = x(".global-search-trigger, .mobile-search-trigger"), own = x(".lucro-topo"), slip = x(".slip-trigger"); return find.right <= own.left + 1 && own.right <= slip.left + 1 && slip.right <= innerWidth && [...document.querySelectorAll(".topbar button")].filter((e) => e.offsetParent).every((e) => e.getBoundingClientRect().right <= innerWidth); });
    check(order, `${name}: o lucro devia ficar entre a procura e o boletim`);
    await pill.click(); const text = await page.locator("#lucro-quadro").innerText().catch(() => ""), fits = await page.locator("#lucro-quadro").evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }).catch(() => false);
    check(fits && ["Desde o início", "Resultado acumulado", "Múltiplas", "preço real de uma casa", "não garante"].every((s) => text.includes(s)), `${name}: a conta do lucro não abre completa`);
    if (screen.startsWith("telemovel")) check(await page.evaluate(() => document.querySelector(".lucro-quadro").getBoundingClientRect().bottom <= document.querySelector('nav[aria-label="Navegação rápida"]').getBoundingClientRect().top + 1), `${name}: o menu tapa o fim do quadro do lucro`);
    if (id === "hoje") { await page.getByRole("button", { name: "Por desporto" }).click(); await page.waitForTimeout(200); const own = await page.locator(".lucro-quadro").innerText(); check(own.includes("Futebol") && own.includes("Múltiplas, vários desportos"), `${name}: falta o lucro por desporto`); if (shots) await page.screenshot({ path: path.join(shots, `lucro-desporto-${screen}.png`) }); await page.getByRole("button", { name: "Por tipo" }).click(); }
    if (shots && id === "hoje") await page.screenshot({ path: path.join(shots, `lucro-${screen}.png`) });
    await page.keyboard.press("Escape"); check(await page.locator("#lucro-quadro").count() === 0, `${name}: a conta do lucro não fecha`);
    const bar = await page.evaluate(() => { const r = document.querySelector(".ticker").getBoundingClientRect(), last = [...document.querySelectorAll(".ticker > *")].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect()); return { left: last[0].left - r.left, right: r.right - last.at(-1).right, end: innerWidth - r.right }; });
    check(bar.left <= 20 && bar.right <= 20 && bar.end <= 20, `${name}: a barra dos jogos não vai de ponta a ponta (${JSON.stringify(bar)})`);
  }
  if (id === "multiplas") {
    has("Múltipla 1"); has("Múltipla alta 1"); has("Múltipla grande 1"); hasNot("Atlético de Madrid"); check((await page.getByRole("tab").count()) === 0, `${name}: as múltiplas deviam estar todas juntas`);
    await page.getByLabel("Tipo de múltipla").selectOption("altas"); await page.waitForTimeout(200); const high = await main(); check(high.text.includes("Múltipla alta 1") && !high.text.includes("Múltipla grande 1") && high.wide <= 1, `${name}: o filtro das altas não filtra`);
    await page.getByRole("button", { name: "Limpar filtros" }).click(); await page.getByRole("button", { name: "Todos os dias" }).click(); await page.waitForTimeout(300); if (shots) await page.screenshot({ path: path.join(shots, `multiplas-todas-${screen}.png`), fullPage: true });
    await page.getByLabel("Procurar nas múltiplas").fill("atletico de madrid"); await page.waitForTimeout(300); const found = await main(); check(found.text.includes("1 múltipla") && found.text.includes("1 certa em 1") && found.wide <= 1, `${name}: a procura nas múltiplas não encontra`);
    await page.getByRole("button", { name: "Limpar filtros" }).click(); await page.getByRole("button", { name: "Dia anterior" }).click(); await page.getByRole("button", { name: "Dia anterior" }).click(); await page.waitForTimeout(300); const past = await main(); check(past.text.includes("2 múltiplas") && past.text.includes("Atlético de Madrid") && !past.text.includes("Ajax"), `${name}: o dia escolhido não filtra as múltiplas`);
  }
  // Na primeira visita pergunta como se quer ver; a escolha fica guardada e troca-se no topo.
  if (id === "vivo") {
    has("Como queres ver as apostas ao vivo?"); hasNot("Mais de 3,5 golos\nFC Porto – Estoril\n14");
    if (shots) await page.screenshot({ path: path.join(shots, `pergunta-${screen}.png`) });
    await page.getByRole("button", { name: /^Tabela/ }).click(); await page.waitForTimeout(400);
    // A lista dos tipos começa curta, do que tem mais apostas para o que tem menos, e fica à vista com a tabela aberta.
    const types = () => page.evaluate(() => { const box = document.querySelector(".lado-tipos"), rows = [...box.querySelectorAll(".conversa-tipos > li")].filter((e) => e.offsetParent); return { n: rows.length, first: rows[0].textContent, above: box.getBoundingClientRect().top <= document.querySelector(".conversa-janela").getBoundingClientRect().top + 4, wide: innerWidth > 1100 }; });
    const short = await types(); check(short.n === (short.wide ? 4 : 3) && /(13|15) em 21/.test(short.first) && /\d%/.test(short.first) && short.above, `${name}: a lista "Onde acertamos" devia começar curta e no topo (${JSON.stringify(short)})`);
    await page.getByRole("button", { name: /^Ver os 4 tipos/ }).click({ timeout: 3000 }).catch(() => check(short.wide, `${name}: falta abrir a lista`)); check((await types()).n === 4, `${name}: a lista dos tipos não abre toda`);
    await page.getByRole("button", { name: "Mostrar menos" }).click({ timeout: 1000 }).catch(() => undefined);
    const table = await main(), cells = await page.locator(".vivo-tabela tbody tr").count();
    check(cells === 3 && table.text.includes("Por decidir") && table.text.includes("Errada") && table.text.includes("0 certas em 1") && table.wide <= 1, `${name}: a tabela ao vivo não está certa (${cells} linhas, ${table.wide} px)`);
    check(!table.text.includes("Múltipla"), `${name}: a tabela e as contas ao vivo só podem ter apostas ao vivo`);
    const [won, lost, open] = await page.evaluate(() => [".is-ganha", ".is-perdida", ".is-aberta"].map((c) => document.querySelectorAll(`.vivo-tabela tr${c}`).length));
    liveTotals.add(`${won} certas, ${lost} erradas, ${won + lost + open} no total`);
    if (shots) await page.screenshot({ path: path.join(shots, `tabela-vivo-${screen}.png`), fullPage: true });
    await page.goto(`${base}/?pagina=vivo`); await page.locator(".vivo-tabela tbody tr").first().waitFor({ timeout: 15_000 }).catch(() => check(false, `${name}: a vista escolhida não ficou guardada`));
    await page.getByRole("button", { name: "Conversa", exact: true }).click({ timeout: 8000 }).catch(() => check(false, `${name}: não dá para voltar à conversa`)); await page.waitForTimeout(900);
    seen.text = (await main()).text;
  }
  if (id === "vivo") { has("jogos a decorrer"); has("FC Porto"); has("Los Angeles Lakers"); check((await page.locator("main").textContent()).includes("Boston Bruins"), `${name}: falta o hóquei`); has("Stade Toulousain"); hasNot("\n1'\n"); has("Mais de 2,5 golos"); has("Onde acertamos"); has("Cartão vermelho"); has("Fim do jogo"); has("Jogadores e cantos: 1 certa em 2"); has("Múltipla grande 1"); has("Em pausa: mais golos"); await page.locator(".lado-tipos summary").filter({ hasText: "Golos" }).click(); check((await main()).text.includes("Em teste: 4 certas em 6"), `${name}: o grupo dos golos não abre`); has("Hoje há jogo grande"); check(!(await page.getByLabel("Mensagem para a app e para o Telegram").count()), `${name}: uma conta normal não pode ver a caixa de escrita`); has("Múltipla 2 errada"); has("Múltipla 1"); has("0 em 1");
    const pre = page.locator(".vivo-pre");
    check(await pre.count() === 1 && (await pre.innerText()).includes("Pré live") && await pre.locator("section").count() === 3 && await pre.locator("li button").count() === 2, `${name}: os prognósticos pré live não aparecem na conversa`);
    if (shots) await pre.screenshot({ path: path.join(shots, `pre-${screen}.png`) });
    if (shots) await page.locator(".conversa-janela").screenshot({ path: path.join(shots, `conversa-${screen}.png`) });
    await page.getByLabel("Odd mínima", { exact: true }).selectOption("1.65");
    await page.waitForTimeout(400);
    const chosen = await page.locator(".conversa-mensagens").innerText();
    check(await page.locator(".mensagem-cancelar").count() === 0, `${name}: quem não é administrador vê o botão de cancelar`);
    check(chosen.includes("Mais de 3,5 golos") && !chosen.includes("Mais de 2,5 golos"), `${name}: a odd mínima não filtra a conversa`);
  }
  // Resultados tem tudo. Hoje mostra o mesmo total, Prognósticos só o de antes do jogo e Ao vivo só o dele.
  if (["hoje", "prognosticos", "resultados"].includes(id)) {
    const text = ([won, lost, out]) => `${won} certas, ${lost} erradas, ${out} no total`;
    const [all, live] = await page.evaluate(() => { const facts = Object.fromEntries([...document.querySelectorAll(".tip-counter dl > div, .painel-dia dl > div")].map((d) => [d.querySelector("dt").textContent, Number(d.querySelector("dd").textContent)])), ring = /(\d+) certas em (\d+)/.exec(document.querySelector(".painel-anel")?.getAttribute("aria-label") ?? ""), row = [...document.querySelectorAll(".tabela-contagem tbody tr")].find((r) => r.querySelector("th").textContent === "Ao vivo"), n = row ? [...row.querySelectorAll("td")].map((e) => Number(e.textContent)) : []; return [ring ? [Number(ring[1]), Number(ring[2]) - Number(ring[1]), facts["prognósticos"] ?? facts.apostas] : [facts.Certas, facts.Erradas, facts["Saíram"]], [n[1], n[2], n[0]]]; });
    if (id === "prognosticos") preTotals.add(text(all)); else totals.set(text(all), name);
    if (id === "resultados") { liveTotals.add(text(live)); preTotals.add(text(all.map((v, i) => v - live[i]))); }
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
      if (url.pathname === "/api/dados/escolhas-modalidades") return route.fulfill({ json: { escolhas: { em: at(0), desde: at(-9000), escolhas: [pick("cautelosas", "as-volleyball-1", "Warnemunde – VCO Berlin", at(-300), "Pontos", "Warnemunde faz 78 ou mais pontos", 0.91, 1.1, { sport: "volleyball", selection: "Warnemunde", liga: "Alemanha" }), pick("normais", "b-77", "Ovarense – Esgueira", at(-400), "Vencedor · Ovarense", "Ovarense vence", 0.7, 1.43, { sport: "basketball", selection: "Ovarense", liga: "Liga Betclic" }), pick("normais", "b-77", "Ovarense – Esgueira", at(-400), "Mais de 160,5", "Mais de 160,5 pontos", 0.6, 1.67, { sport: "basketball", selection: "Mais de 160,5 pontos", liga: "Liga Betclic" })] } } });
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
    // Com o resultado do jogo fecham-se de uma vez as apostas que dependem dele.
    await missing.getByLabel("Resultado final: Ovarense – Esgueira").fill("88-80", { timeout: 5000 }).catch(() => check(false, `${name}: falta a caixa do resultado do jogo`));
    if (shots) await missing.screenshot({ path: path.join(shots, `falta-jogo-${screen}.png`) }).catch(() => undefined);
    await missing.locator("form").getByRole("button", { name: "Guardar" }).click({ timeout: 5000 }).catch(() => undefined);
    await boss.waitForTimeout(700);
    check(results.length === 2 && results.every((r) => r.won === true && r.score === "88-80"), `${name}: o resultado do jogo não fecha as apostas todas`);
    results.length = 0;
    await missing.getByRole("button", { name: "Certa", exact: true }).first().click({ timeout: 5000 }).catch(() => undefined);
    await missing.getByLabel("Resultado do jogo, se souberes").fill("3-0", { timeout: 5000 }).catch(() => undefined);
    if (shots) await missing.screenshot({ path: path.join(shots, `falta-${screen}.png`) }).catch(() => undefined);
    await missing.getByRole("button", { name: "Guardar" }).click({ timeout: 5000 }).catch(() => undefined);
    await boss.waitForTimeout(500);
    check(results.length === 1 && results[0].won === true && results[0].score === "3-0" && results[0].chave === "as-volleyball-1|Warnemunde faz 78 ou mais pontos", `${name}: o administrador não consegue pôr um resultado`);
    // Corrigir um resultado que já se conhecia.
    await boss.getByRole("button", { name: /^Mostrar todas as/ }).click({ timeout: 3000 }).catch(() => undefined);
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
// Dúvidas, em cada tamanho: o assistente responde mesmo sem servidor, passa ao administrador, e este responde e ensina.
for (const [screen, viewport] of SCREENS) for (const role of ["user", "admin"]) {
  const name = `dúvidas, ${role}, ${screen}`, context = await browser.newContext({ viewport, serviceWorkers: "block", locale: "pt-PT", timezoneId: "Europe/Lisbon" }), page = await context.newPage(), sent = [];
  await context.clock.install({ time: now }); page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  const fio = { id: "c-conta-rita", nome: "rita_com_um_nome_27", estado: "aberta", novoAdmin: true, ultima: "O resultado do jogo Benfica – Braga está errado, ficou 2–1", em: Date.parse(at(-12)) };
  await page.route("**/*", (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
    if (request.resourceType() === "image") return route.abort();
    if (url.pathname === "/api/auth/session") return route.fulfill({ json: { authenticated: true, role } });
    if (url.pathname === "/api/dados/agentes") return route.fulfill({ json: { agentes: { em: at(-20), grupos: [] } } });
    if (url.pathname === "/api/duvidas") {
      if (request.method() === "POST") { const b = request.postDataJSON(); sent.push(b); return b.acao === "perguntar" ? route.fulfill({ status: 503, json: {} }) : route.fulfill({ json: { ok: true } }); }
      if (url.searchParams.get("novas")) return route.fulfill({ json: { novas: role === "admin" } });
      if (role === "user") return route.fulfill({ json: { fio: null, mensagens: [] } });
      return route.fulfill({ json: url.searchParams.get("fio") ? { fio, mensagens: [{ id: "m1", de: "pessoa", texto: fio.ultima, antes: ["falta um resultado"], em: fio.em }] } : { fios: [fio], faltas: [{ id: "n1", pergunta: "Dá para ver os jogos em direto?", vezes: 3, em: Date.now() - 3_600_000 }], licoes: [{ id: "l1", pergunta: "Dá para ver na televisão?", resposta: "Sim, pelo navegador.", em: fio.em }] } });
    }
    const body = answer(url); return route.fulfill({ status: body ? 200 : 503, json: body ?? {} });
  });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), shot = (n) => shots && page.screenshot({ path: path.join(shots, `${n}-${screen}.png`), fullPage: true });
  await page.goto(`${base}/?pagina=duvidas`);
  if (role === "user") {
    await page.getByRole("button", { name: "Porque não há apostas hoje?" }).waitFor({ timeout: 15_000 }); await shot("duvidas");
    await page.getByLabel("A tua dúvida").fill("não recebo notificações"); await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await page.getByText("Ligar alertas", { exact: false }).waitFor({ timeout: 5000 }).catch(() => check(false, `${name}: sem servidor o assistente cala-se`));
    await page.getByLabel("A tua dúvida").fill("qual é a capital da Mongólia"); await page.getByRole("button", { name: "Enviar", exact: true }).click(); await page.getByRole("button", { name: "Falar com o administrador", exact: true }).waitFor({ timeout: 5000 }); await shot("duvidas-resposta"); check(await wide() <= 1, `${name}: sai do ecrã`);
    await page.getByRole("button", { name: "Falar com o administrador", exact: true }).click(); const box = page.getByLabel("Mensagem para o administrador"); check(await box.inputValue() === "qual é a capital da Mongólia", `${name}: a pergunta não passa`);
    await page.getByRole("button", { name: "Enviar", exact: true }).click(); await page.getByText("O administrador recebeu um aviso.", { exact: false }).waitFor({ timeout: 5000 }); await shot("duvidas-admin"); check(sent.at(-1).acao === "administrador" && sent.at(-1).antes.length === 2, `${name}: a mensagem não segue`);
  } else {
    await page.getByRole("button", { name: /rita_com_um_nome/ }).click(); await page.getByLabel("Resposta", { exact: true }).fill("Já corrigi, obrigado."); await page.getByLabel("Ensinar esta resposta ao assistente").check(); await shot("duvidas-caixa");
    await page.getByRole("button", { name: "Responder", exact: true }).click(); await page.getByText("o assistente já a sabe", { exact: false }).waitFor({ timeout: 5000 }); check(sent.map((b) => b.acao).join() === "responder,ensinar", `${name}: a resposta ou a lição não seguem`); check(await wide() <= 1, `${name}: a caixa sai do ecrã`);
    await page.getByRole("button", { name: "Assistente (1)", exact: true }).click(); await page.getByText("Dá para ver na televisão?").waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "Ensinar", exact: true }).click(); await page.getByLabel("Resposta do assistente").fill("Não. A app só mostra o marcador."); await page.getByRole("button", { name: "Guardar", exact: true }).click(); await page.waitForTimeout(400); check(sent.at(-1).acao === "ensinar" && sent.at(-1).falta === "n1", `${name}: a pergunta sem resposta não se ensina`); await shot("duvidas-licoes"); check(await wide() <= 1, `${name}: as lições saem do ecrã`);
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
check(totals.size === 1, `o mesmo dia tem contagens diferentes: ${[...totals].map(([n, where]) => `${n} (${where})`).join("; ")}`);
check(liveTotals.size === 1, `Ao vivo e Resultados não contam o mesmo: ${[...liveTotals].join("; ")}`);
check(preTotals.size === 1, `Prognósticos e Resultados não contam o mesmo antes do jogo: ${[...preTotals].join("; ")}`);
// A entrada e a administração, em cada tamanho: dois passos, controlos, sessões e o que muda para um utilizador.
for (const [screen, viewport] of SCREENS) {
  const name = `entrada, ${screen}`, context = await browser.newContext({ viewport, serviceWorkers: "block", locale: "pt-PT", timezoneId: "Europe/Lisbon", isMobile: screen.startsWith("telemovel"), hasTouch: screen.startsWith("telemovel") }), page = await context.newPage(), sent = [];
  const contas = [{ id: "c1", nome: "Rita", criada: Date.parse(at(-9000)), ativa: true }, { id: "c9", nome: "novo_user", criada: Date.now(), ativa: true, espera: true, pessoa: "Nuno Novo", email: "nuno@example.com" }];
  let semEmail = false;
  const c = { fechado: false, geral: true, registo: true, aprovar: true, pausa: false, aviso: "", lucro: true, publicidade: true, esconder: [] };
  let role = null;
  await context.clock.install({ time: now });
  page.on("pageerror", (error) => problems.push(`${name}: ${error.message}`));
  const session = (id, papel, aparelho, minha = false) => ({ id, papel, aparelho, pais: "PT", criada: Date.parse(at(-300)), visto: Date.parse(at(-3)), minha });
  await page.route("**/*", (route) => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
    if (request.resourceType() === "image") return route.abort();
    if (url.pathname === "/api/auth/session") return route.fulfill({ json: { authenticated: Boolean(role), role, controlos: role ? c : { geral: c.geral, registo: c.registo, recuperar: !semEmail } } });
    if (url.pathname === "/api/auth/senha") { sent.push(request.postDataJSON()); return route.fulfill({ json: { ok: true, pedido: "s".repeat(24) } }); }
    if (url.pathname === "/api/auth/conta") return route.fulfill({ json: { conta: { nome: "rita_27", pessoa: "Rita Sousa", email: "rita.sousa.com.um.nome.comprido@example.com", criada: Date.now() } } });
    if (url.pathname === "/api/auth/registo") { const b = request.postDataJSON(); sent.push(b); return Number(b.idade) < 18 ? route.fulfill({ status: 403, json: { error: "under_age" } }) : route.fulfill({ json: semEmail ? { ok: true, espera: true } : { ok: true, pedido: "p".repeat(24) } }); }
    if (url.pathname === "/api/auth/registo-codigo") { const b = request.postDataJSON(); sent.push(b); return route.fulfill({ status: 401, json: { error: "invalid_code" } }); }
    if (url.pathname === "/api/auth/login") { const b = request.postDataJSON(); sent.push(b); if (b.password === "errada") return route.fulfill({ status: 401, json: { error: "invalid_account" } }); if (b.nome === "dono@example.com" && b.codigo !== "123456") return route.fulfill({ status: 401, json: { error: b.codigo ? "invalid_code" : "code_required" } }); role = b.nome === "dono@example.com" ? "admin" : "user"; return route.fulfill({ json: { authenticated: true, role, controlos: c } }); }
    if (url.pathname === "/api/dados/agentes") return route.fulfill({ json: { agentes: { em: at(-20), grupos: [{ id: "conselho", nome: "Conselho do futebol", casos: 19335, novos: 12, em: at(-20), visto: at(-20), marca: "a", falhas: 0 }, { id: "vivo", nome: "Apostas ao vivo", casos: 52194, novos: 0, em: at(-900), visto: at(-600), marca: "b", falhas: 3, erro: "HTTP 503" }] } } });
    if (url.pathname === "/api/admin") { if (request.method() === "POST") { const b = request.postDataJSON(); sent.push(b); if (b.controlos) Object.assign(c, b.controlos); if (b.acao === "conta-criar") { if (contas.some((x) => x.nome === b.nome)) return route.fulfill({ status: 409, json: { error: "name_taken" } }); contas.push({ id: "c2", nome: b.nome, criada: Date.now(), ativa: true }); return route.fulfill({ json: { ok: true, nome: b.nome, senha: "abcd-efgh-jkmn-pqrs" } }); } if (b.acao === "conta-aprovar") { delete contas.find((x) => x.id === b.id).espera; return route.fulfill({ json: { ok: true, nome: "novo_user", avisada: true } }); } if (b.acao === "conta-apagar") contas.splice(contas.findIndex((x) => x.id === b.id), 1); return route.fulfill({ json: { ok: true } }); } return route.fulfill({ json: { controlos: c, sessoes: [session("a", "admin", "Chrome, Windows", true), session("b", "user", "Safari, iPhone"), { ...session("c", "user", "Chrome, Android"), conta: "c1", nome: "Rita" }], contas, registo: [["entrou", "admin", -3], ["falhou", "admin", -5], ["bloqueado", "user", -60], ["controlo", "admin", -90, "aviso geral"]].map(([acao, papel, when, nota]) => ({ em: Date.parse(at(when)), acao, papel, aparelho: "Chrome, Windows", pais: "PT", nota })), seguranca: { codigo: false, cifrada: true, base: true, alertas: 1, pausaFixa: false, comum: true, email: true, dono: true } } }); }
    const body = answer(url);
    return route.fulfill({ status: body ? 200 : 503, json: body ?? {} });
  });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), shot = (n) => shots && page.screenshot({ path: path.join(shots, `${n}-${screen}.png`), fullPage: true });
  await page.goto(`${base}/?pagina=admin`);
  const field = page.locator("#entrada-senha"); await field.waitFor({ timeout: 15_000 }); await page.waitForTimeout(800); await shot("entrada");
  check(/\d+%/.test(await page.locator(".entrada-registo").innerText()) && await wide() <= 1, `${name}: falta o registo público ou sai do ecrã`);
  await page.getByRole("button", { name: "Criar conta" }).click(); const janela = page.getByRole("dialog", { name: "Criar conta" }); await janela.waitFor({ timeout: 4000 });
  for (const [label, value] of [["Username", "rita_27"], ["Nome", "Rita Sousa"], ["Idade", "16"], ["Email", "rita.sousa.com.um.nome.comprido@example.com"], ["Palavra-passe", "girafa-lua-tijolo"]]) await janela.getByLabel(label, { exact: true }).fill(value);
  await janela.getByRole("button", { name: "Continuar" }).click(); await janela.locator("#conta-idade[aria-invalid=true]").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: não marca a idade`)); await shot("criar-conta");
  const forca = janela.locator(".forca"); check(await forca.getAttribute("data-nivel") === "4", `${name}: uma palavra-passe boa não aparece como forte`); await janela.getByLabel("Palavra-passe", { exact: true }).fill("Rita1234"); check(Number(await forca.getAttribute("data-nivel")) < 3 && /nome/.test(await forca.innerText()), `${name}: o medidor não avisa da palavra-passe fraca`); await shot("criar-conta-fraca"); await janela.getByLabel("Palavra-passe", { exact: true }).fill("girafa-lua-tijolo");
  await janela.getByLabel("Idade", { exact: true }).fill("27"); await janela.getByRole("button", { name: "Continuar" }).click(); await page.getByRole("heading", { name: "Confirma o teu email" }).waitFor({ timeout: 4000 });
  await page.getByLabel("Código de 6 algarismos", { exact: true }).fill("111111"); await page.getByRole("button", { name: "Confirmar e entrar" }).click(); await page.getByText("Esse código não está certo.", { exact: false }).waitFor({ timeout: 4000 }); await shot("criar-conta-codigo"); check(await wide() <= 1 && sent.some((b) => b.codigo === "111111" && b.pedido.length === 24), `${name}: o código não segue ou a janela sai do ecrã`);
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: "Esqueci-me da palavra-passe" }).click(); await page.locator("#senha-email").fill("rita@example.com"); await page.getByRole("button", { name: "Enviar o código" }).click(); await page.getByRole("heading", { name: "Escolhe outra palavra-passe" }).waitFor({ timeout: 4000 }); await shot("recuperar"); check(await wide() <= 1, `${name}: recuperar sai do ecrã`); await page.locator("dialog[open] .conta-fechar").click();
  // Com os emails desligados não há código: a conta fica logo à espera de aprovação.
  semEmail = true; await page.evaluate(() => sessionStorage.clear()); await page.reload(); await page.getByText("Pede uma nova a quem gere a app", { exact: false }).waitFor({ timeout: 15_000 }); await shot("entrada-sem-email"); check(await page.getByRole("button", { name: "Esqueci-me da palavra-passe" }).count() === 0, `${name}: oferece recuperar sem emails`);
  await page.getByRole("button", { name: "Criar conta" }).click(); for (const [label, value] of [["Username", "rita_27"], ["Nome", "Rita Sousa"], ["Idade", "27"], ["Email", "rita@example.com"], ["Palavra-passe", "girafa-lua-tijolo"]]) await janela.getByLabel(label, { exact: true }).fill(value);
  await janela.getByRole("button", { name: "Criar conta" }).click(); await page.getByRole("heading", { name: "Conta criada" }).waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: sem emails não cria a conta`)); await shot("conta-criada"); check(await wide() <= 1, `${name}: a conta criada sai do ecrã`); await page.locator("dialog[open] .primary-btn").click(); semEmail = false;
  await page.locator(".entrada-pe").getByRole("button", { name: "Termos" }).click(); await page.getByRole("heading", { name: "Não há garantias" }).waitFor({ timeout: 4000 }); await shot("termos"); check(await wide() <= 1, `${name}: os termos saem do ecrã`); await page.locator("dialog[open] .conta-fechar").click();
  await page.locator(".entrada-pe").getByRole("button", { name: "Privacidade" }).click(); await page.getByRole("heading", { name: "O que não guardamos" }).waitFor({ timeout: 4000 }); await page.locator("dialog[open] .conta-fechar").click(); check(await page.getByText("administrador").count() === 0, `${name}: a entrada ainda fala do administrador`);
  await page.getByLabel("Username ou email", { exact: true }).fill("Rita"); check(await page.getByText("Deixa este campo vazio").count() === 1, `${name}: não explica o nome`);
  await field.fill("errada"); await page.getByRole("button", { name: "Mostrar a palavra-passe" }).click(); check(await field.getAttribute("type") === "text", `${name}: não mostra a palavra-passe`);
  await page.getByRole("button", { name: "Entrar", exact: true }).click(); check((await page.getByRole("alert").innerText()).includes("não estão certos"), `${name}: não diz que está errada`);
  await page.getByLabel("Username ou email", { exact: true }).fill("dono@example.com"); await page.getByLabel(/Continuar ligado/).uncheck(); await field.fill("certa"); await page.getByRole("button", { name: "Entrar", exact: true }).click();
  const code = page.locator("#entrada-codigo"); await code.waitFor({ timeout: 5000 }); await shot("entrada-codigo");
  await code.fill("000000"); await page.getByRole("button", { name: "Entrar", exact: true }).click(); check((await page.getByRole("alert").innerText()).includes("não serve"), `${name}: não recusa o código errado`);
  await code.fill("123 456"); await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.getByRole("heading", { level: 1, name: "Administração" }).waitFor({ timeout: 15_000 }).catch(() => check(false, `${name}: o administrador não chega à página`)); await page.getByText("Sessões abertas").first().waitFor({ timeout: 8000 }).catch(() => undefined);
  check(sent.at(-1).manter === false && sent.at(-1).codigo === "123456", `${name}: a escolha de ficar ligado não segue`); await page.waitForTimeout(500); await shot("admin");
  check(await wide() <= 1, `${name}: a administração sai do ecrã`);
  await page.getByRole("switch", { name: /Deixar entrar/ }).click(); await page.getByText("A entrada está fechada.").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: não fecha a entrada`)); check(c.fechado === true, `${name}: o controlo não segue`);
  check(sent.find((b) => b.password === "errada")?.nome === "Rita", `${name}: o nome não segue`);
  await page.getByRole("switch", { name: /Deixar sair apostas novas/ }).click(); await page.getByText("As apostas estão em pausa.").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: a pausa não liga`)); check(c.pausa === true, `${name}: a pausa não segue`);
  await page.getByRole("button", { name: "Aprovar novo_user" }).click(); await page.getByText("novo_user já pode entrar e recebeu um email.").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: não aprova a conta`));
  const novo = page.getByLabel("Nome da pessoa"), cria = page.getByRole("button", { name: "Criar conta" });
  await novo.fill("Rita"); await cria.click(); await page.getByText("Já existe uma conta com esse nome.").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: aceita um nome repetido`));
  await novo.fill("João Pedro de Albuquerque"); await cria.click(); await page.getByText("abcd-efgh-jkmn-pqrs").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: não mostra a palavra-passe nova`)); await shot("admin-contas"); check(await wide() <= 1, `${name}: as contas saem do ecrã`);
  await page.getByRole("button", { name: "Já guardei" }).click(); check(await page.getByText("abcd-efgh-jkmn-pqrs").count() === 0, `${name}: a palavra-passe fica à vista`);
  await page.getByRole("button", { name: "Apagar a conta de Rita" }).click(); check(!sent.some((b) => b.acao === "conta-apagar"), `${name}: apaga sem perguntar`); await page.getByRole("button", { name: "Apagar", exact: true }).click(); await page.waitForTimeout(400); check(sent.some((b) => b.acao === "conta-apagar" && b.id === "c1"), `${name}: não apaga a conta`);
  await page.getByLabel(/Aparece no topo/).fill("Amanhã não há apostas."); await page.getByRole("button", { name: "Guardar aviso" }).click(); await page.locator(".aviso-geral").waitFor({ timeout: 4000 }).catch(() => check(false, `${name}: o aviso não aparece`));
  await page.getByLabel("Múltiplas", { exact: true }).uncheck(); await page.waitForTimeout(400); check(c.esconder.includes("multiplas"), `${name}: não esconde a página`);
  await page.getByRole("button", { name: "Terminar todas menos a minha" }).click(); check(!sent.some((b) => b.acao === "terminar-outras"), `${name}: termina sem perguntar`); await page.getByRole("button", { name: "Terminar", exact: true }).click(); await page.waitForTimeout(400); check(sent.some((b) => b.acao === "terminar-outras"), `${name}: não termina as sessões`);
  await page.getByRole("button", { name: "Ligar o segundo passo" }).click(); check(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/.test(await page.locator(".admin-chave").innerText()), `${name}: a chave não aparece`); check(await wide() <= 1, `${name}: a chave sai do ecrã`);
  // O mesmo, visto por um utilizador: sem administração, sem a página escondida, sem lucro, e com o aviso.
  role = "user"; Object.assign(c, { fechado: false, lucro: false, publicidade: false }); await page.goto(`${base}/?pagina=multiplas`); await page.getByRole("heading", { level: 1, name: "Hoje" }).waitFor({ timeout: 15_000 }).catch(() => check(false, `${name}: a página escondida abre`)); await page.waitForTimeout(1500);
  const user = await page.evaluate(() => ({ nav: document.querySelector(".sidebar-nav").textContent, promo: document.querySelectorAll(".promo").length, lucro: document.querySelectorAll(".lucro-topo").length, aviso: document.querySelector(".aviso-geral")?.textContent }));
  check(!/Múltiplas|Administração/.test(user.nav) && user.promo === 0 && user.lucro === 0 && user.aviso === "Amanhã não há apostas.", `${name}: os controlos não chegam ao utilizador (${JSON.stringify(user)})`);
  if (screen.startsWith("telemovel")) await page.getByRole("button", { name: "Mais", exact: true }).click(); await page.getByRole("button", { name: "Preferências" }).first().click(); await page.getByRole("button", { name: "Mudar a palavra-passe" }).click(); await page.locator("#minha-nova").waitFor({ timeout: 4000 }); await page.waitForTimeout(300); if (shots) await page.screenshot({ path: path.join(shots, `minha-conta-${screen}.png`) }); check(await wide() <= 1, `${name}: a minha conta sai do ecrã`);
  await context.close();
}
await browser.close();
server.close();
if (problems.length) { console.error(`Páginas com problemas:\n- ${problems.join("\n- ")}`); process.exit(1); }
console.log(`Páginas: ${PAGES.length} abertas em ${SCREENS.length} tamanhos, sem erros.`);
