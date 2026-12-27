import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import {
  evaluateMultiSportEvent,
  loadMultiSportBoard,
  savedMultiSportBoard,
  loadMultiSportEventsForDateStr,
  loadMultiSportEventSummary,
  loadMultiSportStandings,
  MULTI_SPORT_STANDINGS_LEAGUES,
  type MultiSportBoard,
  type MultiSportEvent,
  type MultiSportEventSummary,
  type MultiSportStandings,
  type OtherSport,
} from "../lib/multi-sport";
import { footballDateKey } from "../lib/football";
import { computeMultiSportAgentWeights } from "../lib/multi-sport-agents";
import { SPORT_NAME, withClosingOdds } from "../lib/sport-card";
import type { SlipPick } from "../types";
import { fetchElo, fetchPoints } from "../lib/dados-client";
import { setPoints } from "../lib/pontos";
import { WORLD_LEAGUES } from "../lib/basquete-mundo";
import { LiveCredit, TableCredit } from "./LiveCredit";
import { setElo } from "../lib/elo";
import { emptySport, SPORT_ORDER } from "../lib/ligas-modalidades";
import { pushStateToServer } from "../lib/server-sync";
import { isAdmin } from "../lib/role";
import SportAccuracy from "./sports/SportAccuracy";
import SportPicks from "./sports/SportPicks";
import SportCard from "./sports/SportCard";
import SportIcon from "./SportIcon";
import SportStandings from "./sports/SportStandings";
import {
  appendMultiSportForecast,
  createMultiSportForecastSnapshot,
  findPendingMultiSportDates,
  loadMultiSportForecastLedger,
  saveMultiSportForecastLedger,
  settleMultiSportForecast,
  settleMultiSportRecordsFromEvents,
  type MultiSportForecastLedgerRecord,
} from "../lib/multi-sport-ledger";
import {
  computeMultiSportCalibrationAdjustment,
  evaluateMultiSportValidation,
  type MultiSportCalibrationAdjustment,
  type MultiSportValidationReport,
} from "../lib/multi-sport-calibration";

type Phase = MultiSportEvent["phase"];
const PHASES: Array<{ id: "all" | Phase; label: string }> = [
  { id: "all", label: "Todos" }, { id: "in", label: "Em direto" }, { id: "pre", label: "Por começar" }, { id: "post", label: "Terminados" },
];
/** Já devia ter começado e a fonte ainda não deu marcador. */
const LATE = 25 * 60_000;
const isLate = (e: MultiSportEvent) => e.phase === "pre" && Date.now() - Date.parse(e.start) > LATE;
type Section = Phase | "late";
const SECTIONS: Array<{ id: Section; title: string }> = [
  { id: "in", title: "Em direto" }, { id: "pre", title: "Próximos jogos" }, { id: "post", title: "Terminados" }, { id: "late", title: "Sem marcador" },
];
const GAMES_SHOWN = 12;

/** Os jogos das outras modalidades, com os mesmos cartões do futebol. */
export default function SportsHub({
  dateOffset,
  initialSearch = "",
  sport,
  onSport,
  slip = [],
  togglePick,
  onStateMutated,
}: {
  dateOffset: number;
  /** Equipa a mostrar ao chegar da barra de destaques. */
  initialSearch?: string;
  /** Separador aberto, escolhido aqui ou no menu. */
  sport: "all" | OtherSport;
  onSport: (sport: "all" | OtherSport) => void;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  onStateMutated?: () => void;
}) {
  const [board, setBoard] = useState<MultiSportBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [ledgerRecords, setLedgerRecords] = useState<MultiSportForecastLedgerRecord[]>(() =>
    typeof window === "undefined" ? [] : loadMultiSportForecastLedger(window.localStorage)
  );
  const ledgerRecordsRef = useRef(ledgerRecords);
  ledgerRecordsRef.current = ledgerRecords;
  const onStateMutatedRef = useRef(onStateMutated);
  onStateMutatedRef.current = onStateMutated;

  const [leagueStandingsMap, setLeagueStandingsMap] = useState<
    Record<string, MultiSportStandings>
  >({});
  const [summariesMap, setSummariesMap] = useState<
    Record<string, MultiSportEventSummary>
  >({});

  const requestSeqRef = useRef(0);
  const enrichedStandingsKeyRef = useRef<Set<string>>(new Set());
  const autoEnrichedEventIdsRef = useRef<Set<string>>(new Set());
  const crossDaySettledDatesRef = useRef<Set<string>>(new Set());
  const seenForecastIdsRef = useRef<Set<string> | null>(null);
  const settledForecastIdsRef = useRef<Set<string> | null>(null);
  const lastEnrichedLedgerSigRef = useRef("");

  const boardDateOffsetRef = useRef<number | null>(null);
  const refresh = async (force = false) => {
    const seq = ++requestSeqRef.current;
    const requestedOffset = dateOffset;
    if (!force) setLoading(true);
    try {
      if (!force) {
        // Os últimos jogos vistos aparecem logo; os de agora entram à medida que cada fonte responde.
        const kept = savedMultiSportBoard(requestedOffset);
        if (kept) { boardDateOffsetRef.current = requestedOffset; setBoard({ ...kept, status: "partial" }); }
      }
      const ratings = Promise.all([fetchElo(), fetchPoints()]).then(([elo, points]) => { setElo(elo); setPoints(points); });
      const showing = boardDateOffsetRef.current === requestedOffset;
      const next = await loadMultiSportBoard(requestedOffset, force, {
        includeExpandedSports: true,
        ...(showing ? {} : { onPartial: (part: MultiSportBoard) => { void ratings.then(() => { if (seq === requestSeqRef.current && boardDateOffsetRef.current !== requestedOffset) setBoard(part); }); } }),
      });
      await ratings;
      if (seq !== requestSeqRef.current) return;
      setBoard((prev) => {
        if (
          prev &&
          boardDateOffsetRef.current === requestedOffset &&
          prev.events.length > 0 &&
          next.events.length === 0 &&
          next.status === "unavailable"
        ) {
          return { ...prev, status: "partial" };
        }
        boardDateOffsetRef.current = requestedOffset;
        return next;
      });
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void refresh();
  }, [dateOffset]);

  // Preload official league standings for active sports on the board
  useEffect(() => {
    const evList = board?.events ?? [];
    if (!evList.length) return;
    const needed = MULTI_SPORT_STANDINGS_LEAGUES.filter((cfg) => {
      const key = `${cfg.espnSport}:${cfg.slug}`;
      if (enrichedStandingsKeyRef.current.has(key)) return false;
      return evList.some(
        (e) => e.espnSport === cfg.espnSport && e.espnSlug === cfg.slug
      );
    });
    if (!needed.length) return;
    let active = true;
    for (const cfg of needed) {
      enrichedStandingsKeyRef.current.add(`${cfg.espnSport}:${cfg.slug}`);
    }
    void Promise.all(
      needed.map(async (cfg) => {
        const res = await loadMultiSportStandings(cfg.sport, cfg.espnSport, cfg.slug);
        return [`${cfg.espnSport}:${cfg.slug}`, res] as const;
      })
    ).then((pairs) => {
      if (!active) return;
      const validPairs = pairs.filter(([, v]) => v.status === "available");
      if (!validPairs.length) return;
      setLeagueStandingsMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of validPairs) {
          next[k] = v;
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [board]);

  // Proactively enrich live events + top featured pre-match events with ESPN Summary (up to 14)
  useEffect(() => {
    const evList = board?.events ?? [];
    if (!evList.length) return;
    const targets = evList
      .filter(
        (e) =>
          (e.phase === "in" || e.phase === "pre") &&
          e.espnSport &&
          e.espnSlug &&
          /^\d+$/.test(e.id) &&
          !autoEnrichedEventIdsRef.current.has(e.id)
      )
      .sort(
        (a, b) =>
          (a.phase === "in" ? 0 : 1) - (b.phase === "in" ? 0 : 1) ||
          (b.odds ? 1 : 0) - (a.odds ? 1 : 0) ||
          (b.analysis?.reliabilityScore ?? 0) - (a.analysis?.reliabilityScore ?? 0)
      )
      .slice(0, 14);
    if (!targets.length) return;
    let active = true;
    for (const t of targets) autoEnrichedEventIdsRef.current.add(t.id);
    void Promise.all(
      targets.map(async (t) => {
        const res = await loadMultiSportEventSummary(
          t.espnSport!,
          t.espnSlug!,
          t.id
        );
        return [t.id, res] as const;
      })
    ).then((pairs) => {
      if (!active || !pairs.length) return;
      setSummariesMap((prev) => {
        const next = { ...prev };
        for (const [id, s] of pairs) next[id] = s;
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [board]);

  const calibrationBySport = useMemo(() => {
    const map: Record<string, MultiSportCalibrationAdjustment> = {};
    const sports = new Set(ledgerRecords.map((r) => r.sport));
    for (const sport of sports) {
      map[sport] = computeMultiSportCalibrationAdjustment(ledgerRecords, sport);
    }
    return map;
  }, [ledgerRecords]);

  const validationBySport = useMemo(() => {
    const reports = evaluateMultiSportValidation(ledgerRecords, { minSample: 20 });
    const map: Record<string, MultiSportValidationReport> = {};
    for (const rep of reports) map[rep.sport] = rep;
    return map;
  }, [ledgerRecords]);

  const agentLearningOverall = useMemo(
    () => computeMultiSportAgentWeights(ledgerRecords),
    [ledgerRecords]
  );

  const agentLearningBySport = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeMultiSportAgentWeights>> = {};
    const sports = new Set(ledgerRecords.map((r) => r.sport));
    for (const sport of sports) {
      map[sport] = computeMultiSportAgentWeights(ledgerRecords, sport);
    }
    return map;
  }, [ledgerRecords]);

  // Re-evaluate events whenever standings, summary, empirical calibration, or agent weights arrive
  const enrichedEvents = useMemo(() => {
    const base = board?.events ?? [];
    return base.map((raw) => {
      const ev = withClosingOdds(raw, summariesMap[raw.id] ?? null);
      const stKey = ev.espnSport && ev.espnSlug ? `${ev.espnSport}:${ev.espnSlug}` : "";
      const st = stKey ? leagueStandingsMap[stKey] ?? null : null;
      const sum = summariesMap[ev.id] ?? null;
      const calAdj = calibrationBySport[ev.sport] ?? null;
      const sportWeights = agentLearningBySport[ev.sport] ?? agentLearningOverall;
      const valRep = validationBySport[ev.sport] ?? null;
      return {
        ...ev,
        analysis: evaluateMultiSportEvent(ev, {
          standings: st,
          summary: sum,
          calibrationAdjustment: calAdj,
          agentWeights: sportWeights.agentWeights,
          familyWeights: sportWeights.familyWeights,
          validationReport: valRep,
        }),
      };
    });
  }, [board, leagueStandingsMap, summariesMap, calibrationBySport, agentLearningBySport, agentLearningOverall, validationBySport]);

  useEffect(() => {
    if (!enrichedEvents.length || typeof window === "undefined") return;
    const batchSig = enrichedEvents
      .map(
        (ev) =>
          `${ev.id}:${ev.phase}:${ev.homeScore ?? ""}:${ev.awayScore ?? ""}:${ev.analysis?.modelProbHome ?? ""}:${ev.analysis?.basis ?? ""}`
      )
      .join("|");
    if (batchSig === lastEnrichedLedgerSigRef.current) return;
    lastEnrichedLedgerSigRef.current = batchSig;

    if (!seenForecastIdsRef.current) {
      seenForecastIdsRef.current = new Set(ledgerRecordsRef.current.map((r) => r.id));
    }
    if (!settledForecastIdsRef.current) {
      settledForecastIdsRef.current = new Set(
        ledgerRecordsRef.current.filter((r) => r.status !== "pending").map((r) => r.id)
      );
    }

    let records = ledgerRecordsRef.current;
    let changed = false;
    const now = new Date().toISOString();

    for (const event of enrichedEvents) {
      if (
        event.phase === "pre" &&
        event.analysis &&
        event.analysis.modelProbHome !== null &&
        event.analysis.modelProbAway !== null &&
        (event.analysis.basis.startsWith("Baseline exploratório Log5") ||
          event.analysis.basis.startsWith("Modelo exploratório Log5") ||
          event.analysis.basis.startsWith("Elo com"))
      ) {
        const snapId = `${event.sport}:${event.competition}:${event.id}:${event.start}:log5-wl-exploratory-v1`;
        if (!seenForecastIdsRef.current.has(snapId)) {
          const modelVersion = "log5-pyth-70agents-v4";
          const votesSummary = (event.analysis.fullCouncil ?? event.analysis.agentCouncil ?? [])
            .filter((v): v is typeof v & { vote: "home" | "away" } => v.status === "executed" && (v.vote === "home" || v.vote === "away"))
            .map((v) => ({
              id: v.id,
              family: v.family,
              vote: v.vote,
              confidence: v.confidence,
            }));
          const snapshot = createMultiSportForecastSnapshot({
            id: snapId,
            event,
            modelVersion,
            probabilityHome: event.analysis.modelProbHome,
            probabilityAway: event.analysis.modelProbAway,
            forecastAt: now,
            agentVotesSummary: votesSummary,
          });
          if (snapshot) {
            seenForecastIdsRef.current.add(snapId);
            const next = appendMultiSportForecast(records, snapshot);
            if (next !== records) {
              records = next;
              changed = true;
            }
          }
        }
      }

      if (event.phase === "post" && event.homeScore !== null && event.awayScore !== null) {
        const homeScore = Number(event.homeScore);
        const awayScore = Number(event.awayScore);
        if (Number.isFinite(homeScore) && Number.isFinite(awayScore) && homeScore !== awayScore) {
          const idPrefix = `${event.sport}:${event.competition}:${event.id}:${event.start}:`;
          const record = records.find(
            (item) =>
              item.id.startsWith(idPrefix) &&
              item.status === "pending" &&
              !settledForecastIdsRef.current!.has(item.id)
          );
          if (record) {
            settledForecastIdsRef.current.add(record.id);
            const nextRecords = settleMultiSportForecast(
              records,
              record.id,
              homeScore > awayScore ? "home" : "away",
              now
            );
            if (nextRecords !== records) {
              records = nextRecords;
              changed = true;
            }
          }
        }
      }
    }

    if (changed) {
      const persisted = saveMultiSportForecastLedger(window.localStorage, records);
      ledgerRecordsRef.current = records;
      setLedgerRecords(records);
      if (persisted) {
        if (onStateMutatedRef.current) onStateMutatedRef.current();
        else void pushStateToServer(window.localStorage);
      }
    }
  }, [enrichedEvents]);

  // Cross-day batch auto-settlement
  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = ledgerRecordsRef.current.length
      ? ledgerRecordsRef.current
      : loadMultiSportForecastLedger(window.localStorage);
    const pendingDates = findPendingMultiSportDates(stored, undefined, Date.now(), 3).filter(
      (d) => !crossDaySettledDatesRef.current.has(d)
    );
    if (!pendingDates.length) return;
    let active = true;
    for (const d of pendingDates) crossDaySettledDatesRef.current.add(d);

    void Promise.all(pendingDates.map((d) => loadMultiSportEventsForDateStr(d, true))).then(
      (eventBatches) => {
        if (!active) return;
        const allPastEvents = eventBatches.flat();
        if (!allPastEvents.length) return;
        const latest = ledgerRecordsRef.current.length
          ? ledgerRecordsRef.current
          : loadMultiSportForecastLedger(window.localStorage);
        const settled = settleMultiSportRecordsFromEvents(latest, allPastEvents);
        if (settled.settledCount > 0) {
          if (settledForecastIdsRef.current) {
            for (const r of settled.records) {
              if (r.status !== "pending") settledForecastIdsRef.current.add(r.id);
            }
          }
          const persisted = saveMultiSportForecastLedger(window.localStorage, settled.records);
          ledgerRecordsRef.current = settled.records;
          setLedgerRecords(settled.records);
          if (persisted) {
            if (onStateMutatedRef.current) onStateMutatedRef.current();
            else void pushStateToServer(window.localStorage);
          }
        }
      }
    );
    return () => {
      active = false;
    };
  }, [board]);

  const hasLive = useMemo(
    () => enrichedEvents.some((e) => e.phase === "in"),
    [enrichedEvents]
  );

  useEffect(() => {
    const intervalMs = hasLive ? 20_000 : 60_000;
    const timer = window.setInterval(() => void refresh(true), intervalMs);
    return () => window.clearInterval(timer);
  }, [dateOffset, hasLive]);

  const [phase, setPhase] = useState<"all" | Phase>("all");
  const [search, setSearch] = useState(initialSearch);
  const [showAll, setShowAll] = useState<Partial<Record<Section, boolean>>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [extra, setExtra] = useState<"standings" | "accuracy" | null>(null);
  const day = footballDateKey(dateOffset);

  const sports = useMemo(() => {
    const count = new Map<OtherSport, number>();
    for (const event of enrichedEvents) count.set(event.sport, (count.get(event.sport) ?? 0) + 1);
    return SPORT_ORDER.map((id): [OtherSport, number] => [id, count.get(id) ?? 0]);
  }, [enrichedEvents]);
  const activeSport = sport;
  const tabsRef = useRef<HTMLDivElement>(null);
  // Num telemóvel nem todos os separadores cabem: o escolhido fica sempre à vista.
  useEffect(() => {
    const row = tabsRef.current, own = row?.querySelector<HTMLElement>("[aria-selected=true]");
    if (row && own) row.scrollTo({ left: own.offsetLeft - (row.clientWidth - own.offsetWidth) / 2 });
  }, [sport, loading]);
  const [league, setLeague] = useState("all");
  // Os campeonatos portugueses e europeus à frente; os outros por número de jogos.
  const leagues = useMemo(() => {
    const count = new Map<string, number>();
    for (const event of enrichedEvents) if (activeSport === "all" || event.sport === activeSport) count.set(event.competition, (count.get(event.competition) ?? 0) + 1);
    const place = (name: string) => { const at = WORLD_LEAGUES.slice(0, 6).findIndex((l) => l.name === name); return at < 0 ? 99 : at; };
    return [...count].sort((a, b) => place(a[0]) - place(b[0]) || b[1] - a[1] || a[0].localeCompare(b[0], "pt-PT"));
  }, [enrichedEvents, activeSport]);
  const activeLeague = leagues.some(([name]) => name === league) ? league : "all";
  const found = useMemo(() => {
    const query = search.trim().toLowerCase();
    return enrichedEvents
      .filter((event) => activeSport === "all" || event.sport === activeSport)
      .filter((event) => activeLeague === "all" || event.competition === activeLeague)
      .filter((event) => !query || `${event.home} ${event.away} ${event.competition} ${SPORT_NAME[event.sport]}`.toLowerCase().includes(query))
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.home.localeCompare(b.home));
  }, [enrichedEvents, activeSport, activeLeague, search]);
  const countOf = (id: "all" | Phase) => (id === "all" ? found.length : found.filter((event) => event.phase === id).length);
  const openPick = (id: string) => {
    const event = enrichedEvents.find((item) => item.id === id);
    if (!event) return;
    setPhase("all");
    setSearch("");
    if (activeSport !== "all" && event.sport !== activeSport) onSport("all");
    setLeague("all");
    setShowAll((prev) => ({ ...prev, [event.phase]: true }));
    setOpenId(id);
  };

  if (loading && !board) {
    return (
      <div className="skeleton-grid" aria-label="A carregar jogos">
        {[0, 1, 2].map((i) => (
          <div className="skeleton-card" key={i}>
            <div className="skeleton-line w-40" />
            <div className="skeleton-line w-85" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="games today sports">
      <div className="sport-tabs" role="tablist" aria-label="Desporto" ref={tabsRef}>
          {([["all", enrichedEvents.length], ...sports] as Array<["all" | OtherSport, number]>).map(([id, count]) => (
            <button key={id} type="button" role="tab" aria-selected={activeSport === id} className={count ? undefined : "is-empty"} onClick={() => { onSport(id); setLeague("all"); }}>
              <span className="sport-tab-icon">{id === "all" ? <span className="sport-tab-zero" /> : <SportIcon sport={id} size={24} />}{count > 0 && <b>{count}</b>}</span>{id === "all" ? "Todas" : SPORT_NAME[id]}
            </button>
          ))}
        </div>
      {activeSport === "all" && (
        <SportPicks events={enrichedEvents} day={day} onOpen={openPick} slip={slip} togglePick={togglePick} />
      )}

      <div className="filter-bar">
        <div className="segmented-tabs" role="tablist" aria-label="Estado dos jogos">
          {PHASES.map((item) => (
            <button
              type="button" key={item.id} role="tab" aria-selected={phase === item.id}
              className={phase === item.id ? "seg-tab active" : "seg-tab"} onClick={() => setPhase(item.id)}
            >
              {item.label} <span className="tab-num">{countOf(item.id)}</span>
            </button>
          ))}
        </div>
        <div className="filter-controls">
          <div className="inline-search">
            <Search size={15} />
            <input
              type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Procurar equipa ou liga" aria-label="Filtrar equipa ou liga"
            />
          </div>
          {leagues.length > 1 && (
            <select value={activeLeague} onChange={(e) => setLeague(e.target.value)} aria-label="Filtrar por competição">
              <option value="all">Todas as competições</option>
              {leagues.map(([name, count]) => <option key={name} value={name}>{name} ({count})</option>)}
            </select>
          )}
        </div>
      </div>

      {SECTIONS.map(({ id, title }) => {
        const list = found.filter((event) => (id === "late" ? isLate(event) : event.phase === id && !isLate(event)) && (phase === "all" || event.phase === phase));
        if (id === "post") list.reverse();
        if (list.length === 0) return null;
        const visible = showAll[id] ? list : list.slice(0, GAMES_SHOWN);
        return (
          <section key={id} aria-labelledby={`sports-${id}`}>
            <h2 id={`sports-${id}`}>{title}</h2>
            {id === "late" && <p className="muted-inline">Já deviam ter começado, mas a fonte ainda não deu o marcador.</p>}
            <div className="match-list">
              {visible.map((event) => (
                <SportCard
                  key={event.id}
                  event={event}
                  day={day}
                  summary={summariesMap[event.id] ?? null}
                  onSummaryLoaded={(summary) => setSummariesMap((prev) => ({ ...prev, [event.id]: summary }))}
                  openRequest={openId === event.id}
                  onOpened={() => setOpenId(null)}
                  slip={slip}
                  togglePick={togglePick}
                />
              ))}
            </div>
            {list.length > visible.length && (
              <button type="button" className="secondary-btn" onClick={() => setShowAll((prev) => ({ ...prev, [id]: true }))}>
                Mostrar mais {list.length - visible.length} jogos
              </button>
            )}
          </section>
        );
      })}

      {(phase === "all" ? found : found.filter((event) => event.phase === phase)).length === 0 && (
        <div className="empty-box">
          {board?.status === "unavailable"
            ? "Não foi possível carregar os jogos. A app volta a tentar sozinha dentro de um minuto."
            : enrichedEvents.length === 0
              ? "Não há jogos de outras modalidades neste dia."
              : activeSport !== "all" && !enrichedEvents.some((event) => event.sport === activeSport)
              ? emptySport(activeSport, day)
              : "Nenhum jogo corresponde ao que escolheste."}
        </div>
      )}

      <section>
        <div className="sports-extra">
          {([["standings", "Classificações"], ["accuracy", "Quanto acertam os agentes"]] as const).filter(([id]) => id === "standings" || isAdmin()).map(([id, label]) => (
            <button type="button" key={id} className="secondary-btn" aria-expanded={extra === id} onClick={() => setExtra((prev) => (prev === id ? null : id))}>
              {label}
            </button>
          ))}
        </div>
        {extra === "standings" && <div className="full-panel"><SportStandings /></div>}
        {extra === "accuracy" && (
          <div className="full-panel">
            <SportAccuracy records={ledgerRecords} validationBySport={validationBySport} calibrationBySport={calibrationBySport} learning={agentLearningOverall} />
          </div>
        )}
      </section>
      {enrichedEvents.some((event) => event.slugs) && <LiveCredit />}
      {enrichedEvents.some((event) => event.sport === "handball" || event.sport === "volleyball") && <TableCredit />}
    </div>
  );
}
