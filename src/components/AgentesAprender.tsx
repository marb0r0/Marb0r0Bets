import { useEffect, useState } from "react";
import { agentState, MAX_SILENCE_HOURS, type AgentFile, type AgentState } from "../lib/agentes-aprender";

const NAME: Record<AgentState, string> = { aprende: "A aprender", falhou: "A falhar", parado: "Sem novidades" };
const ago = (iso: string, now: number): string => { const h = Math.max(0, (now - Date.parse(iso)) / 3_600_000); return h < 1 ? "há menos de 1 hora" : h < 36 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} dias`; };

/** Quando é que cada grupo de agentes aprendeu pela última vez, e com quantos casos. */
export default function AgentesAprender() {
  const [file, setFile] = useState<AgentFile | null | undefined>(undefined);
  useEffect(() => {
    const load = () => void fetch("/api/dados/agentes", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((v: { agentes?: AgentFile | null } | null) => setFile(v?.agentes?.grupos ? v.agentes : null)).catch(() => setFile((old) => old ?? null));
    load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 300_000);
    return () => window.clearInterval(timer);
  }, []);
  if (file === undefined) return <p role="status">A carregar…</p>;
  if (!file) return <p className="muted-inline">O registo aparece depois da próxima recolha de dados.</p>;
  const now = Date.now(), late = now - Date.parse(file.em) > MAX_SILENCE_HOURS * 3_600_000;
  return (
    <>
      <p className={late ? "is-errado" : undefined}>{late ? `Estão todos parados: a última recolha foi ${ago(file.em, now)}.` : `Voltam a estudar os resultados em cada recolha. A última foi ${ago(file.em, now)}.`}</p>
      <ul className="agentes-lista">{file.grupos.map((g) => { const state = late ? "parado" : agentState(g, now); return (
        <li key={g.id}><div><b>{g.nome}</b><small>{g.casos.toLocaleString("pt-PT")} casos{g.novos > 0 && `, ${g.novos.toLocaleString("pt-PT")} novos da última vez`}</small>{g.erro && <small>Falhou {g.falhas === 1 ? "1 vez" : `${g.falhas} vezes seguidas`} e usa o que já sabia: {g.erro}</small>}</div><span><b className={state === "aprende" ? "is-certo" : "is-errado"}>{NAME[state]}</b><small>{ago(g.em, now)}</small></span></li>
      ); })}</ul>
      <p className="muted-inline">Se um parar, recebes um alerta no telemóvel. Uma mudança só entra em uso quando acerta melhor em jogos que o agente não conhecia.</p>
    </>
  );
}
