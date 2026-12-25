import { LIVE_SOURCE } from "../lib/ao-vivo";

/** A fonte gratuita dos jogos ao vivo pede esta ligação em cada ecrã com os seus dados. */
export function LiveCredit() {
  return <p className="fine-print live-credit" translate="no"><a href={LIVE_SOURCE.url} target="_blank" rel="noopener">Powered by SportScore</a></p>;
}
