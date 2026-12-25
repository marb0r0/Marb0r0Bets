import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { collect } from "../scripts/recolher.ts";
import type { EvidenceFile } from "../src/lib/evidence.ts";
import type { PublicPicks } from "../src/lib/day-picks.ts";
import type { SealHead } from "../src/lib/selo.ts";
import type { Learning } from "../src/lib/learning.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import { resetServerEspnProxyForTests } from "./espn-proxy.ts";

const HOUR = 3_600_000;
const price = (odds: string) => ({ close: { odds }, open: { odds } });
const market = { provider: { name: "Casa" }, moneyline: { home: price("-150"), draw: price("+280"), away: price("+420") }, total: { over: { close: { line: "o2.5", odds: "-110" } }, under: { close: { line: "u2.5", odds: "-110" } } } };
const side = (homeAway: string, id: string, score: string) => ({
  homeAway, score, form: "WWDLW", team: { id, displayName: `Equipa ${id}` },
  statistics: [{ name: "shotsOnTarget", displayValue: "5" }, { name: "totalShots", displayValue: "12" }, { name: "wonCorners", displayValue: "4" }],
});
const event = (id: string, date: string, type: Record<string, unknown>, score: [string, string], extra: Record<string, unknown> = {}) => ({
  id, date, status: { type }, competitions: [{ competitors: [side("home", "1", score[0]), side("away", "2", score[1])], playByPlayAvailable: true, ...extra }],
});

test("a recolha grava antes do jogo, fecha depois e nunca reescreve o passado", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recolha-"));
  const original = globalThis.fetch;
  const now = Date.now();
  const kickoff = new Date(now + 3 * HOUR).toISOString();
  let phase: "antes" | "depois" | "falha" | "adiado" = "antes";
  const plays = Array.from({ length: 60 }, (_, i) => ({
    type: { type: i % 20 === 0 ? "shot-off-target" : "pass" }, clock: { value: 60 + i * 80 }, period: { number: 1 },
    team: { $ref: `x/teams/${i % 3 ? 1 : 2}?a=1` }, fieldPositionX: 85, fieldPositionY: 45,
  }));
  const roster = (id: string) => ({ team: { id }, roster: Array.from({ length: 12 }, (_, i) => ({ starter: i < 11, athlete: { id: `${id}${i}`, displayName: `Jogador ${id}-${i}` }, position: { abbreviation: i ? "M" : "G" } })) });
  globalThis.fetch = (async (input: string | URL) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (phase === "falha") return new Response("", { status: 500 });
    if (url.includes("/plays")) return json({ pageCount: 1, items: plays });
    if (url.includes("/summary")) return json({ header: { competitions: [{ competitors: [{ homeAway: "home", team: { id: "1", displayName: "Equipa 1" } }, { homeAway: "away", team: { id: "2", displayName: "Equipa 2" } }], status: { type: { state: phase === "antes" ? "pre" : "post" } } }] }, pickcenter: [market], rosters: [roster("1"), roster("2")] });
    const dates = /dates=(\d+)/.exec(url)?.[1] ?? "";
    const game = phase === "antes"
      ? event("900", kickoff, { name: "STATUS_SCHEDULED", state: "pre", completed: false }, ["0", "0"], { odds: [market] })
      : phase === "adiado"
        ? event("900", kickoff, { name: "STATUS_POSTPONED", state: "post", completed: false }, ["0", "0"])
        : event("900", kickoff, { name: "STATUS_FULL_TIME", state: "post", completed: true }, ["2", "1"], {
          odds: [null], details: [{ clock: { value: 600 }, team: { id: "1" }, scoringPlay: true }, { clock: { value: 1800 }, team: { id: "2" }, scoringPlay: true }, { clock: { value: 5400 }, team: { id: "1" }, scoringPlay: true }] });
    if (dates.length === 8) return json({ events: [game] });
    const past = Array.from({ length: 6 }, (_, i) => event(`8${i}`, `${dates.slice(0, 4)}-${dates.slice(4)}-0${i + 1}T15:00Z`, { name: "STATUS_FULL_TIME", state: "post", completed: true }, ["1", "0"]))
      .filter((e) => Date.parse(e.date) < now - 24 * HOUR);
    return json({ events: [...past, game] });
  }) as typeof fetch;
  const run = (at: number) => collect({ dir, now: new Date(at), version: "teste", leagues: ["por.1"], sports: false, pauseMs: 0, log: () => {} });
  const month = kickoff.slice(0, 7);
  const book = () => JSON.parse(fs.readFileSync(path.join(dir, `previsoes/${month}.json`), "utf8")) as EvidenceFile;
  try {
    resetServerEspnProxyForTests();
    const first = await run(now);
    assert.equal(first.recorded, 1);
    const before = book().jogos["900"];
    assert.equal(before.resultado, null);
    assert.ok(Math.abs(before.ultima.p.reduce((s, v) => s + v, 0) - 1) < 0.001);
    assert.ok(/[1X2]/.test(before.ultima.votos), "os agentes votaram");
    assert.equal(before.ultima.votos.length, book().agentes.length);

    const picks = () => JSON.parse(fs.readFileSync(path.join(dir, "escolhas.json"), "utf8")) as PublicPicks;
    const chosen = picks();
    assert.ok(chosen.escolhas.length > 0 && chosen.escolhas.every((p) => p.matchId === "900" && p.won === undefined));
    assert.ok(Object.keys((JSON.parse(fs.readFileSync(path.join(dir, "clubes.json"), "utf8")) as { clubes: object }).clubes).includes("por|Equipa 1"));

    phase = "depois";
    const second = await run(now + 6 * HOUR);
    assert.equal(second.settled, 1);
    assert.deepEqual(picks().escolhas.map(({ won, score, ...rest }) => (assert.equal(typeof won, "boolean"), assert.equal(score, "2–1"), rest)), chosen.escolhas, "as escolhas não mudam depois do jogo");
    assert.equal(picks().desde, chosen.desde);
    const after = book().jogos["900"];
    assert.deepEqual(after.primeira, before.primeira);
    assert.deepEqual(after.ultima, before.ultima);
    assert.deepEqual(after.resultado?.g, [2, 1]);
    assert.deepEqual(after.resultado?.golos, [[10, 0], [30, 1], [90, 0]]);
    assert.ok(after.resultado?.fecho && after.resultado.fecho[0] < 2);
    assert.equal(second.summary.terminados, 1);
    assert.ok(second.summary.agentes.every((a) => a.veredito === "ensaio"));
    assert.deepEqual(after.resultado?.est, { cantos: [4, 4], enquadrados: [5, 5] });
    const lessons = JSON.parse(fs.readFileSync(path.join(dir, "aprendizagem.json"), "utf8")) as Learning;
    assert.equal(lessons.jogos, 1);
    assert.ok(Object.values(lessons.mercados).some((m) => m.casos === 1) && Object.values(lessons.mercados).every((m) => !m.ativa));
    assert.ok(Object.values(lessons.agentes).every((a) => a.votos === 1 && Math.abs(a.peso - 1) < 0.05));
    const profiles = JSON.parse(fs.readFileSync(path.join(dir, "equipas.json"), "utf8")) as Record<string, TeamProfile>;
    assert.ok(profiles["1"].xgf !== null && profiles["1"].dom! > 0.5);
    assert.equal(profiles["1"].titulares.filter((p) => p[3] === profiles["1"].onzes).length, 11);

    const saved = fs.readFileSync(path.join(dir, `previsoes/${month}.json`), "utf8");
    const head = () => JSON.parse(fs.readFileSync(path.join(dir, "selo.json"), "utf8")) as SealHead;
    assert.deepEqual([head().n, head().alterados], [1, []], "um bloco por recolha, tudo a bater certo");
    const file = path.join(dir, "previsoes", `${month}.json`), changed = book();
    changed.jogos["900"].ultima.p[0] = 0.99;
    fs.writeFileSync(file, JSON.stringify(changed));
    await run(now + 6.5 * HOUR);
    assert.deepEqual(head().alterados, [`p|${month}|900`], "a recolha seguinte acusa o número mudado");
    fs.writeFileSync(file, saved);

    phase = "falha";
    await assert.rejects(run(now + 7 * HOUR), /não respondeu/);
    assert.equal(fs.readFileSync(path.join(dir, `previsoes/${month}.json`), "utf8"), saved);

    fs.writeFileSync(path.join(dir, "estado.json"), "{estragado");
    phase = "depois";
    await assert.rejects(run(now + 8 * HOUR), /ilegível/);
  } finally {
    globalThis.fetch = original;
    resetServerEspnProxyForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
