import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_FEED, type LiveTip } from "../src/lib/conversa.ts";
import { pulseOf } from "./conversa.ts";
import type { Store } from "./memoria.ts";
import { clockNeeded, DAY_CPU, FAST, nextDelay, runTick, SLOW, startClock, type ClockState, type Tick } from "./relogio.ts";

const memory = (): Store => { const kept = new Map<string, string>(); return { get: async <T,>(k: string) => (kept.has(k) ? (JSON.parse(kept.get(k)!) as T) : null), set: async (k, v) => { kept.set(k, JSON.stringify(v)); } }; };
const NOON = Date.parse("2026-12-28T16:00:00Z"), cheap = { cpu: 10, custo: 0.1 };
const setup = () => { const store = memory(), sent: Array<{ tick: Tick; seconds: number }> = []; return { store, sent, send: async (tick: Tick, seconds: number) => { sent.push({ tick, seconds }); } }; };

test("o passo é de um minuto com jogos a decorrer e mais lento sem nada para ver", () => {
  assert.equal(nextDelay({ ativo: true, proximo: null }, cheap, NOON), FAST);
  assert.equal(nextDelay(null, cheap, NOON), FAST);
  assert.equal(nextDelay({ ativo: false, proximo: null }, cheap, NOON), SLOW);
  assert.equal(nextDelay({ ativo: false, proximo: NOON + 240_000 }, cheap, NOON), 240);
  assert.equal(nextDelay({ ativo: false, proximo: NOON + 5_000 }, cheap, NOON), FAST);
});

test("o relógio nunca gasta mais do que a sua parte do plano gratuito", () => {
  assert.equal(nextDelay({ ativo: true, proximo: null }, { cpu: DAY_CPU, custo: 0.1 }, NOON), SLOW);
  for (const custo of [0.1, 0.3, 1, 3]) {
    let now = Date.parse("2026-12-28T00:00:00Z"), cpu = 0;
    while (now < Date.parse("2026-12-29T00:00:00Z")) { cpu += custo; now += nextDelay({ ativo: true, proximo: null }, { cpu, custo }, now) * 1000; }
    assert.ok(cpu <= Math.max(DAY_CPU * 1.02, (86_400 / SLOW + 1) * custo), `${custo}: ${cpu}`);
  }
});

test("qualquer visita põe o relógio a andar, e só uma vez", async () => {
  const { store, sent, send } = setup(), env = { store, send, ready: true, versao: "a", now: NOON };
  assert.equal(await startClock(env), "começou");
  assert.equal(await startClock({ ...env, now: NOON + 60_000 }), "anda");
  assert.equal(sent.length, 1);
  assert.equal(await startClock({ ...env, now: NOON + 600_000 }), "começou");
  assert.equal(await startClock({ ...env, ready: false }), "sem memória");
});

test("cada volta marca a seguinte e uma versão nova da app substitui a antiga", async () => {
  const { store, sent, send } = setup(), work = async () => ({ ativo: true, proximo: null });
  await startClock({ store, send, ready: true, versao: "a", id: () => "velho", now: NOON });
  assert.equal(await runTick({ fio: "velho", volta: 1 }, work, { store, send, now: NOON + 5000, cpu: () => 0.1, versao: "a" }), FAST);
  assert.deepEqual(sent.at(-1), { tick: { fio: "velho", volta: 2 }, seconds: FAST });
  assert.equal((await store.get<ClockState>("estado"))?.voltas, 1);
  assert.equal(await runTick({ fio: "velho", volta: 1 }, work, { store, send, now: NOON + 9000, cpu: () => 0.2 }), "parou", "o mesmo recado entregue duas vezes");
  assert.equal(await startClock({ store, send, ready: true, versao: "b", id: () => "novo", now: NOON + 10_000 }), "começou");
  let worked = false;
  assert.equal(await runTick({ fio: "velho", volta: 2 }, async () => { worked = true; return null; }, { store, send, now: NOON + 65_000, cpu: () => 0.2 }), "parou");
  assert.equal(worked, false);
  assert.equal((await store.get<ClockState>("estado"))?.fio, "novo");
});

test("a versão nova que entra a meio de uma volta não é desfeita pela antiga", async () => {
  const { store, sent, send } = setup();
  await startClock({ store, send, ready: true, versao: "a", id: () => "velho", now: NOON });
  const before = sent.length;
  const done = await runTick({ fio: "velho", volta: 1 }, async () => { await startClock({ store, send, ready: true, versao: "b", id: () => "novo", now: NOON + 6000 }); return null; }, { store, send, now: NOON + 8000, cpu: () => 0.2 });
  assert.equal(done, "parou");
  assert.equal(sent.length, before + 1);
  assert.equal((await store.get<ClockState>("estado"))?.fio, "novo");
});

test("uma volta que falha não para o relógio, e a memória perdida também não", async () => {
  const { store, sent, send } = setup();
  assert.equal(await runTick({ fio: "x", volta: 7 }, async () => { throw new Error("fonte em baixo"); }, { store, send, now: NOON, cpu: () => 0.2 }), FAST);
  assert.equal(sent[0].tick.volta, 8);
});

test("só a app publicada tem relógio", () => {
  const before = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = "preview";
  assert.equal(clockNeeded("exemplo.app", NOON), false);
  process.env.VERCEL_ENV = "production";
  assert.equal(clockNeeded("exemplo.app", NOON), true);
  assert.equal(clockNeeded("exemplo.app", NOON + 1000), false);
  if (before === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = before;
});

test("só com outras modalidades o passo é de dois minutos", () => {
  assert.equal(nextDelay({ ativo: true, proximo: null, semFutebol: true }, cheap, NOON), 120);
});

test("sabe se há jogos ou apostas a decorrer e quando começa o próximo", () => {
  const at = (minutes: number) => new Date(NOON + minutes * 60_000).toISOString();
  assert.deepEqual(pulseOf(EMPTY_FEED, [{ phase: "in", start: at(-30) }, { phase: "pre", start: at(90) }], NOON), { ativo: true, proximo: NOON + 90 * 60_000 });
  // Um jogo que ficou esquecido na fonte e um que foi adiado não o mantêm acordado.
  assert.deepEqual(pulseOf(EMPTY_FEED, [{ phase: "in", start: at(-600) }, { phase: "pre", start: at(-120) }], NOON), { ativo: false, proximo: null });
  assert.equal(pulseOf({ ...EMPTY_FEED, apostas: [{ kickoff: at(-100) } as LiveTip] }, [], NOON).ativo, true);
});

test("o orçamento guarda-se para a hora dos jogos: à noite o passo é mais curto do que de madrugada", () => {
  const run = (from: string, to: string, state: { now: number; cpu: number }) => { let turns = 0; state.now = Math.max(state.now, Date.parse(from)); while (state.now < Date.parse(to)) { state.cpu += 0.8; turns += 1; state.now += nextDelay({ ativo: true, proximo: null }, { cpu: state.cpu, custo: 0.8 }, state.now) * 1000; } return turns; };
  const state = { now: 0, cpu: 0 }, dawn = run("2026-12-28T00:00:00Z", "2026-12-28T09:00:00Z", state);
  run("2026-12-28T09:00:00Z", "2026-12-28T14:00:00Z", state);
  const night = run("2026-12-28T14:00:00Z", "2026-12-28T23:00:00Z", state);
  assert.ok(night > dawn * 1.6, `${dawn} e ${night}`);
  assert.ok(state.cpu <= DAY_CPU * 1.02);
});

test("de madrugada sem jogos passa a cada meia hora, e a poupança encurta o passo à noite", () => {
  const dawn = Date.parse("2026-12-28T04:00:00Z"), idle = { ativo: false, proximo: null };
  assert.equal(nextDelay(idle, cheap, dawn), 1800);
  assert.equal(nextDelay({ ativo: false, proximo: dawn + 900_000 }, cheap, dawn), 900);
  assert.ok(nextDelay({ ativo: true, proximo: null }, { cpu: 10, custo: 3 }, dawn) <= SLOW);
  // Um dia normal: basquetebol até às 5h, nada até às 12h e futebol até às 23h.
  let now = Date.parse("2026-12-28T00:00:00Z"), cpu = 0, custo = 2, turns = 0, quente: number | undefined;
  while (now < Date.parse("2026-12-29T00:00:00Z")) {
    const hour = new Date(now).getUTCHours(), ball = hour >= 12, on = ball || hour < 5;
    const seconds = nextDelay(on ? { ativo: true, proximo: null, ...(ball ? {} : { semFutebol: true as const }) } : idle, { cpu, custo, quente }, now);
    const cost = seconds > 310 ? 2.2 : 1; // servidor frio ou quente
    if (seconds <= 330) quente = (quente ?? cost) * 0.8 + cost * 0.2;
    cpu += cost; custo = custo * 0.8 + cost * 0.2; now += seconds * 1000;
    if (hour >= 19 && hour < 23) turns += 1;
  }
  assert.ok(cpu <= DAY_CPU * 1.03, `${cpu}`);
  assert.ok(turns >= 55, `${turns} voltas entre as 19h e as 23h`);
});
