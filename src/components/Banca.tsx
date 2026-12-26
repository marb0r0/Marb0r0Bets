import { useEffect, useState, type FormEvent } from "react";
import { Wallet } from "lucide-react";
import { setBankrollAmount } from "../lib/bankroll";
import { euros, readBank, stakeFor, type Bank } from "../lib/valor-aposta";

const EVENTS = ["marb0ro:state-updated", "marb0ro:hydrated", "storage"] as const;
/** A banca desta pessoa, sempre a par do que ela regista. */
export function useBank(): Bank | null {
  const [bank, setBank] = useState(() => readBank(window.localStorage));
  useEffect(() => {
    const read = () => setBank((old) => { const next = readBank(window.localStorage); return JSON.stringify(old) === JSON.stringify(next) ? old : next; });
    read();
    for (const name of EVENTS) window.addEventListener(name, read);
    return () => { for (const name of EVENTS) window.removeEventListener(name, read); };
  }, []);
  return bank;
}

/** Quanto apostar, junto da aposta. Sem banca definida não aparece nada. */
export function Valor({ probability, odds, casa, bank }: { probability: number; odds: number; casa: boolean; bank: Bank | null }) {
  if (!bank) return null;
  const { valor, nao } = stakeFor({ probability, odds, casa }, bank);
  if (nao === "preco") return <span className="valor is-nao">{euros(valor)} só com odd de {(Math.ceil(100 / probability - 1e-6) / 100).toFixed(2).replace(".", ",")} ou mais</span>;
  if (nao) return <span className="valor is-nao">{nao === "limite" ? "Hoje já não apostes mais" : "Banca pequena demais"}</span>;
  return <span className="valor">Aposta <b>{euros(valor)}</b></span>;
}

const MIN_BANK = 10, MAX_BANK = 1_000_000;
/** Dizer quanto se tem, e ver quanto ainda cabe hoje. */
export default function Banca() {
  const bank = useBank(), [editing, setEditing] = useState(false), [text, setText] = useState(""), [note, setNote] = useState("");
  const save = (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(text.trim().replace(/\s|€/g, "").replace(",", "."));
    if (!(amount >= MIN_BANK && amount <= MAX_BANK)) return setNote("Escreve um valor a partir de 10 €.");
    setBankrollAmount(window.localStorage, Number(amount.toFixed(2)));
    window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    setEditing(false); setText(""); setNote("");
  };
  if (bank && !editing) return (
    <section className="banca" aria-label="A tua banca">
      <Wallet size={20} aria-hidden="true" />
      <p><span>Banca</span><b>{euros(bank.banca)}</b></p>
      <p><span>Hoje, no máximo mais</span><b>{euros(Math.floor(bank.hoje * 100) / 100)}</b></p>
      <button type="button" className="secondary-btn" onClick={() => { setText(String(bank.banca).replace(".", ",")); setEditing(true); }}>Mudar</button>
      {bank.parar && <p className="banca-nota" role="status">{bank.parar}</p>}
    </section>
  );
  return (
    <form className="banca is-editar" onSubmit={save}>
      <Wallet size={20} aria-hidden="true" />
      <label htmlFor="banca-valor">{bank ? "A tua banca" : "Quanto tens para apostar? Dizemos-te o valor de cada aposta."}</label>
      <span className="banca-campo"><input id="banca-valor" type="text" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="100" autoComplete="off" autoFocus={editing} /><i aria-hidden="true">€</i></span>
      <button type="submit" className="primary-btn" disabled={!text.trim()}>Guardar</button>
      {editing && <button type="button" className="secondary-btn" onClick={() => { setEditing(false); setNote(""); }}>Cancelar</button>}
      {note && <p className="banca-nota" role="alert">{note}</p>}
    </form>
  );
}
