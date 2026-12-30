/** O relógio da app: cada volta deixa um recado na fila da Vercel para a seguinte. Assim o ao vivo chega ao Telegram sem ninguém ter a app aberta. */
import { DAY, sharedMemory, sharedStore, type Store } from "./memoria.ts";
import type { Pulse } from "./conversa.ts";

export const TOPIC = "relogio";
/** O plano gratuito dá 4 horas de processador e 360 GB-horas de memória por mês. O relógio fica com menos de dois terços: 300 segundos de processador por dia. */
export const DAY_CPU = 300;
/** Com 2 GB por servidor, 42 segundos à espera das fontes pesam tanto na conta como um segundo de processador. */
const WAIT = 42;
/** Só com outras modalidades a decorrer basta de dois em dois minutos: o que se poupa fica para o futebol. */
const CALM = 120;
export const FAST = 60, SLOW = 600, LATE = 180_000;
/** Sem nada a decorrer basta de meia em meia hora de madrugada e de quarto em quarto de hora de manhã: uma volta com o servidor parado custa o dobro. */
const idleStep = (now: number): number => { const hour = new Date(now).getUTCHours(); return hour < 7 ? 1800 : hour < 14 ? 900 : SLOW; };
/** Até cinco minutos entre voltas o servidor costuma ficar ligado, e a volta sai muito mais barata. */
const WARM = 300;

/** Uma paragem mais curta do que isto não merece aviso. */
const LONG_STOP = 25 * 60_000;
export type Tick = { fio: string; volta: number };
export type ClockState = { fio: string; versao: string; em: number; proxima: number; dia: string; volta?: number; voltas: number; cpu: number; custo: number; /** Custo de uma volta com o servidor ainda ligado. */ quente?: number; erro?: string };
type Send = (tick: Tick, seconds: number) => Promise<unknown>;
type Env = { store?: Store; send?: Send; now?: number; versao?: string; id?: () => string; ready?: boolean; /** Avisa o administrador de que esteve parado. */ alert?: (minutes: number) => Promise<unknown> };

export const clockStore = (): Store => sharedStore("relogio-v1");
const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);
const version = () => process.env.VERCEL_DEPLOYMENT_ID ?? process.env.VERCEL_URL ?? "local";
const enqueue: Send = async (tick, seconds) => {
  const { send } = await import("@vercel/queue");
  // A chave evita voltas repetidas quando a fila entrega o mesmo recado duas vezes.
  return send(TOPIC, tick, { delaySeconds: seconds, retentionSeconds: seconds + 1800, idempotencyKey: `${tick.fio}-${tick.volta}` });
};

/** De tarde e à noite joga-se quase todo o futebol: uma hora dessas vale por duas da madrugada. */
const weightAt = (now: number): number => { const hour = new Date(now).getUTCHours(); return hour >= 14 && hour < 23 ? 1 : hour >= 11 ? 0.7 : hour >= 3 && hour < 11 ? 0.2 : 0.5; };
/** O que falta do dia, em segundos, com cada hora a contar pelo seu peso. */
export function weightLeft(now: number): number {
  let sum = 0, at = now;
  const end = (Math.floor(now / 86_400_000) + 1) * 86_400_000;
  while (at < end) { const next = Math.min(end, (Math.floor(at / 3_600_000) + 1) * 3_600_000); sum += ((next - at) / 1000) * weightAt(at); at = next; }
  return sum;
}
/** Segundos até à próxima volta: um minuto com jogos ou apostas a decorrer, até dez quando não há nada. */
export function nextDelay(pulse: Pulse | null, spent: { cpu: number; custo: number; quente?: number }, now: number): number {
  const idle = pulse && !pulse.ativo ? idleStep(now) : SLOW;
  const wanted = !pulse || pulse.ativo ? (pulse?.semFutebol ? CALM : FAST) : pulse.proximo === null ? idle : Math.min(idle, Math.max(FAST, Math.ceil((pulse.proximo - now) / 1000)));
  // O que resta do dia reparte-se pelo tempo que falta: gastar tudo de manhã deixava a noite sem relógio.
  const left = DAY_CPU - spent.cpu, rest = weightLeft(now) / weightAt(now);
  const step = (cost: number) => (left <= 0 ? SLOW : Math.ceil((cost * rest) / left));
  // Um passo lento arrefece o servidor, encarece a volta e obrigava a continuar lento. A partir das 11h, se com ele quente o orçamento chega, vai-se por aí.
  const warm = step(spent.quente ?? spent.custo / 2), paced = warm <= WARM && new Date(now).getUTCHours() >= 11 ? warm : step(spent.custo);
  return Math.min(idle, Math.max(wanted, Math.min(SLOW, paced)));
}

const message = (error: unknown) => (error instanceof Error ? `${error.name}: ${error.message}` : String(error)).slice(0, 160);

/** Começa o relógio se estiver parado, ou passa-o para a versão nova da app. Qualquer visita serve. */
export async function startClock(env: Env = {}): Promise<"anda" | "começou" | "falhou" | "sem memória"> {
  if (!(env.ready ?? sharedMemory())) return "sem memória";
  const now = env.now ?? Date.now(), store = env.store ?? clockStore(), versao = env.versao ?? version();
  const state = await store.get<ClockState>("estado").catch(() => null);
  if (state && state.versao === versao && now < state.proxima + LATE) return "anda";
  const same = state?.dia === dayKey(now), fio = (env.id ?? (() => crypto.randomUUID()))();
  const next: ClockState = { fio, versao, em: state?.em ?? 0, proxima: now + 5000, dia: dayKey(now), voltas: same ? state!.voltas : 0, cpu: same ? state!.cpu : 0, custo: state?.custo ?? 0.3, ...(state?.quente ? { quente: state.quente } : {}) };
  await store.set("estado", next, 7 * DAY);
  try {
    await (env.send ?? enqueue)({ fio, volta: 1 }, 5);
    const stopped = state?.em && now > state.proxima + LONG_STOP ? Math.round((now - state.em) / 60_000) : 0;
    if (stopped) await (env.alert ?? (async (minutes) => (await import("./avisos.ts")).pushClockBack(minutes)))(stopped).catch(() => undefined);
    return "começou";
  }
  catch (error) { await store.set("estado", { ...next, erro: message(error) }, 7 * DAY).catch(() => undefined); return "falhou"; }
}

let used = 0;
/** Segundos de processador gastos desde a última medição. No primeiro arranque conta também o tempo de carregar a app. */
function cpuSince(): number {
  const { user, system } = process.cpuUsage(), total = (user + system) / 1e6, since = total - used;
  used = total;
  return Math.max(0, since);
}

/** Uma volta: vê os jogos, envia o que houver e marca a seguinte. */
export async function runTick(tick: Tick, work: () => Promise<Pulse | null>, env: Env & { cpu?: () => number } = {}): Promise<"parou" | number> {
  const store = env.store ?? clockStore(), read = () => store.get<ClockState>("estado").catch(() => null);
  const replaced = (state: ClockState | null) => Boolean(state && (state.fio !== tick.fio || (state.volta ?? 0) >= tick.volta));
  // Também se ignora um recado que a fila entregue duas vezes.
  if (replaced(await read())) return "parou";
  const began = Date.now();
  const pulse = await work().catch(() => null);
  // Durante a volta pode ter entrado uma versão nova da app: essa já tem o seu relógio.
  const state = await read();
  if (replaced(state)) return "parou";
  const now = env.now ?? Date.now(), cost = (env.cpu ?? (() => Math.max(cpuSince(), (Date.now() - began) / 1000 / WAIT)))(), same = state?.dia === dayKey(now);
  const custo = state?.custo ? state.custo * 0.8 + cost * 0.2 : cost, cpu = (same ? state!.cpu : 0) + cost;
  const near = state?.em !== undefined && state.em > 0 && now - state.em <= (WARM + 30) * 1000, quente = near ? (state!.quente ? state!.quente * 0.8 + cost * 0.2 : cost) : state?.quente;
  const seconds = nextDelay(pulse, { cpu, custo, quente }, now);
  await (env.send ?? enqueue)({ fio: tick.fio, volta: tick.volta + 1 }, seconds);
  if (replaced(await read())) return "parou";
  await store.set("estado", { fio: tick.fio, volta: tick.volta, versao: env.versao ?? version(), em: now, proxima: now + seconds * 1000, dia: dayKey(now), voltas: (same ? state!.voltas : 0) + 1, cpu: Number(cpu.toFixed(2)), custo: Number(custo.toFixed(3)), ...(quente ? { quente: Number(quente.toFixed(3)) } : {}) } satisfies ClockState, 7 * DAY).catch(() => undefined);
  return seconds;
}

let checked = 0;
/** Só a app publicada tem relógio; cada servidor confirma-o no máximo uma vez por minuto. */
export function clockNeeded(host: string, now = Date.now()): boolean {
  if (process.env.VERCEL_ENV !== "production" || !host || host === process.env.VERCEL_URL || now - checked < 60_000) return false;
  checked = now;
  return true;
}
/** Para o estado da app: quando foi a última volta e quando é a próxima. */
export async function clockReport(store: Store = clockStore()) {
  const s = await store.get<ClockState>("estado").catch(() => null);
  return s ? { ultima: s.em ? new Date(s.em).toISOString() : null, proxima: new Date(s.proxima).toISOString(), voltasHoje: s.voltas, gasto: s.cpu, porVolta: s.custo, ...(s.quente ? { aQuente: s.quente } : {}), ...(s.erro ? { erro: s.erro } : {}) } : null;
}
