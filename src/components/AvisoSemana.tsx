import { useState } from "react";
import { X } from "lucide-react";
import { useContagem } from "../hooks/useContagem";
import { periodOf, spanKey, type Span } from "../lib/contagem";
import { READING, readingOf } from "../lib/resumo-semanal";
import Anel from "./Anel";

const SEEN = "marb0ro-resumo-visto";
const back = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
/** Cartão curto na página Hoje: a semana que passou, à segunda e à terça, ou o mês que passou, nos primeiros três dias. Fecha-se uma vez. */
export default function AvisoSemana({ onSeeAll }: { onSeeAll: (span: Span, day: string) => void }) {
  const { file, today } = useContagem(), [closed, setClosed] = useState(() => { try { return window.localStorage.getItem(SEEN) ?? ""; } catch { return ""; } });
  const date = Number(today.slice(8)), weekday = new Date(`${today}T12:00:00Z`).getUTCDay(), span: Span = date <= 3 ? "mes" : "semana";
  if (date > 3 && weekday !== 1 && weekday !== 2) return null;
  const last = span === "mes" ? back(today, date) : back(today, (weekday + 6) % 7 + 1), key = spanKey(last, span), p = periodOf(file, span, key, "tudo", today), done = p.won + p.lost, mark = `${span} ${key}`;
  if (!done || closed === mark) return null;
  const close = () => { try { window.localStorage.setItem(SEEN, mark); } catch { /* sem espaço */ } setClosed(mark); };
  return (
    <section className="semana" aria-labelledby="semana-titulo">
      <header>
        <Anel real value={p.won / done} size={74} tone="aberta" />
        <div><h2 id="semana-titulo">{span === "mes" ? p.label[0].toUpperCase() + p.label.slice(1) : "A semana passada"}</h2><p>{p.won} certas em {done}.{p.expected !== null && ` ${READING[readingOf(p.won, done, p.expected)]}`}</p></div>
        <button type="button" className="icon-ghost-btn" onClick={close} aria-label="Fechar resumo"><X size={18} /></button>
      </header>
      <button type="button" className="secondary-btn" onClick={() => onSeeAll(span, last)}>Ver porquê</button>
    </section>
  );
}
