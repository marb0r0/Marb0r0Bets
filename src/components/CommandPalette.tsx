import { lisbonTime } from "../lib/hora";
import { isAdmin } from "../lib/role";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  BrainCircuit,
  Crosshair,
  Database,
  LayoutDashboard,
  MessagesSquare,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  Target,
  Ticket,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import { addDays, clampOffset, dayText } from "../lib/calendar-month";
import { loadBoard, type MatchView } from "../lib/football";
import { matchesTerms, parseSearch } from "../lib/pesquisa";
import { PAGE_LABELS, type Page } from "../types";

type PaletteActionItem =
  | {
      kind: "match";
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      match: MatchView;
    }
  | {
      kind: "page";
      id: string;
      title: Page;
      subtitle: string;
      icon: typeof LayoutDashboard;
    }
  | {
      kind: "command";
      id: string;
      title: string;
      subtitle: string;
      icon: typeof RefreshCw;
      run: () => void;
    };

const ADMIN_PAGE: Page = "Modelos e auditoria";
const PAGE_ENTRIES: Array<{ title: Page; subtitle: string; icon: typeof LayoutDashboard }> = [
  { title: "Visão geral", subtitle: "Mais prováveis, jogos em direto e próximos jogos", icon: LayoutDashboard },
  { title: "Jogos e mercados", subtitle: "Todos os jogos de cada dia, de todos os desportos", icon: Crosshair },
  { title: "Scanner e simulador", subtitle: "Todos os prognósticos do dia, por jogo e por hora", icon: Target },
  { title: "Conversa ao vivo", subtitle: "Apostas enviadas com os jogos a decorrer", icon: MessagesSquare },
  { title: "Equipas e ligas", subtitle: "Classificações, plantéis e estatísticas", icon: Trophy },
  { title: "Resultados", subtitle: "Quantas saíram, certas e erradas", icon: Activity },
  { title: "Múltiplas", subtitle: "As de hoje e dos últimos dias", icon: Ticket },
  { title: "Modelos e auditoria", subtitle: "Agentes, calibração e histórico de acerto", icon: BrainCircuit },
  { title: "As minhas apostas", subtitle: "Banca, resultados e boletim", icon: Wallet },
  { title: "1 a 1 milhão", subtitle: "Desafio progressivo de juros compostos com disciplina", icon: Rocket },
];

export default function CommandPalette({
  open,
  onClose,
  matches,
  slipCount,
  onSelectPage,
  today,
  dayOffset,
  onOpenGame,
  onOpenDay,
  onFilterMatches,
  onRefreshFeed,
  onBootstrapHistory,
  onOpenSlip,
}: {
  open: boolean;
  onClose: () => void;
  matches: MatchView[];
  slipCount: number;
  onSelectPage: (page: Page) => void;
  /** Hoje, em AAAAMMDD. */
  today: string;
  /** Dia dos jogos em `matches`, contado a partir de hoje. */
  dayOffset: number;
  onOpenGame: (offset: number, matchId: string) => void;
  onOpenDay: (offset: number, query: string) => void;
  onFilterMatches: (query: string) => void;
  onRefreshFeed: () => void;
  onBootstrapHistory: () => void;
  onOpenSlip: () => void;
}) {
  const [input, setInput] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setInput("");
    setSelectedIndex(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 16);
    return () => window.clearTimeout(t);
  }, [open]);

  const search = useMemo(() => parseSearch(input, today), [input, today]);
  const searchDay = clampOffset(search.day ?? dayOffset);
  const [other, setOther] = useState<{ day: number; matches: MatchView[] } | null>(null);
  const [ahead, setAhead] = useState<{ terms: string; busy: boolean; day: number | null } | null>(null);
  const canSearchAhead = open && search.day === null && search.terms.length >= 3;
  useEffect(() => {
    if (!open || searchDay === dayOffset) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void loadBoard(searchDay).then((b) => { if (active) setOther({ day: searchDay, matches: b.matches }); }, () => { if (active) setOther({ day: searchDay, matches: [] }); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [open, searchDay, dayOffset]);
  const aheadRun = useRef(0);
  useEffect(() => { aheadRun.current++; setAhead(null); }, [input, open]);
  /** Procura o próximo jogo dia a dia, até uma semana. */
  const findAhead = async () => {
    const run = ++aheadRun.current, terms = search.terms;
    setAhead({ terms, busy: true, day: null });
    for (let day = 0; day <= 7; day++) {
      const found = await loadBoard(day).then((b) => b.matches, () => [] as MatchView[]);
      if (run !== aheadRun.current) return;
      if (found.some((m) => m.phase !== "post" && matchesTerms(m, terms))) {
        setOther({ day, matches: found.filter((m) => m.phase !== "post") });
        setAhead({ terms, busy: false, day });
        return;
      }
    }
    setAhead({ terms, busy: false, day: null });
  };
  const shownDay = ahead?.day ?? searchDay;
  const waiting = shownDay !== dayOffset && other?.day !== shownDay;
  const pool = shownDay === dayOffset && ahead?.day == null ? matches : other?.day === shownDay ? other.matches : [];
  const dayName = shownDay === 0 ? "hoje" : shownDay === 1 ? "amanhã" : shownDay === -1 ? "ontem" : dayText(addDays(today, shownDay), { weekday: "long", day: "numeric", month: "long" });

  const items = useMemo<PaletteActionItem[]>(() => {
    const q = input.trim().toLowerCase();
    const out: PaletteActionItem[] = [];

    const sortedMatches = [...pool]
      .filter((m) => {
        if (!q) return m.phase === "in" || Boolean(m.odds) || m.consensus?.highConfluence;
        return (!search.phase || m.phase === search.phase) && matchesTerms(m, search.terms);
      })
      .sort((a, b) => {
        const phaseRank = (p: MatchView["phase"]) => (p === "in" ? 0 : p === "pre" ? 1 : 2);
        return (
          phaseRank(a.phase) - phaseRank(b.phase) ||
          (b.odds ? 1 : 0) - (a.odds ? 1 : 0) ||
          Date.parse(a.kickoff) - Date.parse(b.kickoff)
        );
      })
      .slice(0, q ? 10 : 5);

    for (const m of sortedMatches) {
      const timeLabel =
        m.phase === "in"
          ? `${m.detail || "Direto"} · ${m.homeScore ?? 0}–${m.awayScore ?? 0}`
          : m.phase === "post"
            ? `Terminado · ${m.homeScore ?? 0}–${m.awayScore ?? 0}`
            : lisbonTime(m.kickoff);
      const oddsLabel = m.odds
        ? `1 ${m.odds.home.toFixed(2)} · X ${m.odds.draw.toFixed(2)} · 2 ${m.odds.away.toFixed(2)}`
        : `xG ${m.homeXg.toFixed(2)}–${m.awayXg.toFixed(2)}`;
      out.push({
        kind: "match",
        id: `m:${m.id}`,
        title: `${m.home} vs ${m.away}`,
        subtitle: `${m.league} · ${timeLabel} · ${oddsLabel}`,
        badge: m.phase === "in" ? "DIRETO" : "RAIO-X",
        match: m,
      });
    }

    const matchedPages = PAGE_ENTRIES.filter(
      (p) => (p.title !== ADMIN_PAGE || isAdmin()) && (!q || `${PAGE_LABELS[p.title]} ${p.title} ${p.subtitle}`.toLowerCase().includes(q))
    );
    for (const p of matchedPages) {
      out.push({
        kind: "page",
        id: `p:${p.title}`,
        title: p.title,
        subtitle: p.subtitle,
        icon: p.icon,
      });
    }

    const commands: Array<{
      id: string;
      title: string;
      subtitle: string;
      icon: typeof RefreshCw;
      keywords: string;
      run: () => void;
    }> = [
      {
        id: "cmd:slip",
        title: `Abrir Boletim (${slipCount})`,
        subtitle: "Gerir seleções, calcular EV conjunto e stake Kelly",
        icon: Ticket,
        keywords: "boletim betslip multipla kelly stake",
        run: onOpenSlip,
      },
      {
        id: "cmd:refresh",
        title: "Atualizar feed ESPN",
        subtitle: "Forçar recolha imediata de jogos, odds e marcadores",
        icon: RefreshCw,
        keywords: "atualizar refresh espn feed",
        run: onRefreshFeed,
      },
      {
        id: "cmd:history",
        title: "Sincronizar histórico das ligas",
        subtitle: "Recalcular força Dixon–Coles com últimos 28 dias",
        icon: Database,
        keywords: "historico dixon coles sincronizar ligas",
        run: onBootstrapHistory,
      },
    ];

    for (const c of commands) {
      if (!q || `${c.title} ${c.subtitle} ${c.keywords}`.toLowerCase().includes(q)) {
        out.push({
          kind: "command",
          id: c.id,
          title: c.title,
          subtitle: c.subtitle,
          icon: c.icon,
          run: c.run,
        });
      }
    }

    return out;
  }, [input, pool, search, slipCount, onOpenSlip, onRefreshFeed, onBootstrapHistory]);

  useEffect(() => {
    setSelectedIndex((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  if (!open) return null;

  const activateItem = (item: PaletteActionItem) => {
    if (item.kind === "match") {
      onOpenGame(shownDay, item.match.id);
    } else if (item.kind === "page") {
      onSelectPage(item.title);
    } else {
      item.run();
    }
    onClose();
  };

  return (
    <div
      className="cmdk-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Navegação rápida e pesquisa de jogos"
    >
      <button
        type="button"
        className="cmdk-backdrop"
        aria-label="Fechar pesquisa rápida"
        onClick={onClose}
      />
      <div className="cmdk-modal">
        <div className="cmdk-input-row">
          <Search size={17} className="cmdk-search-icon" />
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIndex((idx) => (items.length ? (idx + 1) % items.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIndex((idx) =>
                  items.length ? (idx - 1 + items.length) % items.length : 0
                );
              } else if (e.key === "Enter" && items[selectedIndex]) {
                e.preventDefault();
                activateItem(items[selectedIndex]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
            autoFocus
            placeholder="Ex.: jogo do Benfica amanhã"
            aria-label="Pesquisa rápida"
          />
          {input && (
            <button
              type="button"
              className="secondary-btn cmdk-filter-btn"
              onClick={() => {
                if (search.day !== null) onOpenDay(shownDay, search.terms);
                else onFilterMatches(search.terms || input.trim());
                onClose();
              }}
              title="Filtrar na lista completa de Jogos e mercados"
            >
              Filtrar em Jogos
            </button>
          )}
          <button
            type="button"
            className="icon-ghost-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={16} />
          </button>
        </div>

        {(search.day !== null || ahead || canSearchAhead) && (
          <div className="cmdk-day" role="status">
            {ahead?.busy ? "A procurar nos próximos 7 dias…"
              : ahead ? (ahead.day === null ? `Sem jogos de “${ahead.terms}” nos próximos 7 dias.` : `Próximo jogo: ${dayName}.`)
                : search.day !== null ? (waiting ? `A abrir os jogos de ${dayName}…` : `Jogos de ${dayName}.`)
                  : <button type="button" className="link-btn" onClick={() => void findAhead()}>Procurar o próximo jogo de “{search.terms}”</button>}
          </div>
        )}
        <div className="cmdk-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmdk-empty">
              {waiting ? "A carregar…" : <>Nenhum jogo, página ou ação corresponde a &ldquo;{input}&rdquo;.</>}
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIndex;
              if (item.kind === "match") {
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    key={item.id}
                    className={active ? "cmdk-row active" : "cmdk-row"}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => activateItem(item)}
                  >
                    <Crosshair size={16} className={item.match.phase === "in" ? "text-positive" : ""} />
                    <div className="cmdk-row-main">
                      <strong>{item.title}</strong>
                      <span>{item.subtitle}</span>
                    </div>
                    <span className={`cmdk-tag mono-num ${item.match.phase === "in" ? "is-live" : ""}`}>
                      {item.badge}
                    </span>
                  </button>
                );
              }
              const Icon = item.icon;
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  key={item.id}
                  className={active ? "cmdk-row active" : "cmdk-row"}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => activateItem(item)}
                >
                  <Icon size={16} />
                  <div className="cmdk-row-main">
                    <strong>{item.kind === "page" ? PAGE_LABELS[item.title] : item.title}</strong>
                    <span>{item.subtitle}</span>
                  </div>
                  <ArrowRight size={14} className="cmdk-arrow" />
                </button>
              );
            })
          )}
        </div>

        <div className="cmdk-foot mono-num">
          <span>↑↓ navegar</span>
          <span>↵ abrir Raio-X / secção</span>
          <span>ESC fechar</span>
        </div>
      </div>
    </div>
  );
}
