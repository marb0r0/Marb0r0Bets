import assert from "node:assert/strict";
import test from "node:test";
import { collectHallTables, findPlace, readTable } from "./tabelas-pavilhao.ts";
import type { PlacesFile } from "../src/lib/lugares.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";

const teams = ["Itas Trentino", "Sir Safety Perugia", "Cucine Lube Civitanova", "Gas Sales Piacenza", "Allianz Milano", "Cisterna Volley"];
const html = (when: string) => `<table class="infobox"><tr><th>Season</th></tr></table><table class="wikitable"><tbody><tr><th>Pos</th><th>Team<div><ul><li>v</li></ul></div></th><th><abbr>Pld</abbr></th><th>Pts</th></tr>${teams.map((t, i) => `<tr><td>${i + 1}</td><th scope="row"><a href="#">${t}</a>${i ? "" : " (Q)<sup>[a]</sup>"}</th><td>11</td><td>${30 - i}</td></tr>`).join("")}</tbody></table><div>Updated to match(es) played on ${when}. Source: Lega</div>`;

test("lê a tabela com a data e recusa a que não a tem", () => {
  const table = readTable(html("26 December 2026"));
  assert.equal(table?.linhas.length, 6);
  assert.deepEqual(table?.linhas[0], [1, "Itas Trentino"]);
  assert.equal(new Date(table!.ate).toISOString().slice(0, 10), "2026-12-26");
  assert.equal(readTable(html("26 December 2026").replace(/Updated to.*played on/, "Ends on")), null);
});
test("só dá o lugar a um nome que não engana", () => {
  const rows = readTable(html("26 December 2026"))!.linhas;
  assert.equal(findPlace("Perugia", rows), 2);
  assert.equal(findPlace("Lube Civitanova", rows), 3);
  assert.equal(findPlace("Cisterna", rows), 6);
  assert.equal(findPlace("Milano 2", rows), null);
  assert.equal(findPlace("Modena", rows), null);
});
test("a recolha põe os lugares dos jogos de agora e larga uma tabela antiga", async () => {
  const run = async (when: string) => {
    const files = new Map<string, unknown>([["lugares.json", { em: "", equipas: { "voleibol|Velha": [1, 9, "voleibol"], "360": [2, 20, "eng.1"] }, lidas: {} }]]);
    const fetcher = (async (url: string) => {
      const q = new URL(url).searchParams;
      if (q.get("action") === "query") return Response.json({ query: { pages: q.get("titles")!.split("|").map((title) => ({ title, ...(title === "2026–27 SuperLega" ? {} : { missing: true }) })) } });
      return Response.json({ parse: { title: q.get("page"), text: html(when) } });
    }) as unknown as typeof fetch;
    await collectHallTables({ read: <T,>(n: string, f: T) => (files.has(n) ? (files.get(n) as T) : f), write: (n, v) => { files.set(n, v); }, now: new Date("2026-12-27T18:00:00Z"), log: () => undefined, pause: async () => undefined, fetcher, events: [{ leagueKey: "voleibol", competition: "SuperLega, Itália", home: "Perugia", away: "Milano" } as MultiSportEvent] });
    return (files.get("lugares.json") as PlacesFile).equipas;
  };
  assert.deepEqual(await run("26 December 2026"), { "360": [2, 20, "eng.1"], "voleibol|Perugia": [2, 6, "voleibol"], "voleibol|Milano": [5, 6, "voleibol"] });
  assert.deepEqual(await run("26 November 2026"), { "360": [2, 20, "eng.1"] });
});
