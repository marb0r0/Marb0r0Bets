import { API_SPORTS_LIGADA } from "../lib/fontes";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { timeoutSignal } from "../lib/timeout-signal";

type Source = readonly [id: string, what: string, name: string, url: string];
const SOURCES: readonly Source[] = [
  ...(API_SPORTS_LIGADA ? [["apisports", "Andebol e voleibol da Europa", "API_FOOTBALL_KEY", "https://dashboard.api-football.com/"] as const] : []),
  ["odds", "Odds reais das casas nas ligas principais", "THE_ODDS_API_KEY", "https://the-odds-api.com/"],
  ["futsal", "Jogos de futsal", "SPORTS_API_KEY", "https://sportsapi.app/"],
  ["cs2", "Jogos de Counter-Strike 2", "GGSCORE_API_KEY", "https://ggscore.net/"],
  ["reserva", "Jogos de futebol se a fonte principal falhar", "FOOTBALL_DATA_KEY", "https://www.football-data.org/client/register"],
  ["direto", "Mais atualizações por minuto nos jogos em direto", "SPORTSCORE_KEY", "https://sportscore.com/developers/api/key/"],
];
const WHY: Record<string, string> = {
  quota: "Está parada: gastou o limite gratuito deste mês. Volta sozinha no início do próximo.",
  falta: "Ainda não há nenhuma ligada.",
  ligacao: "A morada ou a palavra-passe da ligação já não são válidas.",
  permissao: "Responde, mas não deixa a app gravar.",
  sem_resposta: "Não responde. Pode ter sido apagada ou suspensa.",
};
type Reply = { base: { ok: boolean; motivo?: string }; fontes: Record<string, boolean> };

/** Só para o admin: como está a base de dados, o que fazer quando para, e que fontes faltam ligar. */
export default function BaseDados({ onClose }: { onClose: () => void }) {
  const box = useFocusTrap<HTMLDivElement>(true);
  const [reply, setReply] = useState<Reply | null>(null), [state, setState] = useState<"a ver" | "pronto" | "sessao" | "falhou">("a ver");
  const read = useCallback(() => {
    setState("a ver");
    void fetch("/api/health?fontes=1", { cache: "no-store", signal: timeoutSignal(15_000) })
      .then((r) => (r.ok ? r.json() as Promise<Partial<Reply>> : Promise.reject(new Error(String(r.status)))))
      .then((body) => {
        if (!body.base || !body.fontes || typeof body.base.ok !== "boolean") return setState("sessao");
        setReply(body as Reply);
        setState("pronto");
      })
      .catch(() => setState("falhou"));
  }, []);
  useEffect(read, [read]);
  const ok = reply?.base.ok === true, missing = reply ? SOURCES.filter(([id]) => !reply.fontes[id]) : [];
  return (
    <div className="xray-overlay" role="dialog" aria-modal="true" aria-label="Base de dados">
      <button type="button" className="xray-backdrop" aria-label="Fechar" onClick={onClose} />
      <div className="xray-modal pref-modal" ref={box}>
        <div className="xray-head">
          <h2>Base de dados</h2>
          <button type="button" className="icon-ghost-btn" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
        </div>
        <section className="pref-block" aria-live="polite">
          <h3>{state === "a ver" ? "A verificar…" : state === "sessao" ? "Precisas de entrar como administrador" : state === "falhou" ? "O servidor não respondeu" : ok ? "Está a funcionar" : "Está parada"}</h3>
          {state === "a ver" && <p className="muted-inline">Demora até 6 segundos.</p>}
          {state === "sessao" && <p className="muted-inline">A tua sessão acabou ou é de utilizador. Termina a sessão e entra outra vez com o acesso de administrador.</p>}
          {state === "falhou" && <p className="muted-inline">Vê se tens internet e tenta outra vez.</p>}
          {state === "pronto" && !ok && <p className="muted-inline">{WHY[reply?.base.motivo ?? ""] ?? "Não responde neste momento."}</p>}
          {state === "pronto" && <p className="muted-inline">{ok ? "As tuas apostas e a banca estão guardadas lá." : "Os jogos, os prognósticos e o bot continuam a funcionar. O que fica em risco é a cópia das tuas apostas: por agora estão neste aparelho."}</p>}
          {state !== "a ver" && <button type="button" className="secondary-btn" onClick={read}><RefreshCw size={16} /> Verificar outra vez</button>}
        </section>
        {state === "pronto" && !ok && (
          <section className="pref-block">
            <h3>Como pôr outra a funcionar, de graça</h3>
            <ol className="passos">
              <li>Abre <a href="https://console.neon.tech" target="_blank" rel="noreferrer">console.neon.tech</a> e cria um projeto novo.</li>
              <li>Copia a ligação que começa por <code>postgresql://</code>.</li>
              <li>No Vercel, em Settings, Environment Variables, troca o valor de <code>DATABASE_URL</code> por essa ligação.</li>
              <li>Carrega em Redeploy. A app cria as tabelas sozinha e leva para lá as tuas apostas.</li>
            </ol>
            <p className="muted-inline">Não envies essa ligação a ninguém: tem a palavra-passe lá dentro.</p>
          </section>
        )}
        {state === "pronto" && reply && (
          <section className="pref-block">
            <h3>Fontes de dados</h3>
            <p className="muted-inline">{missing.length ? "Todas têm plano gratuito. Cria a conta no site, copia a chave e cola-a no Vercel, em Settings, Environment Variables, com o nome indicado. Depois carrega em Redeploy." : "Estão todas ligadas."}</p>
            <ul className="fontes">{SOURCES.map(([id, what, name, url]) => <li key={id}><span className={reply.fontes[id] ? "is-on" : ""}>{reply.fontes[id] ? "Ligada" : "Por ligar"}</span><b>{what}</b>{!reply.fontes[id] && <small><a href={url} target="_blank" rel="noreferrer">{new URL(url).hostname.replace("www.", "")}</a> <code>{name}</code></small>}</li>)}</ul>
          </section>
        )}
      </div>
    </div>
  );
}
