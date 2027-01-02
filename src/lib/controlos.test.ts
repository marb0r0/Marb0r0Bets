import assert from "node:assert/strict";
import test from "node:test";
import { codeAt, matchingStep, validKey } from "../../server/codigo.ts";
import { HIDEABLE as SERVER_HIDEABLE } from "../../server/acessos.ts";
import { codeFor, codeWorks, grouped, newKey } from "./chave-codigo.ts";
import { HIDEABLE, NO_CONTROLS, pageHidden } from "./controlos.ts";

test("as páginas escondidas somem aos utilizadores e nunca ao administrador", () => {
  const c = { ...NO_CONTROLS, esconder: ["multiplas"] };
  assert.deepEqual([pageHidden("Múltiplas", c, false), pageHidden("Múltiplas", c, true), pageHidden("Resultados", { ...c, esconder: ["resultados"] }, false)], [true, false, false]);
  assert.deepEqual([pageHidden("Administração", c, false), pageHidden("Modelos e auditoria", c, false), pageHidden("Administração", c, true)], [true, true, false]);
  assert.deepEqual(HIDEABLE.map((h) => h.id), [...SERVER_HIDEABLE]);
});
test("a chave feita no navegador dá o mesmo código que o servidor", async () => {
  const key = newKey(), now = Date.now();
  assert.ok(validKey(key)); assert.equal(key.length, 32); assert.equal(grouped("ABCDEFGH"), "ABCD EFGH");
  assert.equal(await codeFor(key, now), codeAt(key, Math.floor(now / 30_000)));
  assert.equal(await codeWorks(key, codeAt(key, Math.floor(now / 30_000) - 1), now), true);
  assert.notEqual(matchingStep(key, await codeFor(key, now), now), null);
});
