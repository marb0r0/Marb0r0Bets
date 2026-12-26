import test from "node:test";
import assert from "node:assert/strict";
import { apiSportsDay, MAX_DAY, readApiSports, refreshEvery } from "./api-sports.ts";
import { readTeamGames } from "./handlers/equipa.ts";
import type { Store } from "./memoria.ts";
import { teamForm, teamPicks, teamSource } from "../src/lib/equipa.ts";

const memory = (): Store & { data: Map<string, unknown> } => { const data = new Map<string, unknown>(); return { data, get: async <T>(k: string) => (data.get(k) as T) ?? null, set: async (k, v) => { data.set(k, v); } }; };
const row = (part: object = {}) => ({ id: 1, date: "2026-12-26T18:00:00+00:00", status: { short: "2H" }, country: { name: "Portugal" }, league: { id: 5, name: "1ª Divisão" }, teams: { home: { id: 1, name: "Sporting", logo: "https://media.api-sports.io/handball/teams/1.png" }, away: { id: 2, name: "FC Porto", logo: "https://exemplo.pt/x.png" } }, scores: { home: 20, away: 18 }, periods: { first: { home: 12, away: 9 }, second: { home: null, away: null } }, ...part });
test("lê os jogos da API-Sports e deixa de fora o que não interessa", () => {
  const [g] = readApiSports([row()], "handball");
  assert.deepEqual([g.phase, g.detail, g.homeScore, g.awayScore, g.competition, g.awayLogo], ["in", "2.ª parte", "20", "18", "1ª Divisão, Portugal", null]);
  assert.deepEqual(g.linescores, { home: ["12"], away: ["9"] });
  const [off] = readApiSports([row({ status: { short: "POST" } })], "handball");
  assert.deepEqual([off.phase, off.detail, off.homeScore], ["post", "Adiado", null]);
  const [f] = readApiSports([row({ league: { name: "Serie A1 Women" }, country: { name: "Italy" }, teams: { home: { id: 1, name: "Chieri &apos;76 W" }, away: { id: 2, name: "Macerata W" } } })], "volleyball");
  assert.deepEqual([f.home, f.competition], ["Chieri '76 (F)", "Serie A1 feminino, Itália"]);
  assert.equal(readApiSports([row({ country: { name: "Iceland" } })], "handball").length, 0);
});
test("gasta poucos pedidos e nunca passa do travão", async () => {
  const store = memory(), now = Date.parse("2026-12-26T18:30:00Z");
  let calls = 0;
  const fetcher = (async () => { calls++; return Response.json({ errors: [], response: [row()] }); }) as typeof fetch, ask = (at: number, day = "2026-12-26") => apiSportsDay("handball", day, "k", { fetcher, now: at, store });
  await ask(now); await ask(now + 5 * 60_000);
  assert.equal(calls, 1);
  await ask(now + 16 * 60_000);
  assert.equal(calls, 2);
  store.data.set("n|handball|2026-12-26", MAX_DAY);
  assert.ok("events" in (await ask(now + 60 * 60_000)), "mostra o que já tinha");
  assert.equal(calls, 2);
  assert.deepEqual(await ask(now, "2026-12-30"), { error: "fora_do_plano" });
  assert.deepEqual(await apiSportsDay("handball", "2026-12-26", "", { store }), { error: "sem_chave" });
  assert.equal(refreshEvery({ em: 0, events: [] }, "2026-12-26", now), 60);
});
test("um erro da fonte não apaga o que se sabia", async () => {
  const bad = (async () => Response.json({ errors: { plan: "Free plans do not have access to this date" }, response: [] })) as typeof fetch;
  assert.deepEqual(await apiSportsDay("volleyball", "2026-12-26", "k", { fetcher: bad, now: Date.parse("2026-12-26T12:00:00Z"), store: memory() }), { error: "fora_do_plano" });
});

const side = (homeAway: string, id: string, displayName: string, score?: unknown) => ({ homeAway, score: score as never, team: { id, displayName, logos: [{ href: `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` }] } });
const event = (id: string, state: string, h?: unknown, a?: unknown, own = "home") => ({ id, date: `2026-12-${id}T20:00Z`, league: { slug: "por.1", name: "Liga" }, competitions: [{ status: { type: { state } }, competitors: own === "home" ? [side("home", "1929", "Benfica", h), side("away", "2994", "Braga", a)] : [side("home", "2994", "Braga", h), side("away", "1929", "Benfica", a)] }] });
test("a página da equipa lê jogos, forma e as nossas apostas nela", () => {
  const games = readTeamGames([event("10", "post", { value: 2 }, { value: 0 }), event("15", "post", { value: 1 }, { value: 1 }, "away"), event("20", "post", { value: 3 }, { value: 1 }, "away"), event("29", "pre")], { id: "1929" }, "", new Map());
  assert.deepEqual(teamForm(games).map((f) => f.resultado), ["V", "E", "D"]);
  assert.equal(games[3].pontos, null);
  const fav = { name: "Benfica", slug: "benfica", country: "por", id: "1929" } as Parameters<typeof teamSource>[0], pick = (matchId: string, match: string) => ({ day: "2026-12-10", tier: "normais" as const, matchId, match, kickoff: "2026-12-10T20:00:00Z", market: "1", title: "x", probability: 0.7, odds: 1.4, won: true });
  assert.deepEqual(teamPicks(fav, [{ futebol: [pick("10", "Benfica – Braga"), pick("77", "SL Benfica B – Porto B"), pick("78", "Sporting CP – Benfica")], destaques: [], modalidades: [] } as never], games).map((p) => p.matchId).sort(), ["10", "78"]);
  assert.deepEqual(teamSource(fav), { prova: "futebol", equipa: "1929" });
  assert.deepEqual(teamSource({ ...fav, country: "m-nba", id: undefined, logo: "https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/ny.png" } as typeof fav), { prova: "nba", equipa: "ny" });
});
