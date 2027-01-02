import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useConversa, useConversaFalhou } from "../hooks/useConversa";
import { useTodasMultiplas } from "../hooks/useTodasMultiplas";
import { addDays } from "../lib/calendar-month";
import { footballDateKey } from "../lib/football";
import { ANY_FILTER, filterMultis, MULTI_KINDS, multiTally, sportsOfMultis, type MultiFilter } from "../lib/filtro-multiplas";
import { isOpenMulti } from "../lib/multiplas";
import type { AnySport } from "../lib/multi-sport-types";
import type { SlipPick } from "../types";
import { dayName } from "./ApostasDoDia";
import { DayPicker } from "./DayPicker";
import { liveSportName } from "./JogosAoVivo";
import Multipla, { LinhaMultipla } from "./Multipla";

const dashed = (key: string) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}`, DAYS = 10;

/** Todas as múltiplas numa só lista: por dia ou de todos os dias, com filtros e procura. */
export default function MultiplasPage({ slip, togglePick }: { slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const feed = useConversa(), failed = useConversaFalhou(), stored = useTodasMultiplas();
  const [offset, setOffset] = useState(0), [every, setEvery] = useState(false), [filter, setFilter] = useState<MultiFilter>(ANY_FILTER), [shown, setShown] = useState(DAYS);
  const all = useMemo(() => stored ?? feed?.multiplas ?? [], [stored, feed]), today = footballDateKey(0), day = dashed(addDays(today, offset));
  // De madrugada, as de ontem que ainda estão por decidir aparecem com as de hoje.
  const inDay = useMemo(() => (every ? all : all.filter((m) => m.day === day || (offset === 0 && m.day < day && isOpenMulti(m)))), [all, every, day, offset]);
  const list = useMemo(() => filterMultis(inDay, filter), [inDay, filter]), tally = multiTally(list), sports = sportsOfMultis(all), about = MULTI_KINDS.find((k) => k.id === filter.tipo)?.about;
  const change = (next: Partial<MultiFilter>) => { setShown(DAYS); setFilter({ ...filter, ...next }); }, filtered = JSON.stringify(filter) !== JSON.stringify(ANY_FILTER);
  const days = [...new Set(list.map((m) => m.day))].sort().reverse(), pick = { slip, togglePick };
  return (
    <div className="day-picks multiplas">
      <div className="multiplas-filtros">
        <div className="multiplas-dia"><DayPicker today={today} offset={offset} onChange={(next) => { setEvery(false); setOffset(next); }} /><button type="button" className="secondary-btn" aria-pressed={every} onClick={() => { setShown(DAYS); setEvery(!every); }}>Todos os dias</button></div>
        <label className="multiplas-procura"><Search size={17} aria-hidden="true" /><input type="search" value={filter.texto} onChange={(e) => change({ texto: e.target.value })} placeholder="Equipa ou aposta" aria-label="Procurar nas múltiplas" /></label>
        <select value={filter.tipo} onChange={(e) => change({ tipo: e.target.value as MultiFilter["tipo"] })} aria-label="Tipo de múltipla"><option value="">Todos os tipos</option>{MULTI_KINDS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
        <select value={filter.estado} onChange={(e) => change({ estado: e.target.value as MultiFilter["estado"] })} aria-label="Resultado"><option value="">Todos os resultados</option><option value="aberta">Por decidir</option><option value="certa">Certas</option><option value="errada">Erradas</option></select>
        <select value={filter.desporto} onChange={(e) => change({ desporto: e.target.value as AnySport | "" })} aria-label="Desporto"><option value="">Todos os desportos</option>{sports.map((s) => <option key={s} value={s}>{liveSportName(s)}</option>)}</select>
        <select value={filter.odd} onChange={(e) => change({ odd: Number(e.target.value) })} aria-label="Odd mínima"><option value={0}>Todas as odds</option><option value={1.5}>A partir de 1,50</option><option value={2}>A partir de 2</option><option value={5}>A partir de 5</option><option value={10}>A partir de 10</option></select>
      </div>
      <p className="multiplas-resumo" aria-live="polite"><b>{tally.total} {tally.total === 1 ? "múltipla" : "múltiplas"}</b>{tally.certas + tally.erradas > 0 && <span>{tally.certas} {tally.certas === 1 ? "certa" : "certas"} em {tally.certas + tally.erradas}</span>}{tally.abertas > 0 && <span>{tally.abertas} por decidir</span>}{filtered && <button type="button" className="link-btn" onClick={() => setFilter(ANY_FILTER)}>Limpar filtros</button>}</p>
      {about && <p className="muted-inline">{about}</p>}
      {!list.length ? <div className="empty-box"><div className="stack-sm">
        <span>{!feed && !stored ? (failed ? "Não consegui ler as múltiplas. Volto a tentar daqui a pouco." : "A carregar…") : inDay.length ? "Nenhuma múltipla com estes filtros." : offset === 0 ? "Hoje ainda não há nenhuma. São feitas a partir das 8 da manhã, quando há jogos que cheguem." : offset > 0 ? "As múltiplas são feitas no próprio dia." : "Não há múltiplas guardadas deste dia."}</span>
        {!every && all.length > 0 && <button type="button" className="secondary-btn" onClick={() => setEvery(true)}>{filtered ? "Procurar em todos os dias" : "Ver todos os dias"}</button>}
      </div></div>
        : !every ? <div className="multiplas-lista">{[...list].sort((a, b) => Number(isOpenMulti(b)) - Number(isOpenMulti(a))).map((m) => <Multipla key={m.id} multi={m} {...pick} />)}</div>
        : days.slice(0, shown).map((d) => { const own = list.filter((m) => m.day === d), t = multiTally(own); return <section key={d} aria-label={dayName(d)}><h2>{d === dashed(today) ? "Hoje" : dayName(d)}{t.certas + t.erradas > 0 && <span>{t.certas} {t.certas === 1 ? "certa" : "certas"} em {t.certas + t.erradas}</span>}</h2><div className="prog-multiplas">{own.map((m) => <LinhaMultipla key={m.id} m={m} {...pick} />)}</div></section>; })}
      {every && days.length > shown && <button type="button" className="secondary-btn" onClick={() => setShown(shown + DAYS)}>Ver dias anteriores</button>}
    </div>
  );
}
