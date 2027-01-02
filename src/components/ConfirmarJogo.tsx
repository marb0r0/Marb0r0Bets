import { ExternalLink } from "lucide-react";
import { confirmUrl } from "../lib/confirmar-jogo";

/** Para quem quer ver com os próprios olhos que o jogo existe e a que horas é. */
export default function ConfirmarJogo(g: Parameters<typeof confirmUrl>[0]) {
  return <a className="confirmar-jogo" href={confirmUrl(g)} target="_blank" rel="noopener noreferrer" aria-label={`Confirmar ${g.casa} – ${g.fora} noutro site`}>Confirmar o jogo noutro site <ExternalLink size={14} aria-hidden="true" /></a>;
}
