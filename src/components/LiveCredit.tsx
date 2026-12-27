import { LIVE_SOURCE } from "../lib/ao-vivo";

/** A fonte gratuita dos jogos ao vivo pede esta ligação em cada ecrã com os seus dados. */
export function LiveCredit() {
  return <p className="fine-print live-credit" translate="no"><a href={LIVE_SOURCE.url} target="_blank" rel="noopener">Powered by SportScore</a></p>;
}
/** De onde vêm as tabelas de andebol e voleibol. A Wikipédia pede o crédito à vista. */
export const TableCredit = () => <p className="fine-print live-credit"><a href="https://en.wikipedia.org/" target="_blank" rel="noopener">Tabelas de andebol e voleibol: Wikipédia</a>, <a href="https://portal.fpa.pt/" target="_blank" rel="noopener">Federação de Andebol de Portugal</a> e <a href="https://fpv-web.dataproject.com/" target="_blank" rel="noopener">Federação Portuguesa de Voleibol</a></p>;
