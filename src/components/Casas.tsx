import { reaches } from "../lib/valor-aposta";
import { useState } from "react";
import { priceKey, pricesFor, type PriceSport, type PriceTable } from "../lib/casas";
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

/** O preço de cada casa para uma aposta. Só pergunta quando se carrega, porque as consultas gratuitas são poucas. */
export default function Casas({ game, bet, minimum }: { game: PriceGame; bet: { market: string; title: string; selection?: string }; minimum: number }) {
  const [reply, setReply] = useState<Reply | null>(null), [busy, setBusy] = useState(false), key = priceKey(bet, game.casa, game.fora);
  if (!key) return null;
  if (!reply) return <button type="button" className="link-btn" disabled={busy} onClick={() => { setBusy(true); void load(game).then((r) => { setReply(r); setBusy(false); }); }}>{busy ? "A comparar…" : "Comparar casas"}</button>;
  const list = reply.precos ? pricesFor(reply.precos, key) : [];
  if (!list.length) return <p className="muted-inline" role="status">{reply.motivo ? WHY[reply.motivo] ?? "Não consegui ler as odds agora." : reply.precos ? "Nenhuma casa tem esta aposta publicada." : "Não consegui ler as odds agora."}</p>;
  const home = list.filter((p) => p.licenca), others = list.filter((p) => !p.licenca), shown = [...home, ...others].slice(0, 8);
  return (
    <div className="casas" role="status">
      <h4>Odd em cada casa</h4>
      <ul>{shown.map((p) => <li key={p.casa} className={reaches(p.odd, minimum) ? "is-boa" : ""}><span>{p.casa}{p.licenca && <small>com licença em Portugal</small>}</span><b>{two(p.odd)}</b></li>)}</ul>
      <p className="fine-print">{reaches(list[0].odd, minimum) ? `A verde, as que pagam a odd mínima de ${two(minimum)}.` : `Nenhuma chega à odd mínima de ${two(minimum)}: não compensa.`}</p>
    </div>
  );
}
