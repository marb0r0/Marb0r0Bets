/** Só a fila da Vercel chama esta função: não tem endereço público. */
import { handleCallback } from "@vercel/queue";
import { passTurn } from "../server/passagem.ts";
import { runTick, type Tick } from "../server/relogio.ts";

export const POST = handleCallback<Tick>(async (tick) => {
  if (typeof tick?.fio !== "string" || !Number.isInteger(tick.volta)) return;
  await runTick(tick, passTurn);
}, { retry: (_error, info) => (info.deliveryCount > 4 ? { acknowledge: true } : { afterSeconds: 30 }) });
