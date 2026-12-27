import assert from "node:assert/strict";
import test from "node:test";
import { accepts } from "../../server/telegram-inscritos.ts";
import type { LiveTip } from "./conversa.ts";
import { againstBooks, realReturn, sinceText, type SavedPick } from "./day-picks.ts";
import { groupedCompetitions } from "./provas-por-pais.ts";
import { chooseTeams } from "./telegram-escolhas.ts";
import type { TelegramSubscriberPrefs } from "./telegram-alerts.ts";
import { zoneOf } from "./team-data.ts";

const pick = (part: Partial<SavedPick>): SavedPick => ({ day: "2026-12-26", tier: "normais", matchId: "1", match: "A – B", kickoff: "2026-12-26T15:00Z", market: "1", title: "A vence", probability: 0.7, odds: 1.5, ...part });
test("diz desde quando há registo em vez de inventar 60 dias", () => {
  assert.equal(sinceText([pick({ day: "2026-12-25" }), pick({})], "2026-12-27"), "Desde 25 de dezembro");
  assert.equal(sinceText([pick({ day: "2026-10-20" })], "2026-12-27"), "Últimos 60 dias");
});
test("o ganho só conta as que tinham odd de uma casa", () => {
  const r = realReturn([pick({ won: true, casa: true }), pick({ won: false, casa: true }), pick({ won: true, odds: 9 }), pick({})]);
  assert.deepEqual([r.casos, r.semOdd, r.porEuro], [2, 1, -0.25]);
  const duel = againstBooks([{ ...pick({ won: true, probability: 0.8 }), mercado: 0.6 }, pick({ won: true })]);
  assert.ok(duel.casos === 1 && duel.nosso < duel.casas);
});
test("no bot, quem escolhe equipas recebe só essas, em qualquer campeonato", () => {
  const base: TelegramSubscriberPrefs = { chatId: "123456", active: true, preMatch: true, live: true, minEv: 0, leagues: [], updatedAt: "", ligas: "portugal" };
  const own = chooseTeams(base, "Benfica, Lakers", "2026-12-27T00:00:00Z"), tip = (match: string, more: object = {}) => ({ match, matchId: "9", market: "1X", ...more }) as unknown as LiveTip;
  assert.deepEqual(own.equipas, ["Benfica", "Lakers"]);
  assert.deepEqual([accepts(own, tip("Benfica – Braga")), accepts(own, tip("Los Angeles Lakers – Boston Celtics", { sport: "basketball" })), accepts(own, tip("Arsenal – Chelsea"))], [true, true, false]);
  assert.equal(chooseTeams(own, "todas", "").equipas, undefined);
  assert.equal(chooseTeams(own, "", ""), own);
});
test("as provas ficam por país e as cores da tabela vêm da nota da fonte", () => {
  const groups = groupedCompetitions([{ id: "eng.2", name: "Championship" }, { id: "por.1", name: "Liga Portugal" }, { id: "por.2", name: "Liga 2" }, { id: "fifa.world", name: "Mundial" }]);
  assert.deepEqual(groups.map(([g, l]) => [g, l.length]), [["Mais procuradas", 1], ["Portugal", 1], ["Inglaterra", 1], ["Seleções e Mundial", 1]]);
  assert.deepEqual([zoneOf("Champions League qualifying"), zoneOf("Relegation"), zoneOf("Relegation playoff"), zoneOf("")], ["champions", "descida", "playoff", null]);
});
