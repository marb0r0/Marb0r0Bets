import assert from "node:assert/strict";
import test from "node:test";
import { timelineLinePt, timelineTextPt } from "./timeline-text.ts";

test("translates the events ESPN publishes in English", () => {
  assert.equal(
    timelineTextPt("Goal! Famalicão 3, FC Porto 3. Óscar Aranda (Famalicão) right footed shot from the centre of the box to the bottom right corner. Assisted by Rodrigo Pinheiro with a cross."),
    "Golo! Famalicão 3, FC Porto 3. Óscar Aranda (Famalicão). Assistência de Rodrigo Pinheiro."
  );
  assert.equal(timelineTextPt("Substitution, FC Porto. Francisco Moura replaces Zaidu Sanusi."), "Substituição (FC Porto): entra Francisco Moura, sai Zaidu Sanusi.");
  assert.equal(timelineTextPt("Alberto Costa (FC Porto) is shown the yellow card for a bad foul."), "Cartão amarelo para Alberto Costa (FC Porto).");
  assert.equal(timelineTextPt("Pedro Santos (FC Famalicao) Yellow Card at 64'"), "Cartão amarelo para Pedro Santos (FC Famalicao).");
  assert.equal(timelineTextPt("George Abbott (Mansfield Town) Goal at 30'"), "Golo de George Abbott (Mansfield Town).");
  assert.equal(timelineTextPt("X (Braga) Goal - Header at 45'+2'"), "Golo de cabeça de X (Braga).");
  assert.equal(timelineTextPt("X (Braga) Own Goal at 12'"), "Autogolo de X (Braga).");
  assert.equal(timelineTextPt("First Half ends, Benfica 1, Porto 0."), "Fim da 1.ª parte.");
});

test("keeps unknown text and never repeats the team", () => {
  assert.equal(timelineTextPt("Attempt missed."), "Attempt missed.");
  assert.equal(timelineLinePt("Substitution, FC Porto. A replaces B.", "FC Porto"), "Substituição (FC Porto): entra A, sai B.");
  assert.equal(timelineLinePt("Goal! Famalicão 1, Rio Ave 0. X (Famalicão) header.", "FC Famalicao"), "Golo! Famalicão 1, Rio Ave 0. X (Famalicão).");
  assert.equal(timelineLinePt("Attempt missed.", "Benfica"), "Attempt missed. (Benfica)");
});
