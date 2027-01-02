import assert from "node:assert/strict";
import test from "node:test";
import { translateProps } from "./jsx-runtime.ts";
import { pt, ptTelegram } from "./texto.ts";

test("mercados e termos aparecem em português de Portugal", () => {
  const cases: Array<[string, string]> = [
    ["Over 2,5", "Mais de 2,5"], ["Under 3,5", "Menos de 3,5"], ["BTTS — Sim", "Ambas marcam"], ["BTTS — Não", "Ambas marcam: Não"],
    ["DNB Casa", "Casa (empate anula)"], ["Fora 0.0 (DNB)", "Fora (empate anula)"], ["AH Casa -1,5", "Handicap Casa -1,5"],
    ["Casa over 1,5", "Casa: mais de 1,5"], ["Cantos Over 8,5", "Cantos: mais de 8,5"], ["Casa Remates Enq. Over 3,5", "Casa, remates enquadrados: mais de 3,5"],
    ["Ritmo live", "Ritmo ao vivo"], ["Pré live", "Pré live"], ["Placar", "Resultado"], ["agentes autônomos", "agentes autónomos"],
    ["Edge insuficiente", "Vantagem insuficiente"], ["a stake reduzido", "a aposta reduzida"], ["Fusão Prior", "Fusão ponto de partida"],
    ["12/22 - 7:00 PM EST", ""], ["HT", "Intervalo"], ["End of 1st Quarter", "Fim do 1.º período"], ["10:32 - 2nd", "2.º período, 10:32"],
    ["2nd Set", "2.º set"], ["2nd", "2.º período"], ["57.3 - 3rd", "3.º período, 57,3 s"], ["57,3 - 3rd", "3.º período, 57,3 s"], ["0.0 - 3rd", "Fim do 3.º período"], ["3.º período, 57,3 s", "3.º período, 57,3 s"],
    ["4:30 - OT", "Prolongamento, 4:30"], ["8.1 - 2OT", "2.º prolongamento, 8,1 s"], ["End of OT", "Fim do prolongamento"],
  ];
  for (const [from, to] of cases) assert.equal(pt(from), to, from);
});

test("vírgula decimal sem estragar versões, horas nem milhares", () => {
  assert.equal(pt("odd 1.85"), "odd 1,85");
  assert.equal(pt("v1.0.2"), "v1.0.2");
  assert.equal(pt("20:45"), "20:45");
  assert.equal(pt("50.000 simulações"), "50.000 simulações");
});

test("nomes de equipas e comandos do bot não mudam", () => {
  for (const name of ["Liverpool", "Sporting CP", "Edgeworth FC", "/live", "/picks"]) assert.equal(pt(name), name);
});

test("o runtime traduz filhos e rótulos, mas não o que se escreve", () => {
  assert.deepEqual(translateProps("b", { children: ["Over 2,5", 1.5, 3], title: "Edge" }), { children: ["Mais de 2,5", "1,5", 3], title: "Vantagem" });
  const area = { children: "live", placeholder: "x" };
  assert.equal(translateProps("textarea", area), area);
  const own = { children: "live", translate: "no" };
  assert.equal(translateProps("span", own), own);
});

test("a mensagem do Telegram continua a ser MarkdownV2 válido", () => {
  const out = ptTelegram("*GREEN* Casa 0\\.0 \\(DNB\\) @ 1\\.85 /live [app](https://x.pt/?tab=live)");
  assert.equal(out, "*GANHA* Casa \\(empate anula\\) @ 1,85 /live [app](https://x.pt/?tab=live)");
});

test("clubes, seleções e provas ficam como se escrevem em Portugal", () => {
  const cases: Array<[string, string]> = [
    ["FC Famalicao", "FC Famalicão"], ["Vitória de Guimaraes – Maritimo", "Vitória de Guimarães – Marítimo"], ["Bayern Munich vence", "Bayern de Munique vence"], ["Valencia – Sevilla", "Valência – Sevilha"],
    ["Spain vs Jordan", "Espanha vs Jordânia"], ["AFC Champions League Elite", "Liga dos Campeões da Ásia Elite"], ["Champions League", "Liga dos Campeões"], ["Coupe de France", "Taça de França"],
  ];
  for (const [from, to] of cases) assert.equal(pt(from), to, from);
  for (const name of ["Jordan Pickford", "Enner Valencia", "Paris Saint-Germain", "Premier League", "Twin Spin", "Fernando Guimaraesinho", "Fountain Gate"]) assert.equal(pt(name), name);
});

