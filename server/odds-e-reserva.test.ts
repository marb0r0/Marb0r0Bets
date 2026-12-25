import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { collectSports, readSportRows, type SportRow } from "../scripts/recolher-modalidades.ts";
import { mergeBetclicOdds } from "../src/lib/betclic-odds.ts";
import { flattenTennis } from "../src/lib/multi-sport.ts";
import type { EloFile } from "../src/lib/elo.ts";
import { createSessionToken } from "./auth.ts";
import { backupEvents, loadBackupBoard, resetBackupForTests } from "./football-data-org.ts";
import handler, { resetOddsForTests } from "./handlers/odds.ts";
import type { ApiRequest, ApiResponse } from "./http-utils.ts";

test("as odds exigem sessão e chave, guardam a resposta, respeitam o limite e nunca mostram a chave", async () => {
  const names = ["APP_SESSION_SECRET", "APP_ACCESS_PASSWORD", "THE_ODDS_API_KEY"] as const;
  const saved = names.map((name) => process.env[name]);
  const realFetch = globalThis.fetch;
  let calls = 0, remaining = "480";
  process.env.APP_SESSION_SECRET = "s".repeat(40);
  process.env.APP_ACCESS_PASSWORD = "p".repeat(20);
  delete process.env.THE_ODDS_API_KEY;
  resetOddsForTests();
  const run = async (liga: string, signedIn = true) => {
    const out = { status: 0, body: "", cache: "" };
    const res = {
      setHeader(name: string, value: string) { if (name === "Cache-Control") out.cache = value; return res; },
      status(code: number) { out.status = code; return res; },
      json(body: unknown) { out.body = JSON.stringify(body); return res; },
    };
    await handler({ method: "GET", query: { liga }, headers: signedIn ? { cookie: `mb_session=${createSessionToken()}` } : {} } as unknown as ApiRequest, res as unknown as ApiResponse);
    return out;
  };
  try {
    assert.equal((await run("por.1", false)).status, 401);
    assert.match((await run("por.1")).body, /missing_free_key/);
    process.env.THE_ODDS_API_KEY = "segredo-123";
    assert.equal((await run("inventada")).status, 400);
    assert.equal((await run("__proto__")).status, 400);
    globalThis.fetch = (async () => { throw new Error("falhou https://x/?apiKey=segredo-123"); }) as typeof fetch;
    const failed = await run("por.1");
    assert.equal(failed.status, 502);
    assert.doesNotMatch(failed.body, /segredo/);
    globalThis.fetch = (async () => { calls += 1; return Response.json([], { headers: { "x-requests-remaining": remaining } }); }) as typeof fetch;
    const ok = await run("por.1");
    assert.equal(JSON.parse(ok.body).restantes, 480);
    assert.match(ok.cache, /s-maxage=2\d{4}/);
    await run("por.1");
    assert.equal(calls, 1);
    remaining = "8";
    await run("eng.1");
    assert.equal((await run("esp.1")).status, 429);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = realFetch;
    names.forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
    resetOddsForTests();
  }
});

const fd = (id: number, status: string, extra: Record<string, unknown> = {}) => ({
  id, utcDate: "2026-12-22T18:45:00Z", status, competition: { code: "PPL" }, homeTeam: { name: "Sporting Clube de Braga" }, awayTeam: { name: "Académico de Viseu" },
  score: { fullTime: { home: 1, away: 0 } }, ...extra,
});

test("a fonte de reserva dá jogos com o resultado certo e nunca inventa um", async () => {
  const saved = process.env.FOOTBALL_DATA_KEY;
  resetBackupForTests();
  try {
    delete process.env.FOOTBALL_DATA_KEY;
    assert.equal(await loadBackupBoard("20261222"), null);
    process.env.FOOTBALL_DATA_KEY = "k";
    const payload = { matches: [fd(1, "IN_PLAY", { minute: 31 }), fd(2, "TIMED"), fd(3, "FINISHED"), fd(4, "POSTPONED"), fd(5, "TIMED", { competition: { code: "XYZ" } })] };
    const board = (await loadBackupBoard("20261222", (async () => Response.json(payload)) as typeof fetch))!;
    const by = (id: number) => board.matches.find((m) => m.id === `fd-${id}`)!;
    assert.equal(board.matches.length, 4);
    assert.equal(board.feedStatus, "partial");
    assert.deepEqual([by(1).phase, by(1).homeScore, by(1).detail, by(1).leagueId], ["in", 1, "31'", "por.1"]);
    assert.deepEqual([by(2).phase, by(2).homeScore], ["pre", null]);
    assert.deepEqual([by(3).phase, by(3).homeScore], ["post", 1]);
    assert.deepEqual([by(4).phase, by(4).homeScore], ["post", null]);
    assert.deepEqual(backupEvents({}), []);
    resetBackupForTests();
    assert.equal(await loadBackupBoard("20261222", (async () => new Response("", { status: 429 })) as typeof fetch), null);
  } finally {
    if (saved === undefined) delete process.env.FOOTBALL_DATA_KEY; else process.env.FOOTBALL_DATA_KEY = saved;
    resetBackupForTests();
  }
});

test("as odds da Betclic de dois aparelhos juntam-se pela escrita mais recente", () => {
  const now = Date.parse("2026-12-22T20:00:00Z");
  const at = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const merged = mergeBetclicOdds(
    { a: { home: 1.8, updatedAt: at(5) }, b: { updatedAt: at(1) }, old: { home: 2, updatedAt: at(24 * 20) } },
    { a: { home: 1.9, away: "x", updatedAt: at(2) }, b: { home: 3, updatedAt: at(3) }, c: "lixo" }, now);
  assert.deepEqual(merged.a, { home: 1.9, updatedAt: at(2) });
  assert.deepEqual(merged.b, { updatedAt: at(1) });
  assert.deepEqual(Object.keys(merged).sort(), ["a", "b"]);
});

const player = (homeAway: string, name: string, winner: boolean) => ({ homeAway, winner, athlete: { displayName: name }, linescores: [{ value: 6, winner }, { value: 6, winner }] });
const tennis = { events: [{ id: "13-2026", date: "2026-10-31T04:00Z", name: "Rolex Paris Masters", groupings: [
  { grouping: { slug: "mens-singles" }, competitions: [
    { id: "1", date: "2026-11-03T10:05Z", status: { type: { state: "post", completed: true, name: "STATUS_FINAL" } }, competitors: [player("away", "Nuno Borges", true), player("home", "Adrian Mannarino", false)] },
    { id: "2", date: "2026-11-04T10:05Z", status: { type: { state: "pre", completed: false } }, competitors: [player("home", "Nuno Borges", false), player("away", "TBD", false)] },
  ] },
  { grouping: { slug: "mens-doubles" }, competitions: [{ id: "3", date: "2026-11-03T10:05Z", competitors: [] }] },
] }] };

test("um torneio de ténis dá um jogo por encontro de singulares do dia", () => {
  const flat = flattenTennis(tennis.events as never, "20261103", "atp");
  assert.deepEqual(flat.map((e) => e.id), ["1"]);
  assert.deepEqual(flattenTennis(tennis.events as never, "20261103", "wta"), []);
  assert.equal(flat[0].competitions?.[0].competitors?.[0].score, "2");
  assert.deepEqual(readSportRows("wta", tennis), []);
  assert.deepEqual(readSportRows("atp", tennis), [["1", Date.parse("2026-11-03T10:05Z"), "Adrian Mannarino", "Nuno Borges", 0, 1, "", "Rolex Paris Masters", [0, 2], [12, 12]]]);
});

test("a recolha das modalidades guarda jogos, cria o Elo e não repete janelas fechadas", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "modalidades-"));
  const original = globalThis.fetch;
  const now = new Date("2026-12-22T12:00:00Z");
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    urls.push(url);
    const start = /dates=(\d{4})(\d\d)(?:\d\d)?&/.exec(url)!;
    if (url.includes("/nhl/") && url.includes("limit=1000")) return new Response("", { status: 400 });
    const date = `${start[1]}-${start[2]}-03T20:00Z`;
    const side = (homeAway: string, name: string, score: string) => ({ homeAway, score, team: { displayName: name } });
    const one = (id: string, type: number, completed = true) => ({ id: `${date}${id}`, date, season: { year: 2027, type }, status: { type: { completed } }, competitions: [{ competitors: [side("home", "Lakers", "110"), side("away", "Celtics", "100")] }] });
    return Response.json(url.includes("/tennis/") ? tennis : { events: [one("a", 2), one("b", 1), one("c", 2, false)] });
  }) as typeof fetch;
  const file = (name: string) => path.join(dir, name);
  const tools = {
    read: <T>(name: string, fallback: T): T => fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), "utf8")) as T : fallback,
    write: (name: string, value: unknown) => { fs.mkdirSync(path.dirname(file(name)), { recursive: true }); fs.writeFileSync(file(name), JSON.stringify(value)); },
    wait: 0, log: () => {},
  };
  try {
    await collectSports({ ...tools, now });
    const first = urls.length;
    assert.ok(first >= 150 && first <= 153, String(first));
    const rows = tools.read<SportRow[]>("modalidades/nba.json", []);
    assert.ok(tools.read<SportRow[]>("modalidades/nhl.json", []).length > 3);
    assert.ok(rows.length > 3 && rows.every((r) => r[0].endsWith("a")));
    const elo = tools.read<EloFile>("elo.json", { em: "", ligas: {} });
    assert.ok(elo.ligas.nba.participantes.lakers.r > elo.ligas.nba.participantes.celtics.r);
    assert.equal(elo.ligas.nba.teste, null);
    await collectSports({ ...tools, now: new Date(now.getTime() + 60_000) });
    assert.equal(new Set(urls).size, urls.length);
  } finally {
    globalThis.fetch = original;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
