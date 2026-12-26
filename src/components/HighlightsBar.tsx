import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Flame } from "lucide-react";
import { isFavoriteMatch, useFavorites } from "../lib/favoritos";
import type { MatchView } from "../lib/football";
import { scoreAlert, type ScoreAlert } from "../lib/marcador";
import { pt } from "../pt/texto";
import SportIcon from "./SportIcon";
import { footballTicker, loadOtherSportsTicker, orderTicker, type TickerItem, type TickerSide, type TickerSport } from "../lib/ticker";

const SPORT_NAMES: Record<TickerSport, string> = { football: "Futebol", basketball: "Basquetebol", hockey: "Hóquei no gelo", "american-football": "Futebol americano" };

function Crest({ side }: { side: TickerSide }) {
  const [failed, setFailed] = useState(false);
  return side.logo && !failed
    ? <img className="ticker-crest" src={side.logo} alt="" width="24" height="24" loading="lazy" onError={() => setFailed(true)} />
    : <span className="ticker-crest is-text" aria-hidden="true">{side.name.replace(/^(FC|SC|CD|C\.D\.) /, "").slice(0, 3).toUpperCase()}</span>;
}

/** Barra no topo da aplicação com os jogos de hoje: em direto, a seguir e terminados. */
export function HighlightsBar({ matches, onOpen, onScore }: { matches: MatchView[]; onOpen: (item: TickerItem) => void; onScore: (alert: ScoreAlert) => void }) {
  /** Último marcador lido de cada jogo, para saber quem marcou. */
  const seen = useRef(new Map<string, { home: number; away: number }>());
  const [others, setOthers] = useState<TickerItem[]>([]);
  const [everything, setEverything] = useState(false);
  const [edges, setEdges] = useState({ left: false, right: false });
  const track = useRef<HTMLUListElement>(null);
  const live = others.some((item) => item.phase === "in");

  useEffect(() => {
    let active = true;
    const load = () => { if (!document.hidden) void loadOtherSportsTicker().then((items) => {
      if (!active) return;
      setOthers(items);
      for (const item of items) {
        const now = { home: Number(item.home.score ?? NaN), away: Number(item.away.score ?? NaN) }, key = `${item.sport}:${item.id}`, before = seen.current.get(key);
        if (!Number.isFinite(now.home) || !Number.isFinite(now.away)) continue;
        seen.current.set(key, now);
        const alert = before && item.phase === "in" ? scoreAlert(before, { matchId: item.id, sport: item.sport, league: item.league, when: pt(item.label), start: item.start, home: { ...item.home, score: now.home }, away: { ...item.away, score: now.away } }) : null;
        if (alert) onScore(alert);
      }
    }); };
    load();
    const timer = window.setInterval(load, live ? 30_000 : 300_000);
    document.addEventListener("visibilitychange", load);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, [live]);

  const favorites = useFavorites();
  const all = useMemo(() => {
    const mine = new Set(matches.filter((m) => isFavoriteMatch(favorites, m)).map((m) => m.id));
    const items = orderTicker([...footballTicker(matches), ...others]).map((item) => (item.sport === "football" && mine.has(item.id) ? { ...item, featured: true, mine: true } : { ...item, mine: false }));
    return [...items.filter((item) => item.mine && item.phase !== "post"), ...items.filter((item) => !item.mine || item.phase === "post")];
  }, [matches, others, favorites]);
  const featured = useMemo(() => all.filter((item) => item.featured), [all]);
  const items = everything || featured.length === 0 ? all : featured;

  const measure = () => {
    const el = track.current;
    if (!el) return;
    const next = { left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 };
    setEdges((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  };
  useEffect(() => {
    measure();
    const el = track.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [items.length]);
  const scroll = (direction: 1 | -1) => {
    const el = track.current;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el?.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: calm ? "auto" : "smooth" });
  };

  if (all.length === 0) return null;
  return (
    <section className="ticker" aria-label="Jogos de hoje em destaque">
      <button
        type="button" className="ticker-filter" aria-pressed={!everything} aria-label={everything ? "Todos os jogos de hoje. Mostrar só os destaques" : "Em destaque. Mostrar todos os jogos de hoje"}
        title={everything ? "Mostrar só os destaques" : "Mostrar todos os jogos de hoje"}
        onClick={() => { setEverything((v) => !v); track.current?.scrollTo({ left: 0 }); }}
      >
        <Flame size={16} aria-hidden="true" />
        <span>{everything ? "Todos" : "Em destaque"}</span>
      </button>
      <button type="button" className="ticker-arrow" aria-label="Jogos anteriores" disabled={!edges.left} onClick={() => scroll(-1)}><ChevronLeft size={18} /></button>
      <ul ref={track} onScroll={measure}>
        {items.map((item) => (
          <li key={`${item.sport}:${item.id}`}>
            <button
              type="button" className={`ticker-game is-${item.phase}`} onClick={() => onOpen(item)}
              title={`${item.home.name} – ${item.away.name}, ${item.league}`}
              aria-label={`${SPORT_NAMES[item.sport]}, ${item.league}: ${item.home.name} ${item.home.score ?? ""} – ${item.away.score ?? ""} ${item.away.name}. ${item.phase === "in" ? "Em direto, " : ""}${item.label}`}
            >
              <SportIcon className="ticker-sport" sport={item.sport} />
              <span className="ticker-label">{item.label}</span>
              <Crest side={item.home} />
              <b>{item.home.score !== null && item.away.score !== null ? `${item.home.score} - ${item.away.score}` : "-"}</b>
              <Crest side={item.away} />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="ticker-arrow" aria-label="Mais jogos" disabled={!edges.right} onClick={() => scroll(1)}><ChevronRight size={18} /></button>
    </section>
  );
}
