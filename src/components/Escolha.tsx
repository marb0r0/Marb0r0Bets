import type { ReactNode } from "react";
import { similarText, type Similar } from "../lib/parecidas";
import type { Best } from "../hooks/useMelhores";
import { reaches, type Bank } from "../lib/valor-aposta";
import Anel from "./Anel";
import { Valor } from "./Banca";

const two = (value: number) => value.toFixed(2).replace(".", ",");
/** Uma escolha dos Prognósticos, igual em todos os desportos: jogo, aposta, odd, valor e porquê. */
export default function Escolha({ jogo, quando, titulo, probability, odds, casa, active, onToggle, label, estado, bank, melhor, parecidas, aviso = null, children }: {
  jogo: ReactNode; quando: ReactNode; titulo: string; probability: number; odds: number; casa: boolean;
  active: boolean; onToggle?: () => void; label: string;
  /** Como está ou acabou, quando já começou. */
  estado?: ReactNode;
  bank: Bank | null; /** Melhor preço entre as casas consultadas. */ melhor?: Best; parecidas: Similar | null; /** Algo que mudou e convém saber antes de apostar. */ aviso?: string | null; children?: ReactNode;
}) {
  return (
    <li className="day-pick">
      <p className="day-pick-game">{jogo}{quando}</p>
      <div className={estado ? "day-pick-bet is-comecada" : "day-pick-bet"}>
        {estado ? null : <Anel value={probability} size={50} />}
        <div><strong>{titulo}</strong>{casa && !estado && <span className="day-pick-chance">odd mínima {two(1 / probability)}</span>}
          {aviso && <span className="day-pick-aviso">{aviso}</span>}
          {melhor && !estado && <span className={`day-pick-melhor${reaches(melhor.odd, 1 / probability) ? " is-boa" : ""}`}>Melhor odd: {melhor.casa} <b>{two(melhor.odd)}</b></span>}</div>
        {estado ?? (
          <button type="button" className="secondary-btn" aria-pressed={active} disabled={!onToggle} aria-label={label} onClick={onToggle}>
            <b>{two(odds)}</b><small>{active ? "no boletim" : casa ? "na casa" : "mínima"}</small>
          </button>
        )}
      </div>
      {!estado && bank && <p className="day-pick-extra"><Valor probability={probability} odds={odds} casa={casa} bank={bank} /></p>}
      {children && <details className="coupon-why"><summary>Porquê</summary>{children}{parecidas && <p className="muted-inline">{similarText(parecidas)}</p>}</details>}
    </li>
  );
}
