import { useState } from "react";
import { Check, Clock, Minus, Plus, X } from "lucide-react";
import { counted, tipKey, type Feed, type LiveTip } from "../lib/conversa";
import { lisbonTime } from "../lib/hora";
import { percentText } from "../lib/percentagem";
import { pt } from "../pt/texto";
import type { SlipPick } from "../types";
import { dayName } from "./ApostasDoDia";
import SportIcon from "./SportIcon";

const two = (value: number) => value.toFixed(2).replace(".", ",");
/** Dias que se abrem de cada vez. */
const DAYS = 3;
/** As mesmas apostas da conversa, em linhas: as mais recentes primeiro, dia a dia. */
export default function TabelaVivo({ tips, every, jogos, today, slip, onToggle, onOpen, idOf }: {
  /** As que passam nos filtros. */ tips: readonly LiveTip[]; /** Todas, para a conta de cada dia. */ every: readonly LiveTip[]; jogos: Feed["jogos"]; today: string;
  slip: readonly SlipPick[]; onToggle: (tip: LiveTip) => void; onOpen: (tip: LiveTip) => void; idOf: (tip: LiveTip) => string;
}) {
  const [shown, setShown] = useState(DAYS), days = [...new Set(tips.map((t) => t.day))].sort().reverse(), visible = days.slice(0, shown);
  return (
    <div className="vivo-tabela">
      {visible.map((day) => {
        const list = tips.filter((t) => t.day === day).sort((a, b) => b.em.localeCompare(a.em)), done = counted(every).filter((t) => t.day === day && t.won !== undefined), won = done.filter((t) => t.won).length;
        return (
          <section key={day} aria-label={day === today ? "Hoje" : dayName(day)}>
            <h3>{day === today ? "Hoje" : dayName(day)}{done.length > 0 && <span>{won} {won === 1 ? "certa" : "certas"} em {done.length}</span>}</h3>
            <table>
              <thead><tr><th scope="col">Aposta</th><th scope="col">Enviada</th><th scope="col">Hipótese</th><th scope="col">Odd</th><th scope="col">Jogo agora</th><th scope="col">Estado</th></tr></thead>
              <tbody>{list.map((t) => {
                const open = t.won === undefined && !t.nula, live = open && jogos[t.matchId]?.f === "in" ? jogos[t.matchId] : null, active = slip.some((p) => p.id === `${t.matchId}:live:${t.market}`);
                return (
                  <tr key={tipKey(t)} id={idOf(t)} className={open ? "is-aberta" : t.nula ? "is-nula" : t.won ? "is-ganha" : "is-perdida"}>
                    <th scope="row"><button type="button" onClick={() => onOpen(t)} aria-label={`${t.title}. Abrir o jogo ${t.match}`}><b>{t.title}</b><small>{t.sport && <SportIcon sport={t.sport} size={14} />}{t.match}</small></button></th>
                    <td data-nome="Enviada"><b>{lisbonTime(t.em)}</b><small>{pt(t.minuto)}, <span className="vivo-marcador">{t.ao[0]}–{t.ao[1]}</span></small></td>
                    <td data-nome="Hipótese">{percentText(t.probability)}</td>
                    <td data-nome="Odd">{two(t.odds)}</td>
                    <td data-nome="Jogo">{live ? <span className="is-vivo"><b>{live.h}–{live.a}</b><small>{pt(live.d)}</small></span> : t.score ? <b>{t.score}</b> : open ? <small>à espera</small> : "–"}</td>
                    <td className="vivo-estado">{open ? <><span><Clock size={16} aria-hidden="true" />Por decidir</span><button type="button" className="icon-ghost-btn" aria-pressed={active} aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${t.title}, ${t.match}`} onClick={() => onToggle(t)}>{active ? <Check size={17} /> : <Plus size={17} />}</button></> : <span>{t.nula ? <Minus size={17} aria-hidden="true" /> : t.won ? <Check size={17} strokeWidth={3} aria-hidden="true" /> : <X size={17} strokeWidth={3} aria-hidden="true" />}{t.nula ? "Não conta" : t.won ? "Certa" : "Errada"}</span>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </section>
        );
      })}
      {days.length > shown && <button type="button" className="secondary-btn" onClick={() => setShown((n) => n + DAYS)}>Ver dias anteriores</button>}
    </div>
  );
}
