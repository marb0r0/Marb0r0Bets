import { useMemo, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { useMultiplas } from "../hooks/useConversa";
import { useEspeciais } from "../hooks/useEspeciais";
import { useRegisto } from "../hooks/useRegisto";
import { isOpenMulti } from "../lib/multiplas";
import { groupMissing, missingResults, outcomeFromScore, readScore, type Missing } from "../lib/resultado-manual";
import { timeoutSignal } from "../lib/timeout-signal";

type Verdict = "certa" | "errada" | "nula";
const CHOICES = [["certa", "Certa", Check], ["errada", "Errada", X], ["nula", "Não conta", Minus]] as const;
const when = (iso: string) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function guardar(body: { chave: string; corrige?: true; nula?: true; won?: boolean; score?: string }): Promise<void> {
  const r = await fetch("/api/resultados", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: timeoutSignal(20_000) });
  if (!r.ok) throw new Error(String(r.status));
}
/** Certa, errada ou não conta, com o resultado do jogo se se souber. `corrige`: troca um resultado que já se conhecia. */
export function PorResultado({ chave, title, corrige = false, onDone }: { chave: string; title: string; corrige?: boolean; onDone: () => void }) {
  const [verdict, setVerdict] = useState<Verdict | null>(null), [score, setScore] = useState(""), [state, setState] = useState<"" | "a guardar" | "falhou">("");
  const wrong = score.trim() !== "" && !/^\d{1,3}\s*[-–]\s*\d{1,3}$/.test(score.trim());
  const save = async () => {
    setState("a guardar");
    try {
      await guardar({ chave, ...(corrige ? { corrige: true } : {}), ...(verdict === "nula" ? { nula: true } : { won: verdict === "certa" }), ...(score.trim() ? { score: score.trim() } : {}) });
      onDone();
    } catch { setState("falhou"); }
  };
  return <>
    <div role="group" aria-label={`Resultado: ${title}`}>{CHOICES.filter(([id]) => !corrige || id !== "nula").map(([id, name, Icon]) => <button key={id} type="button" className="secondary-btn" aria-pressed={verdict === id} onClick={() => setVerdict(id)}><Icon size={16} aria-hidden="true" /> {name}</button>)}</div>
    {verdict && <div className="em-falta-guardar">
      {verdict !== "nula" && <input value={score} onChange={(e) => setScore(e.target.value)} placeholder="Resultado, ex.: 2-1" aria-label="Resultado do jogo, se souberes" aria-invalid={wrong} inputMode="text" maxLength={9} />}
      <button type="button" className="primary-btn" disabled={wrong || state === "a guardar"} onClick={() => void save()}>{state === "a guardar" ? "A guardar…" : "Guardar"}</button>
      {state === "falhou" && <small role="alert">Não ficou guardado. Tenta outra vez.</small>}
    </div>}
  </>;
}
const Linha = ({ m, onDone }: { m: Missing; onDone: (key: string) => void }) => (
  <li>
    <p><b>{m.title}</b><small>{m.match}, {when(m.kickoff)}</small></p>
    <PorResultado chave={m.chave} title={m.title} onDone={() => onDone(m.chave)} />
  </li>
);
/** Um jogo: com o resultado final fecham-se de uma vez todas as apostas que dependem dele. */
function Jogo({ jogo, onDone }: { jogo: ReturnType<typeof groupMissing>["jogos"][number]; onDone: (key: string) => void }) {
  const [text, setText] = useState(""), [state, setState] = useState<"" | "a guardar" | "falhou">(""), score = readScore(text);
  const ready = score ? jogo.apostas.map((m) => ({ m, won: outcomeFromScore(m, score[0], score[1]) })) : [], closes = ready.filter((r) => r.won !== null);
  const save = async () => {
    setState("a guardar");
    try {
      // Uma de cada vez: cada gravação junta-se à lista que já lá está.
      for (const { m, won } of closes) { await guardar({ chave: m.chave, won: won!, score: `${score![0]}-${score![1]}` }); onDone(m.chave); }
      setState("");
    } catch { setState("falhou"); }
  };
  return (
    <li>
      <p><b>{jogo.match}</b><small>{when(jogo.kickoff)}, {jogo.apostas.length === 1 ? "1 aposta" : `${jogo.apostas.length} apostas`}</small></p>
      <form className="em-falta-guardar" onSubmit={(e) => { e.preventDefault(); if (closes.length && state !== "a guardar") void save(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Resultado, ex.: 2-1" aria-label={`Resultado final: ${jogo.match}`} aria-invalid={text.trim() !== "" && !score} inputMode="text" maxLength={9} />
        <button type="submit" className="primary-btn" disabled={!closes.length || state === "a guardar"}>{state === "a guardar" ? "A guardar…" : "Guardar"}</button>
        {state === "falhou" && <small role="alert">Não ficou tudo guardado. Tenta outra vez.</small>}
      </form>
      {jogo.futebol && <small>Conta o resultado aos 90 minutos, sem prolongamento.</small>}
      <ul className="em-falta-previsto" aria-live="polite">{jogo.apostas.map((m) => { const won = ready.find((r) => r.m === m)?.won; return <li key={m.chave}>{m.title}{score ? <b>{won === null ? "não dá para decidir" : won ? "certa" : "errada"}</b> : null}</li>; })}</ul>
      <details><summary>Pôr uma a uma</summary><ul>{jogo.apostas.map((m) => <Linha key={m.chave} m={m} onDone={onDone} />)}</ul></details>
    </li>
  );
}
/** O que acabou há horas e nenhuma fonte deu. */
function useEmFalta(): Missing[] {
  const registry = useRegisto(), especiais = useEspeciais(), multis = useMultiplas();
  return useMemo(() => !registry.marcadores ? [] : missingResults([...registry.futebol, ...registry.outras, ...registry.vivo, ...especiais, ...multis.filter(isOpenMulti).flatMap((m) => m.pernas.filter((l) => !l.incerta))], Date.now()), [registry, especiais, multis]);
}
/** Aviso na página Hoje, só para o administrador. */
export function AvisoEmFalta({ onOpen }: { onOpen: () => void }) {
  const n = useEmFalta().length;
  return n ? <p className="notice-box" role="status">{n === 1 ? "Falta o resultado de 1 aposta." : `Falta o resultado de ${n} apostas.`} <button type="button" className="link-btn" onClick={onOpen}>Ver em Resultados</button></p> : null;
}
/** Só para o administrador: o que acabou há horas e nenhuma fonte deu. */
export default function ResultadosEmFalta() {
  const every = useEmFalta(), [done, setDone] = useState<ReadonlySet<string>>(new Set()), list = every.filter((m) => !done.has(m.chave)), { jogos, soltas } = groupMissing(list), finish = (key: string) => setDone((old) => new Set([...old, key]));
  if (!list.length && !done.size) return null;
  return (
    <section className="em-falta" aria-labelledby="em-falta">
      <h2 id="em-falta">Resultados em falta</h2>
      <p className="muted-inline">Só tu vês isto. O jogo já acabou e nenhuma fonte deu o resultado.</p>
      {list.length > 0 && <ul>{jogos.map((j) => <Jogo key={j.matchId} jogo={j} onDone={finish} />)}{soltas.map((m) => <Linha key={m.chave} m={m} onDone={finish} />)}</ul>}
      {done.size > 0 && <p role="status">{done.size === 1 ? "1 resultado guardado" : `${done.size} resultados guardados`}. Aparece para todos dentro de 10 minutos.</p>}
    </section>
  );
}
