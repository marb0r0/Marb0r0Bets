import assert from "node:assert/strict";
import test from "node:test";
import { bestPrices, closings } from "./handlers/casas.ts";
import { withLineups } from "./onzes.ts";
import type { MatchView } from "../src/lib/football.ts";
import type { SavedPick } from "../src/lib/day-picks.ts";
import type { Store } from "./memoria.ts";
import type { TeamProfile } from "../src/lib/team-profile.ts";
import { apiSportsPlaces, askApi, lastRefusal } from "./api-sports.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
const now = Date.parse("2026-12-27T19:00:00Z"), ids = Array.from({ length: 11 }, (_, i) => String(i + 1)), POS = ["G", "LB", "CD", "CD", "RB", "CM", "CM", "CM", "LW", "F", "RW"];
const profile = (id: string): TeamProfile => ({ id, jogos: 5, xgf: 1.5, xga: 1, dom: 0.5, onzes: 5, titulares: ids.map((p, i) => [p, `Jogador ${p}`, POS[i], 5]) });
const match = { id: "7", leagueId: "por.1", home: "Benfica", away: "Braga", kickoff: "2026-12-27T20:00:00Z", phase: "pre", homeXg: 2, awayXg: 1, homeTeam: { id: "a", logo: null }, awayTeam: { id: "b", logo: null } } as unknown as MatchView;
const roster = (id: string, list: string[]) => ({ team: { id }, roster: list.map((p) => ({ starter: true, athlete: { id: p } })) });
const tools = (away: string[]) => ({ now, store: memory(), profiles: async () => ({ a: profile("a"), b: profile("b") }), weight: async () => null, summary: async () => ({ rosters: [roster("a", ids), roster("b", away)] }) });

test("o onze oficial diz quem falta e só conta quando está completo", async () => {
  const [m] = await withLineups([match], tools([...ids.slice(0, 8), "91", "92", "93"]));
  assert.equal(m.baixas?.onze, true);
  assert.equal(m.baixas!.casa.lista.length, 0);
  assert.equal(m.baixas!.fora.ataque, 1);
  assert.deepEqual(m.baixas!.fora.lista.map((a) => a.nome), ["Jogador 9", "Jogador 10", "Jogador 11"]);
  assert.equal((await withLineups([match], tools(ids.slice(0, 9))))[0], match);
  assert.equal((await withLineups([{ ...match, kickoff: "2026-12-27T23:00:00Z" }], tools(ids)))[0].baixas, undefined);
});
test("o melhor preço de cada escolha pede-se uma vez e fica guardado", async () => {
  const pick: SavedPick = { day: "2026-12-27", tier: "normais", matchId: "7", match: "Benfica – Braga", kickoff: "2026-12-27T20:00:00Z", market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.75, odds: 1.33 };
  const asked: string[] = [], book = (name: string, odd: string) => ({ name, bets: [{ name: "Goals Over/Under", values: [{ value: "Over 1.5", odd }] }] });
  const fetcher = (async (url: string) => { asked.push(url); return new Response(JSON.stringify({ response: url.includes("fixtures") ? [{ fixture: { id: 5, date: pick.kickoff }, teams: { home: { name: "Benfica" }, away: { name: "SC Braga" } } }] : [{ bookmakers: [book("Betano", "1.35"), book("Bwin", "1.40")] }] })); }) as unknown as typeof fetch;
  const store = memory(), first = await bestPrices({ key: "k", fetcher, now, store }, [pick]);
  assert.deepEqual(first["7|Over 1,5"], { casa: "Bwin", odd: 1.4, licenca: true });
  const count = asked.length;
  assert.deepEqual(await bestPrices({ key: "k", fetcher, now: now + 5 * 60_000, store }, [pick]), first);
  assert.equal(asked.length, count);
});
test("se o plano recusa a tabela, não se volta a pedir", async () => {
  const store = memory(); let asked = 0;
  await store.set("handball|2026-12-27", { em: now, events: [], ligas: [[1, 2026, "andebol"], [2, 2026, "andebol"]] }, 60);
  const fetcher = (async () => { asked += 1; return new Response(JSON.stringify({ errors: { plan: "Free plans do not have access to this season" }, response: [] })); }) as unknown as typeof fetch;
  assert.deepEqual(await apiSportsPlaces("handball", { key: "k", now, store, fetcher }), []);
  await apiSportsPlaces("handball", { key: "k", now, store, fetcher });
  assert.equal(asked, 1);
});

test("perto do início lê-se outra vez e fica a hipótese das casas como odd de fecho", async () => {
  const pick: SavedPick = { day: "2026-12-27", tier: "normais", matchId: "7", match: "Benfica – Braga", kickoff: "2026-12-27T20:00:00Z", market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.75, odds: 1.33 };
  let asked = 0, over = "1.40";
  const fetcher = (async (url: string) => { asked += 1; return new Response(JSON.stringify({ response: url.includes("fixtures") ? [{ fixture: { id: 5, date: pick.kickoff }, teams: { home: { name: "Benfica" }, away: { name: "Braga" } } }] : [{ bookmakers: [{ name: "Betano", bets: [{ name: "Goals Over/Under", values: [{ value: "Over 1.5", odd: over }, { value: "Under 1.5", odd: "3.00" }] }] }] }] })); }) as unknown as typeof fetch;
  const start = Date.parse(pick.kickoff), at = (minutes: number, store: Store) => bestPrices({ key: "k", fetcher, now: start - minutes * 60_000, store }, [pick]);
  const store = memory();
  await at(180, store);
  assert.deepEqual(await closings({ key: "k", store }), {}, "tão cedo ainda não é a odd de fecho");
  over = "1.30";
  const count = asked;
  await at(60, store);
  assert.equal(asked, count);
  assert.equal((await at(30, store))["7|Over 1,5"].odd, 1.3);
  const close = (await closings({ key: "k", store }))["7|Over 1,5"];
  assert.ok(close.p > 0.7 && close.p < 0.75, String(close.p));
  const after = asked;
  await at(10, store);
  assert.equal(asked, after, "a segunda leitura faz-se uma só vez");
  await bestPrices({ key: "k", fetcher, now: start + 3 * 3_600_000, store }, []);
  assert.ok((await closings({ key: "k", store }))["7|Over 1,5"], "fica guardada até a recolha a ler");
});

test("quando a fonte das odds recusa, diz-se porquê, descansa-se e o jogo não fica dado como lido", async () => {
  const pick: SavedPick = { day: "2026-12-27", tier: "normais", matchId: "7", match: "Benfica – Braga", kickoff: "2026-12-28T01:00:00Z", market: "Over 1,5", title: "Mais de 1,5 golos", probability: 0.75, odds: 1.33 };
  let asked = 0, down = true;
  const fetcher = (async (url: string) => { asked += 1; return Response.json(down ? { errors: { access: "Your account is suspended, key 0123456789abcdef0123456789abcdef" }, response: [] } : { response: url.includes("fixtures") ? [{ fixture: { id: 66, date: pick.kickoff }, teams: { home: { name: "Benfica" }, away: { name: "SC Braga" } } }] : [{ bookmakers: [{ name: "Betano", bets: [{ name: "Goals Over/Under", values: [{ value: "Over 1.5", odd: "1.40" }] }] }] }] }); }) as unknown as typeof fetch;
  const store = memory();
  assert.deepEqual(await bestPrices({ key: "k", fetcher, now, store }, [pick]), {});
  const why = await lastRefusal("football");
  assert.ok(why?.texto.startsWith("Your account is suspended") && !why.texto.includes("0123456789abcdef"));
  assert.deepEqual(await askApi("football", "x", 90, { key: "k", fetcher, now: now + 60_000 }), { error: "indisponivel" });
  assert.equal(asked, 1, "não insiste");
  down = false;
  assert.equal((await bestPrices({ key: "k", fetcher, now: now + 50 * 60_000, store }, [pick]))["7|Over 1,5"]?.odd, 1.4);
});
