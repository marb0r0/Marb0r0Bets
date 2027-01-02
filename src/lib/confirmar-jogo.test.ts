import assert from "node:assert/strict";
import test from "node:test";
import { confirmUrl } from "./confirmar-jogo.ts";

const GAME = { id: "401892106", casa: "Sydney FC", fora: "Brisbane Roar FC", inicio: "2027-01-02T08:40Z" };
test("confirmar o jogo: futebol da ESPN abre a página do jogo, o resto procura pelo nome e pelo dia", () => {
  assert.equal(confirmUrl(GAME), "https://www.espn.com/soccer/match/_/gameId/401892106");
  assert.equal(decodeURIComponent(confirmUrl({ ...GAME, id: "om-aus-1-x" })), "https://www.google.com/search?q=Sydney FC Brisbane Roar FC 2 de janeiro de 2027");
  assert.match(confirmUrl({ ...GAME, sport: "basketball" }), /^https:\/\/www\.google\.com\/search/);
  assert.match(confirmUrl({ ...GAME, id: "x", casa: "A & B", inicio: "" }), /q=A%20%26%20B%20Brisbane%20Roar%20FC$/);
});
