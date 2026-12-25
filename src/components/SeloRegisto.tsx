import { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { fetchSeal, type SealStatus } from "../lib/dados-client";

const FILES = "https://github.com/marb0r0/Marb0r0Bets/tree/dados";
const when = (iso: string) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const LABEL: Record<string, string> = { p: "prognóstico", r: "resultado", e: "escolha do dia", f: "resultado de escolha", b: "bloco de selos" };

/** Diz se o registo público continua igual ao que foi gravado. */
export function SeloRegisto() {
  const [state, setState] = useState<SealStatus | null>(null);
  useEffect(() => {
    let active = true;
    void fetchSeal().then((value) => { if (active) setState(value); });
    return () => { active = false; };
  }, []);
  if (!state) return null;
  const { selo, refeito } = state, ok = !refeito && selo.alterados.length === 0;
  const kinds = [...new Set(selo.alterados.map((k) => LABEL[k[0]] ?? "registo"))];
  return (
    <details className={`seal${ok ? "" : " is-broken"}`}>
      <summary>
        {ok ? <ShieldCheck size={18} aria-hidden /> : <ShieldAlert size={18} aria-hidden />}
        <span>{ok ? "Registo selado, sem alterações" : "Atenção: o registo foi alterado"}</span>
      </summary>
      {!ok && <p>{refeito ? "O selo que este aparelho tinha guardado já não é o mesmo." : `${selo.alterados.length} ${selo.alterados.length === 1 ? "registo não bate" : "registos não batem"} certo com o selo (${kinds.join(", ")}).`} Não confies nestes números até se saber porquê.</p>}
      <p>Cada prognóstico recebe um código antes do jogo, ligado ao anterior. Se alguém mudar um número antigo, os códigos deixam de bater certo e o aviso aparece aqui.</p>
      <p>{selo.registos} registos conferidos, desde {when(selo.desde)}. Último selo a {when(selo.em)}: <code>{selo.selo.slice(0, 12)}</code></p>
      {selo.retiradas > 0 && <p>{selo.retiradas} {selo.retiradas === 1 ? "escolha saiu" : "escolhas saíram"} do registo já depois da hora marcada, quase sempre por o jogo ter sido adiado.</p>}
      {selo.carimbo && <p>O selo também é datado todos os dias por um serviço independente, o OpenTimestamps. <a href={`${FILES}/carimbos`} target="_blank" rel="noreferrer">Ver os carimbos</a></p>}
    </details>
  );
}
