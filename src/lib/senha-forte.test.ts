import assert from "node:assert/strict";
import test from "node:test";
import { isStrong, strengthOf } from "./senha-forte.ts";

test("recusa as palavras-passe que se adivinham", () => {
  for (const bad of ["", "a", "abc123", "12345678", "1234567890123456", "password", "P4ssw0rd!", "Benfica2024!", "qwertyuiop", "aaaaaaaaaaaaaaaa", "abababababab", "Marb0r0Bets", "portugal1", "Ronaldo7!", "janeiro2027", "sportingsporting", "Benfica1904"]) assert.equal(isStrong(bad), false, `${bad}: ${JSON.stringify(strengthOf(bad))}`);
});
test("aceita as fortes, com símbolos ou só com palavras compridas", () => {
  for (const good of ["kT7#mq2Zw", "girafa-lua-tijolo", "o meu cão come papel", "xk3vbp9rtw2", "abcd-k7mn-wq4z-9tfp"]) assert.equal(isStrong(good), true, `${good}: ${JSON.stringify(strengthOf(good))}`);
});
test("o nome, o username e o email não ajudam", () => {
  const me = ["rita_sousa27", "Rita Sousa", "rita.sousa@example.com"];
  for (const bad of ["RitaSousa!27", "r1ta.sousa.99", "ritasousa-rita"]) { assert.equal(isStrong(bad, me), false, bad); assert.match(strengthOf(bad, me).dica, /nome/); }
  assert.equal(isStrong("girafa-lua-tijolo", me), true);
});
test("diz sempre o que falta quando não chega, e nada quando chega", () => {
  for (const p of ["a", "abcdefgh", "benfica12", "zvktrmpw", "zvktrm12"]) { const s = strengthOf(p); assert.ok(s.nivel >= 3 ? !s.dica : s.dica && s.nome, `${p} ${JSON.stringify(s)}`); }
  assert.equal(strengthOf("").nivel, 0);
});
