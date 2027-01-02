import { useState } from "react";
import { isNotifyEnabled, requestNotifyPermission, setNotifyEnabled } from "../lib/app-notifications";
import { PUSH_CHANGED, pushSupported, usePushState } from "../lib/push";

/** Liga este aparelho aos alertas do administrador. É o mesmo registo dos outros avisos da app. */
export default function AlertaAdmin({ aparelhos, onDone }: { aparelhos: number; onDone: () => void }) {
  const push = usePushState(), [refused, setRefused] = useState(false), here = push.registado && isNotifyEnabled(window.localStorage);
  const start = async () => {
    if ((await requestNotifyPermission()) !== "granted") return setRefused(true);
    setRefused(false); setNotifyEnabled(true);
    // Volta a registar já com a sessão de administrador e envia um aviso de exemplo.
    window.dispatchEvent(new CustomEvent(PUSH_CHANGED, { detail: true }));
    window.setTimeout(onDone, 6000);
  };
  return (
    <>
      <p>{aparelhos === 0 ? "Nenhum aparelho teu está a recebê-los." : aparelhos === 1 ? "1 aparelho teu recebe um aviso" : `${aparelhos} aparelhos teus recebem um aviso`}{aparelhos > 0 && " quando alguém entra como administrador, ou fica bloqueado a tentar."}</p>
      {!pushSupported() ? <p>Este navegador não recebe avisos. No iPhone, junta primeiro a app ao ecrã principal.</p>
        : <button type="button" className="secondary-btn" onClick={() => void start()}>{here ? "Testar neste aparelho" : "Receber neste aparelho"}</button>}
      {(refused || push.nota) && <p role="status">{refused ? "Os avisos estão bloqueados neste aparelho. Liga-os nas definições do navegador." : push.nota}</p>}
    </>
  );
}
