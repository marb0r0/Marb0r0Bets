import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import type { ScoreAlert, ScoreSide } from "../lib/marcador";
import { alertSlot, isBusySport } from "../lib/marcador";
import SportIcon from "./SportIcon";
import Vermelhos from "./Vermelhos";

const SECONDS = 10;
function Team({ side, scored }: { side: ScoreSide; scored: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`aviso-equipa${scored ? " marcou" : ""}`}>
      {side.logo && !failed ? <img src={side.logo} alt="" width="24" height="24" onError={() => setFailed(true)} /> : <i aria-hidden="true">{side.name.slice(0, 1)}</i>}
      <span>{side.name}</span>
      <b key={side.score}>{side.score}</b>
    </span>
  );
}

function Aviso({ alert, onOpen, onClose }: { alert: ScoreAlert; onOpen: () => void; onClose: (byHand: boolean) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onClose(false), SECONDS * 1000);
    return () => window.clearTimeout(timer);
  }, [alert.id]);
  const team = alert[alert.side], draw = alert.aposta !== undefined || alert.vermelho === true || (alert.fim === true && alert.home.score === alert.away.score);
  return (
    <li className={`aviso${alert.aposta ? (alert.aposta.ganha ? " is-ganha" : " is-perdida") : ""}`}>
      <button type="button" className="aviso-corpo" onClick={onOpen} aria-label={`${alert.title}, ${alert.aposta?.titulo ?? team.name}. ${alert.home.name} ${alert.home.score}, ${alert.away.name} ${alert.away.score}. Abrir o jogo`}>
        <span className="aviso-anel" aria-hidden="true">
          <svg viewBox="0 0 62 62"><circle className="is-track" cx="31" cy="31" r="26" /><circle key={alert.id} className="is-fill" cx="31" cy="31" r="26" transform="rotate(-90 31 31)" /></svg>
          {alert.aposta ? (alert.aposta.ganha ? <Check size={30} strokeWidth={3} /> : <X size={28} strokeWidth={3} />) : alert.vermelho ? <Vermelhos n={1} /> : <SportIcon sport={alert.sport} size={28} />}
        </span>
        <span className="aviso-texto">
          <span className="aviso-topo"><strong>{alert.lead && isBusySport(alert.sport) ? "Passa para a frente" : alert.title}</strong><small>{[alert.league, alert.when].filter(Boolean).join(", ")}</small></span>
          {alert.vermelho && <span className="aviso-aposta">{team.name} fica com menos um</span>}
          {alert.aposta && <span className="aviso-aposta">{alert.aposta.titulo}</span>}
          <Team side={alert.home} scored={alert.side === "home" && !draw} />
          <Team side={alert.away} scored={alert.side === "away" && !draw} />
        </span>
      </button>
      <button type="button" className="aviso-fechar" onClick={() => onClose(true)} aria-label="Fechar aviso" title={isBusySport(alert.sport) ? "Fechar e não avisar mais neste jogo" : undefined}><X size={16} /></button>
    </li>
  );
}

/** Golos e pontos dos jogos que segues, por cima de qualquer página. O anel esvazia até o aviso sair. */
export default function AvisosMarcador({ alerts, onOpen, onClose }: { alerts: ScoreAlert[]; onOpen: (alert: ScoreAlert) => void; onClose: (alert: ScoreAlert, byHand: boolean) => void }) {
  return (
    <ul className="avisos" aria-live="polite">
      {alerts.map((alert) => <Aviso key={alertSlot(alert)} alert={alert} onOpen={() => { onOpen(alert); onClose(alert, false); }} onClose={(byHand) => onClose(alert, byHand)} />)}
    </ul>
  );
}
