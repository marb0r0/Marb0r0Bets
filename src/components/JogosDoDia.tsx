import { useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import type { MatchView } from "../lib/football";
import type { AnySport, MultiSportEvent } from "../lib/multi-sport-types";
import { calledOff, overdue } from "../lib/percentagem";
import type { SlipPick } from "../types";
import FiltroDesporto, { type SportChoice } from "./FiltroDesporto";
import { LiveCredit, TableCredit } from "./LiveCredit";
import SportCard from "./sports/SportCard";

type Phase = "in" | "pre" | "post";
type Item = { id: string; sport: AnySport; fase: Phase | "late" | "off"; inicio: number; liga: string; nomes: string; jogo: MatchView | MultiSportEvent };
const PHASES: ReadonlyArray<{ id: "all" | Phase; name: string }> = [{ id: "all", name: "Todos" }, { id: "in", name: "Em direto" }, { id: "pre", name: "Por começar" }, { id: "post", name: "Terminados" }];
const LATE = 25 * 60_000, SHOWN: Record<Phase, number> = { in: 40, pre: 16, post: 10 };
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Os jogos de um dia, de todos os desportos ou só de um, na mesma lista e por hora. */
export default function JogosDoDia({ matches, events, day, loading, sport, onSport, card, mine = [], tools = false, search = "", slip, togglePick, empty }: {
  matches: readonly MatchView[]; events: readonly MultiSportEvent[]; /** AAAAMMDD */ day: string; loading: boolean; sport: SportChoice; onSport: (sport: SportChoice) => void;
  /** Cartão de um jogo de futebol. */ card: (match: MatchView) => ReactNode;
  /** Jogos das equipas seguidas: aparecem primeiro. */ mine?: readonly MatchView[];
  /** Estado, procura e competição. */ tools?: boolean; /** Procura com que a página abre. */ search?: string;
  slip: SlipPick[]; togglePick: (pick: SlipPick) => void; empty: ReactNode;
}) {
  const [phase, setPhase] = useState<"all" | Phase>("all"), [query, setQuery] = useState(search), [league, setLeague] = useState("all"), [more, setMore] = useState<Partial<Record<Phase, boolean>>>({});
  const [opened, setOpened] = useState(false);
  const all = useMemo((): Item[] => {
    const now = Date.now();
    return [
      ...matches.map((m): Item => ({ id: m.id, sport: "football", fase: m.phase === "post" && calledOff(m.detail) ? "off" : overdue(m, now) ? "late" : m.phase, inicio: Date.parse(m.kickoff), liga: m.league, nomes: `${m.home} – ${m.away}`, jogo: m })),
      ...events.map((e): Item => ({ id: e.id, sport: e.sport, fase: e.phase === "pre" && now - Date.parse(e.start) > LATE ? "late" : e.phase, inicio: Date.parse(e.start), liga: e.competition, nomes: `${e.home} – ${e.away}`, jogo: e })),
    ];
  }, [matches, events]);
  const counts = useMemo(() => { const out = new Map<AnySport, number>(); for (const g of all) out.set(g.sport, (out.get(g.sport) ?? 0) + 1); return out; }, [all]);
  const own = all.filter((g) => sport === "all" || g.sport === sport), leagues = [...new Set(own.map((g) => g.liga))].sort((a, b) => a.localeCompare(b, "pt-PT")), chosen = leagues.includes(league) ? league : "all", asked = plain(query.trim());
  const found = own.filter((g) => (chosen === "all" || g.liga === chosen) && (!asked || plain(`${g.nomes} ${g.liga}`).includes(asked)));
  const followed = new Set(mine.map((m) => m.id)), first = found.filter((g) => followed.has(g.id) && g.fase !== "off"), rest = found.filter((g) => !first.includes(g));
  const ball = (g: Item) => (g.sport === "football" ? 0 : 1);
  const listOf = (id: Phase) => rest.filter((g) => g.fase === id).sort((a, b) => (id === "in" ? ball(a) - ball(b) || a.inicio - b.inicio : id === "post" ? b.inicio - a.inicio : a.inicio - b.inicio) || ball(a) - ball(b));
  const single = asked && found.filter((g) => g.fase !== "off").length === 1 ? found[0].id : null;
  const draw = (g: Item) => (g.sport === "football" ? card(g.jogo as MatchView) : <SportCard key={g.id} event={g.jogo as MultiSportEvent} day={day} summary={null} openRequest={!opened && search !== "" && single === g.id} onOpened={() => setOpened(true)} slip={slip} togglePick={togglePick} />);
  const countOf = (id: "all" | Phase) => (id === "all" ? found.filter((g) => g.fase !== "off" && g.fase !== "late").length : found.filter((g) => g.fase === id).length);
  const late = rest.filter((g) => g.fase === "late"), off = rest.filter((g) => g.fase === "off");
  return (
    <div className="today jogos-dia">
      <FiltroDesporto value={sport} onChange={(value) => { onSport(value); setLeague("all"); }} counts={counts} />
      {tools && (
        <div className="filter-bar">
          <div className="segmented-tabs" role="tablist" aria-label="Estado dos jogos">
            {PHASES.map((p) => <button key={p.id} type="button" role="tab" aria-selected={phase === p.id} className={phase === p.id ? "seg-tab active" : "seg-tab"} onClick={() => setPhase(p.id)}>{p.name} <span className="tab-num">{countOf(p.id)}</span></button>)}
          </div>
          <div className="filter-controls">
            <div className="inline-search"><Search size={15} /><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar equipa ou liga" aria-label="Filtrar equipa ou liga" /></div>
            {leagues.length > 1 && <select value={chosen} onChange={(e) => setLeague(e.target.value)} aria-label="Filtrar por competição"><option value="all">Todas as competições</option>{leagues.map((name) => <option key={name} value={name}>{name}</option>)}</select>}
          </div>
        </div>
      )}
      {first.length > 0 && phase === "all" && <section aria-labelledby="dia-meus"><h2 id="dia-meus">Os teus jogos</h2><div className="match-list">{first.map(draw)}</div></section>}
      {([["in", "Em direto"], ["pre", "Próximos jogos"], ["post", "Terminados"]] as const).map(([id, name]) => {
        const list = phase !== "all" ? [...first.filter((g) => g.fase === id), ...listOf(id)] : listOf(id), visible = more[id] ? list : list.slice(0, !tools && id === "post" ? 4 : SHOWN[id]);
        if (!list.length || (phase !== "all" && phase !== id)) return null;
        return (
          <section key={id} aria-labelledby={`dia-${id}`}>
            <h2 id={`dia-${id}`}>{name} <span>{list.length}</span></h2>
            <div className="match-list">{visible.map(draw)}</div>
            {list.length > visible.length && <button type="button" className="secondary-btn" onClick={() => setMore((prev) => ({ ...prev, [id]: true }))}>Mostrar mais {list.length - visible.length} jogos</button>}
          </section>
        );
      })}
      {phase === "all" && late.length > 0 && <p className="muted-inline today-off">Ainda sem início confirmado: {late.map((g) => g.nomes).join("; ")}.</p>}
      {phase === "all" && off.length > 0 && <p className="muted-inline today-off">Não se jogaram: {off.map((g) => g.nomes).join("; ")}.</p>}
      {countOf(phase) === 0 && (loading
        ? <div className="skeleton-grid" aria-label="A carregar jogos">{[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><div className="skeleton-line w-40" /><div className="skeleton-line w-85" /></div>)}</div>
        : <div className="empty-box">{all.length ? "Nenhum jogo corresponde ao que escolheste." : empty}</div>)}
      {events.some((e) => e.slugs) && (sport === "all" || sport !== "football") && <LiveCredit />}
      {events.some((e) => e.sport === "handball" || e.sport === "volleyball") && (sport === "all" || sport === "handball" || sport === "volleyball") && <TableCredit />}
    </div>
  );
}
