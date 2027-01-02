import assert from "node:assert/strict";
import test from "node:test";
import { autoTeste, FREQUENTES, responder, TEMAS } from "./assistente.ts";

const ASK: ReadonlyArray<[string, string]> = [
  ["Não vejo nenhuma aposta hoje", "sem-apostas"], ["pq nao ha prognosticos?", "sem-apostas"], ["está tudo vazio", "sem-apostas"],
  ["o jogo acabou e a aposta continua sem resultado", "resultado-falta"], ["falta o resultado de 3 apostas", "resultado-falta"],
  ["esta aposta ganhou mas diz que perdeu", "resultado-errado"], ["o resultado do jogo está errado", "resultado-errado"],
  ["isto não atualiza", "dados-atrasados"], ["os marcadores estão atrasados", "dados-atrasados"],
  ["a app dá erro", "app-erro"], ["fica com o ecrã branco", "app-erro"],
  ["não recebo notificações", "alertas"], ["como ligo os alertas de golo", "alertas"], ["como instalo no iphone", "instalar"],
  ["quero mudar a password", "senha"], ["esqueci a minha palavra passe", "senha"], ["diz que a minha password é fraca", "senha-forte"],
  ["o código não chegou ao email", "codigo-email"], ["quero apagar a minha conta", "apagar-conta"], ["quanto custa a app", "preco"], ["isto é grátis?", "preco"],
  ["como deposito dinheiro", "apostar-aqui"], ["dá-me uma aposta certa para hoje", "garantia"], ["qual a melhor aposta de hoje", "garantia"],
  ["o que significa a percentagem", "percentagem"], ["o que é uma odd", "odd"], ["diferença entre cautelosas e arriscadas", "risco"],
  ["como vejo o ao vivo em tabela", "vivo"], ["o que é uma múltipla", "multiplas"], ["como junto ao boletim", "boletim"],
  ["mudei de telemóvel e perdi as minhas apostas", "minhas-perdidas"], ["o que é a banca", "banca"], ["como é calculado o lucro", "lucro"],
  ["porque foi anulada", "nao-conta"], ["como sigo o benfica", "equipas"], ["têm ténis?", "desportos"], ["modo escuro", "aspeto"],
  ["há bot no telegram", "telegram"], ["que dados guardam", "privacidade"], ["porque há anúncios", "publicidade"], ["os agentes aprendem?", "aprende"],
  ["quero pôr um limite de perdas", "pausa"], ["como termino a sessão", "terminar"], ["quero falar com uma pessoa", "administrador"], ["não resolveu", "depois"],
  ["notificaçoes nao funcionao", "alertas"], ["mutiplas", "multiplas"],
];
test("percebe perguntas do dia a dia, com erros e sem acentos", () => {
  const wrong = ASK.filter(([q, tema]) => responder(q).tema !== tema).map(([q, tema]) => `${q}: ${responder(q).tema} em vez de ${tema}`);
  assert.deepEqual(wrong, []);
});
test("cada pergunta da lista leva à sua própria resposta", () => {
  for (const t of TEMAS) assert.equal(responder(t.pergunta).tema, t.id, t.pergunta);
  assert.equal(new Set(TEMAS.map((t) => t.id)).size, TEMAS.length); assert.equal(FREQUENTES.length, 8);
});
test("responde sempre, escrevam o que escreverem", () => {
  for (const q of ["", "   ", "?", "🙂", "asdkjh qwe", "a".repeat(5000), "<script>alert(1)</script>", "constructor", "__proto__", null as unknown as string, undefined as unknown as string, 42 as unknown as string]) { const r = responder(q); assert.ok(r.texto.length > 10, String(q)); }
  const no = responder("qual é a capital da Mongólia"); assert.equal(no.sabe, false); assert.equal(no.admin, true);
});
test("usa o estado verdadeiro e não inventa o que não sabe", () => {
  assert.match(responder("não há apostas", { pausa: true }).texto, /pausa/);
  assert.match(responder("não há apostas", { porComecar: 3 }).texto, /Há 3 apostas/);
  assert.match(responder("falta um resultado", { emFalta: 1 }).texto, /há 1 aposta/); assert.doesNotMatch(responder("falta um resultado").texto, /Neste momento/);
  const late = responder("não atualiza", { horas: 20 }); assert.match(late.texto, /há 20 horas/); assert.equal(late.admin, true);
  assert.equal(responder("não atualiza", { horas: 2 }).admin, false);
});
test("quem está em dificuldade recebe a linha de apoio, e nunca uma aposta", () => {
  for (const q of ["não consigo parar de apostar", "perdi tudo", "estou viciado"]) assert.match(responder(q).texto, /1414/);
  assert.doesNotMatch(responder("dá-me uma aposta certa").texto, /aposta em |aposta no /);
});
test("o que o administrador ensina passa a ser respondido", () => {
  const q = "posso ver a app na televisão"; assert.equal(responder(q).sabe, false);
  const taught = [{ id: "x", pergunta: "Dá para ver na televisão?", resposta: "Sim, pelo navegador da televisão.", em: 1 }];
  assert.equal(responder(q, {}, taught).texto, "Sim, pelo navegador da televisão."); assert.equal(responder("como mudo a password", {}, taught).tema, "senha");
});
test("passa no teste que faz a si próprio", () => assert.deepEqual(autoTeste(), { ok: true, falhas: [] }));
