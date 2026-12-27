/**
 * Mede quanto tempo a app prende o telemóvel num dia cheio: 110 jogos, 12 ao vivo, processador seis vezes mais lento.
 * Uso: npm run build && DADOS=pasta-do-ramo-dados CHROME=caminho node scripts/velocidade.mjs
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const DADOS = process.env.DADOS ?? "", SLOW = Number(process.env.LENTO ?? 6), ROLE = process.env.PAPEL ?? "user";
const DIST = path.resolve("dist"), TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const start = Date.now(), day = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" }).replace(/-/g, "");
const read = (file) => { try { return JSON.parse(fs.readFileSync(path.join(DADOS, file), "utf8")); } catch { return null; } };
const LEAGUES = ["por.1", "eng.1", "eng.2", "esp.1", "ita.1", "ger.1", "fra.1", "ned.1", "bel.1", "sco.1", "tur.1", "gre.1", "aus.1", "bra.1", "arg.1", "mex.1", "usa.1", "ksa.1"];
const close = (v) => ({ close: { odds: v > 0 ? `+${v}` : String(v) } });
let games = 0;
const EVENTS = Object.fromEntries(LEAGUES.map((league) => {
  const names = [...new Set((read(`historico/${league}.json`) ?? []).slice(-60).flatMap((r) => [r[1], r[2]]))].slice(0, 12);
  return [league, Array.from({ length: Math.floor(names.length / 2) }, (_, i) => {
    const n = games++, state = n % 9 === 0 ? "in" : n % 3 === 0 ? "post" : "pre", minutes = state === "in" ? -60 : state === "post" ? -240 : 90 + (n % 12) * 5;
    const id = String(800000 + n), detail = state === "in" ? "58'" : state === "post" ? "FT" : "Scheduled";
    const side = (homeAway, name, k) => ({ homeAway, score: state === "pre" ? "0" : String((n + k) % 4), team: { id: String(500000 + n * 2 + k), displayName: name, abbreviation: name.slice(0, 3).toUpperCase() }, form: "WWDLW", records: [{ type: "total", summary: "8-4-3" }] });
    const status = { displayClock: detail, clock: 3480, period: 2, type: { id: "1", state, completed: state === "post", detail, shortDetail: detail, description: detail } };
    return { id, date: new Date(start + minutes * 60_000).toISOString(), name: "x", season: { year: 2026 }, status, competitions: [{ id, date: new Date(start + minutes * 60_000).toISOString(), status, competitors: [side("home", names[i * 2], 0), side("away", names[i * 2 + 1], 1)],
      odds: [{ provider: { name: "DraftKings" }, moneyline: { home: close(-120 - (n % 7) * 20), draw: close(270), away: close(290 + (n % 5) * 30) }, overUnder: 2.5, total: { over: { close: { line: "o2.5", odds: "-120" } }, under: { close: { line: "u2.5", odds: "-105" } } } }] }] };
  })];
}));
// O quadro vem pronto do servidor, como na app real.
globalThis.fetch = async (input) => { const url = new URL(String(input)), league = url.pathname.split("/").at(-2); return new Response(JSON.stringify(url.pathname.endsWith("/scoreboard") ? { events: EVENTS[league] ?? [] } : {}), { status: 200, headers: { "content-type": "application/json" } }); };
const { loadBoard } = await import("../src/lib/football.ts");
const board = await loadBoard(0, true);
const FILES = { resumo: ["resumo", "resumo"], aprendizagem: ["aprendizagem", "aprendizagem"], escolhas: ["escolhas", "escolhas"], clubes: ["clubes", "clubes"], epoca: ["epoca", "epoca"], conselho: ["conselho", "conselho"], pontos: ["pontos", "pontos"], "escolhas-modalidades": ["escolhas", "escolhas-modalidades"], "apostas-dia": ["apostas", "apostas-dia"], contagem: ["contagem", "contagem"], vivo: ["vivo", "vivo"], "vivo-medida": ["medida", "vivo-medida"], lugares: ["lugares", "lugares"], elo: ["elo", "elo"] };
let polls = 0;
const answer = (url) => {
  const { pathname: p, searchParams: q } = url;
  if (p === "/api/auth/session") return { authenticated: true, role: ROLE, configured: true };
  if (p === "/api/football-board") return q.get("date") === day(start) ? { ...board, generatedAt: new Date().toISOString() } : { ...board, matches: [], feedStatus: "empty", failedLeagues: [] };
  if (p === "/api/dados/historico") return { jogos: read(`historico/${q.get("liga")}.json`) ?? [] };
  const file = FILES[p.replace("/api/dados/", "")];
  if (file) return { [file[0]]: read(`${file[1]}.json`) };
  if (p.endsWith("/scoreboard")) {
    const league = p.split("/").at(-2);
    if (LEAGUES[0] === league) polls++;
    return { events: (EVENTS[league] ?? []).map((e) => { const minute = 58 + Math.floor((Date.now() - start) / 10_000), live = e.status.type.state === "in" ? { ...e.status, displayClock: `${minute}'`, clock: minute * 60, type: { ...e.status.type, detail: `${minute}'`, shortDetail: `${minute}'` } } : e.status; return { ...e, status: live, competitions: [{ ...e.competitions[0], status: live }] }; }) };
  }
  return {};
};
const zlib = await import("node:zlib");
const server = http.createServer((req, res) => {
  let file = path.join(DIST, path.normalize(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, "index.html");
  res.setHeader("content-type", TYPES[path.extname(file)] ?? "application/octet-stream");
  if (/\.(js|css|html)$/.test(file)) { res.setHeader("content-encoding", "br"); return res.end(zlib.brotliCompressSync(fs.readFileSync(file), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })); }
  res.end(fs.readFileSync(file));
});
await new Promise((done) => server.listen(0, done));
const base = `http://localhost:${server.address().port}`;
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", locale: "pt-PT", timezoneId: "Europe/Lisbon", isMobile: true, hasTouch: true }), page = await context.newPage();
page.on("pageerror", (e) => console.log("ERRO", e.message));
page.on("console", (m) => { if (m.type() === "error") console.log("consola", m.text().slice(0, 300)); });
await page.route((url) => url.pathname.startsWith("/api/") || url.origin !== base, (route) => {
  const url = new URL(route.request().url());
  if (url.origin === base && !url.pathname.startsWith("/api/")) return route.continue();
  if (route.request().resourceType() === "image") return route.abort();
  return route.fulfill({ json: answer(url) });
});
await page.addInitScript(() => { window.__longas = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__longas.push([e.startTime, e.duration]))).observe({ type: "longtask", buffered: true }); });
const cdp = await context.newCDPSession(page);
await cdp.send("Network.enable"); await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
let bytes = 0; cdp.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
const taken = async () => { const l = await page.evaluate(() => { const x = window.__longas; window.__longas = []; return x; }); return `${Math.round(l.reduce((s, [, d]) => s + d, 0))} ms presos em ${l.length} vezes, a pior ${Math.round(Math.max(0, ...l.map(([, d]) => d)))} ms`; };
const profile = process.env.PERFIL; if (profile) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 1000 }); }
const FASE = process.env.FASE ?? "parada";
const report = async () => {
  const { profile: p } = await cdp.send("Profiler.stop"); fs.writeFileSync(profile, JSON.stringify(p));
};
if (profile && FASE === "abertura") await cdp.send("Profiler.start");
const shown = Date.now();
await page.goto(`${base}/`);
await page.locator(".coupon").first().waitFor({ timeout: 40_000 }).catch(async () => { console.log(await page.evaluate(() => document.body.innerText.slice(0, 1200))); process.exit(1); });
console.log(`${board.matches.length} jogos. Primeiros jogos à vista: ${Date.now() - shown} ms`);
await page.waitForTimeout(6000); console.log("abertura:", await taken(), `, ${Math.round(bytes / 1024)} KB`);
await page.waitForTimeout(14_000); console.log("6 a 20 s:", await taken());
if (profile && FASE === "abertura") { await report(); process.exit(0); }
if (profile && FASE === "parada") await cdp.send("Profiler.start");
await page.waitForTimeout(40_000); console.log("40 s parada com jogos ao vivo:", await taken());
if (profile && FASE === "parada") await report();
if (profile && FASE === "paginas") await cdp.send("Profiler.start");
for (const name of ["Jogos", "Prognósticos", "Ao vivo", "Hoje"]) { const t = Date.now(); await page.locator("nav button:visible", { hasText: name }).last().click(); await page.locator("h1", { hasText: name }).first().waitFor({ timeout: 30_000 }).catch(() => console.log("não abriu", name)); const ms = Date.now() - t; await page.waitForTimeout(1500); console.log(`${name}: abre em ${ms} ms,`, await taken()); }
if (profile && FASE === "paginas") await report();
await browser.close(); server.close(); process.exit(0);
