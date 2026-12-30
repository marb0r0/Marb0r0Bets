import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { fetchFootballBoardByDateDirect, quietFor, resetQuietForTests } from "./football.ts";

const T0 = Date.parse("2026-12-29T20:00:00Z"), at = (m: number) => new Date(T0 + m * 60_000).toISOString();
test("só descansa quem não tem jogo a decorrer nem quase a começar", () => {
  assert.equal(quietFor([{ phase: "in", kickoff: at(-30) }, { phase: "post", kickoff: at(-200) }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(5) }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(-10) }], T0), 0, "a hora passou e a fonte ainda não o deu como começado");
  assert.equal(quietFor([{ phase: "pre", kickoff: "" }], T0), 0);
  assert.equal(quietFor([{ phase: "pre", kickoff: at(60) }, { phase: "post", kickoff: at(-200) }], T0), 300_000);
  assert.equal(quietFor([], T0), 1_200_000);
});
test("o quadro do servidor não volta a pedir campeonatos vazios, e o resto da app continua a pedir tudo", async () => {
  const before = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => { asked += 1; return Response.json({ events: [] }); }) as typeof fetch;
  try {
    resetQuietForTests();
    await fetchFootballBoardByDateDirect("20261229", [], { quiet: true });
    const first = asked;
    const again = await fetchFootballBoardByDateDirect("20261229", [], { quiet: true });
    assert.ok(first > 10 && asked - first <= 2, `${first}, ${asked - first}`);
    assert.equal(again.feedStatus, "empty");
    const mid = asked;
    await fetchFootballBoardByDateDirect("20261229", []);
    assert.ok(asked - mid > 10);
  } finally { globalThis.fetch = before; resetQuietForTests(); }
});

test("com a lista única do dia não se pede campeonato a campeonato, e uma lista sem códigos não esconde jogos", async () => {
  const before = globalThis.fetch, urls: string[] = [];
  const game = (id: string, code: string, home: string) => ({ id, uid: `s:600~l:${code}~e:${id}`, date: at(60), status: { type: { state: "pre", shortDetail: "21:00" } }, competitions: [{ competitors: [{ homeAway: "home", score: "0", team: { id: `${id}1`, displayName: home } }, { homeAway: "away", score: "0", team: { id: `${id}2`, displayName: "Visitante" } }] }] });
  let events: unknown[] = [game("1", "700", "Fulham"), game("2", "704", "Bari")];
  globalThis.fetch = (async (input: string) => { const url = String(input); urls.push(url); return Response.json(url.includes("dropdown") ? { leagues: [{ id: "700", slug: "eng.1" }, { id: "704", slug: "eng.2" }] } : url.includes("/all/") ? { events } : url.includes("/eng.1/") ? { events: [game("1", "700", "Fulham")] } : { events: [] }); }) as typeof fetch;
  try {
    resetQuietForTests();
    const board = await fetchFootballBoardByDateDirect("20270102", [], { quiet: true }), single = urls.filter((u) => /soccer\/(?!all)[^/]+\/scoreboard/.test(u));
    assert.deepEqual(board.matches.map((m) => m.home).sort(), ["Bari", "Fulham"]);
    assert.ok(!single.some((u) => /\/eng\.[12]\//.test(u)) , "os da lista não se repetem");
    const asked = single.map((u) => /soccer\/([^/]+)\/scoreboard/.exec(u)![1]);
    assert.deepEqual(asked.filter((id) => !PRIORITY_LEAGUE_IDS.includes(id) && !id.startsWith("por.")), [], "à parte só os principais");
    events = [{ ...game("1", "700", "Fulham"), uid: "" }];
    resetQuietForTests();
    assert.deepEqual((await fetchFootballBoardByDateDirect("20270103", [], { quiet: true })).matches.map((m) => m.home), ["Fulham"]);
  } finally { globalThis.fetch = before; resetQuietForTests(); }
});
