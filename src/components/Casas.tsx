import { API_SPORTS_LIGADA } from "../lib/fontes";
import { reaches } from "../lib/valor-aposta";
import { useState } from "react";
import { bestOfMine, priceKey, pricesFor, type PriceSport, type PriceTable } from "../lib/casas";
import { isAdmin } from "../lib/role";
import { timeoutSignal } from "../lib/timeout-signal";

export type PriceGame = { id: string; desporto: PriceSport; casa: string; fora: string; inicio: string };
type Reply = { precos?: PriceTable; motivo?: string };
const cache = new Map<string, Promise<Reply>>();
function load(game: PriceGame): Promise<Reply> {
  const known = cache.get(game.id);
  if (known) return known;
  const query = new URLSearchParams({ desporto: game.desporto, jogo: game.id, casa: game.casa, fora: game.fora, inicio: game.inicio });
  const task = fetch(`/api/casas?${query}`, { signal: timeoutSignal(20_000) }).then(async (r): Promise<Reply> => (r.ok ? ((await r.json()) as Reply) : {})).catch((): Reply => ({}));
  void task.then((r) => { if (!r.precos) cache.delete(game.id); });
  cache.set(game.id, task);
  return task;
}
const WHY: Record<string, string> = { sem_jogo: "As casas que consultamos não têm este jogo.", limite: "Já gastámos as consultas gratuitas de hoje. Amanhã há mais.", sem_chave: "Falta ligar a fonte das odds nas Preferências." };
const two = (v: number) => v.toFixed(2).replace(".", ",");

/** O preço mais alto entre as casas do dono. Só pergunta quando se carrega, porque as consultas gratuitas são poucas. */
export default function Casas({ game, bet, minimum }: { game: PriceGame; bet: { market: string; title: string; selection?: string }; minimum: number }) {
  const [reply, setReply] = useState<Reply | null>(null), [busy, setBusy] = useState(false), key = priceKey(bet, game.casa, game.fora);
  if (!API_SPORTS_LIGADA || !key) return null;
  if (!reply) return <button type="button" className="link-btn" disabled={busy} onClick={() => { setBusy(true); void load(game).then((r) => { setReply(r); setBusy(false); }); }}>{busy ? "A comparar…" : "Ver a melhor odd"}</button>;
  const best = reply.precos ? bestOfMine(pricesFor(reply.precos, key), isAdmin()) : null;
  if (!best) return <p className="muted-inline" role="status">{reply.motivo ? WHY[reply.motivo] ?? "Não consegui ler as odds agora." : reply.precos ? "As tuas casas não têm esta aposta publicada." : "Não consegui ler as odds agora."}</p>;
  const good = reaches(best.odd, minimum);
  return (
    <div className="casas" role="status">
      <ul><li className={good ? "is-boa" : ""}><span>{best.casa}<small>a mais alta{best.licenca ? "" : ", sem licença em Portugal"}</small></span><b>{two(best.odd)}</b></li></ul>
      <p className="fine-print">{good ? `Chega à odd mínima de ${two(minimum)}.` : `Não chega à odd mínima de ${two(minimum)}: não compensa.`}</p>
    </div>
  );
}
