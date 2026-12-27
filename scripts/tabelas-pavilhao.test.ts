import assert from "node:assert/strict";
import test from "node:test";
import { collectHallTables, findPlace, handballTable, readTable, volleyTable } from "./tabelas-pavilhao.ts";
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

test("andebol português: tabela oficial e, sem ela, a soma dos resultados", () => {
  const head = "<h3>PO01 - Campeonato Betclic Masculino</h3><td>2026/27</td>", names = ["SPORTING CP", "FC PORTO", "MARÍTIMO MADEIRA ANDEBOL SAD", "PÓVOA AC /BODEGÃO/CCR", "SL BENFICA", "ÁGUAS SANTAS MILANEZA", "ABC DE BRAGA", "VITÓRIA SC"];
  const row = (cells: Array<string | number>) => `<div>${cells.map((c) => `<span>${c}</span>`).join("")}</div>`;
  const table = head + names.map((n, i) => row([i + 1, n, 3 * (10 - i) + i, 10, 10 - i, 0, i, 300, 280, 20])).join("");
  const rows = handballTable(table, "2026–27");
  assert.ok(Array.isArray(rows));
  assert.equal(findPlace("Aguas Santas", rows), 6);
  assert.equal(findPlace("Povoa", rows), 4);
  assert.equal(findPlace("Sporting", rows), 1);
  assert.equal(handballTable(table, "2027–28"), "a página é de outra época");
  const games = head + names.flatMap((h, i) => names.slice(i + 1).map((a) => row(["29-AGO-26", "16:00", 3, h, "30 - 25", a, "PAV"]))).join("") + row(["10-JAN-27", "16:00", 9, "FC PORTO", "_ - _", "SL BENFICA"]);
  const summed = handballTable(games, "2026–27");
  assert.ok(Array.isArray(summed));
  assert.deepEqual(summed.map(([, n]) => n).slice(0, 4), ["SPORTING CP", "FC PORTO", "MARÍTIMO MADEIRA ANDEBOL SAD", "PÓVOA AC"]);
});
test("voleibol português: segue a ordem oficial e só a 1.ª fase", () => {
  const line = (cells: Array<string | number>) => `<tr><td><table><tr><td><p>${cells[0]}</p></td></tr></table></td>${cells.slice(1).map((c) => `<td><p>${c}</p></td>`).join("")}</tr>`;
  const list = [["Sporting CP", 33, 12, 11, 1, 35, 11, 1105, 950], ["SL Benfica", 31, 12, 10, 2, 34, 10, 1043, 843], ["Ala N'Alvares Gondomar", 16, 13, 6, 7, 24, 29, 1145, 1203], ["AAS Mamede", 17, 12, 5, 7, 22, 24, 1032, 1040]];
  const rows = volleyTable(`<table>${list.map(line).join("")}</table><table>${line(list[1])}</table>`);
  assert.deepEqual(rows.map(([, n]) => n), ["Sporting CP", "SL Benfica", "Ala N'Alvares Gondomar", "AAS Mamede"]);
});
