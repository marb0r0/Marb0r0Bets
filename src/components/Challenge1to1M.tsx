import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Flame,
  RefreshCw,
  Rocket,
  Shuffle,
  Target,
  Trophy,
  X,
} from "lucide-react";
import {
  acceptCurrentProposal,
  buildChallengeProposal,
  computeStakeUnits,
  DEFAULT_MAX_CHALLENGE_LEGS,
  filterHighConsensus,
  formatUnits,
  loadChallengeHistory,
  loadChallengeState,
  MIN_CHALLENGE_LEGS,
  MIN_CONSENSUS,
  progressPct,
  rejectCurrentProposal,
  resetChallenge,
  setCurrentProposal,
  setStakeMode,
  settleChallengeEntry,
  startChallenge,
  type ChallengeEntry,
  type ChallengeProposal,
  type ChallengeState,
  type RawChallengeCandidate,
  type StakeMode,
} from "../lib/challenge-1m";
import { loadBoard, type MatchView } from "../lib/football";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { loadMultiSportBoard, type MultiSportEvent } from "../lib/multi-sport";

const SPORT_LABEL: Record<string, string> = {
  football: "Futebol",
  basketball: "Basquetebol",
  tennis: "Ténis",
  hockey: "Hóquei",
  baseball: "Basebol",
  "american-football": "Futebol Am.",
  mma: "MMA",
  handball: "Andebol",
  futsal: "Futsal",
  cs2: "CS2",
};

function pctLabel(v: number): string {
  return `${(v * 100).toFixed(0)}%`;
}

const emptyStorage = {
  getItem: () => null as string | null,
  setItem: () => {},
};

type LegPreset = "10plus" | "10" | "12plus" | "15plus" | "all";

const LEG_PRESET_BOUNDS: Record<LegPreset, { minLegs: number; maxLegs: number; label: string }> = {
  "10plus": { minLegs: MIN_CHALLENGE_LEGS, maxLegs: DEFAULT_MAX_CHALLENGE_LEGS, label: "10+ equipas (10–14)" },
  "10": { minLegs: MIN_CHALLENGE_LEGS, maxLegs: MIN_CHALLENGE_LEGS, label: "Exato 10 equipas" },
  "12plus": { minLegs: 12, maxLegs: 16, label: "12+ equipas (12–16)" },
  "15plus": { minLegs: 15, maxLegs: 22, label: "15+ equipas (15–22)" },
  all: { minLegs: MIN_CHALLENGE_LEGS, maxLegs: 30, label: "Todas disponíveis (≥10)" },
};

function footballCandidatesFromMatch(m: MatchView): RawChallengeCandidate[] {
  if (m.phase !== "pre" || !m.odds) return [];
  const out: RawChallengeCandidate[] = [];

  // 1) Vitória simples (1 ou 2) quando modelo ≥90% (e consenso de mercado alinhado quando existir)
  const straightOptions: Array<{ key: "1" | "2"; selection: string; odds: number; consensusProb: number | null }> = [
    {
      key: "1",
      selection: m.home,
      odds: m.odds.home,
      consensusProb: m.consensus ? m.consensus.home : null,
    },
    {
      key: "2",
      selection: m.away,
      odds: m.odds.away,
      consensusProb: m.consensus ? m.consensus.away : null,
    },
  ];
  for (const opt of straightOptions) {
    if (!Number.isFinite(opt.odds) || opt.odds <= 1.01) continue;
    const market = m.markets?.find((mk) => mk.group === "Resultado" && mk.name === opt.key);
    const modelProb = market && Number.isFinite(market.probability) ? market.probability : null;
    if (modelProb === null || modelProb < MIN_CONSENSUS) continue;
    if (opt.consensusProb !== null && opt.consensusProb < MIN_CONSENSUS - 0.03) continue;
    const score = opt.consensusProb !== null ? Math.min(modelProb, opt.consensusProb) : modelProb;
    if (score < MIN_CONSENSUS) continue;
    out.push({
      id: `fb:${m.id}:${opt.key}`,
      sport: "football",
      matchId: m.id,
      match: `${m.home} vs ${m.away}`,
      league: m.league,
      market: opt.key,
      selection: opt.selection,
      odds: opt.odds,
      consensusPct: score,
      probability: modelProb,
      kickoff: m.kickoff,
    });
  }

  // 2) Dupla hipótese (1X / X2) se não houver vitória simples ≥90% neste jogo
  if (out.length === 0) {
    const overround = 1 / m.odds.home + 1 / m.odds.draw + 1 / m.odds.away;
    const dcOptions: Array<{
      key: "1X" | "X2";
      selection: string;
      fairProb: number;
      consensusProb: number | null;
    }> = [
      {
        key: "1X",
        selection: `${m.home} ou Empate`,
        fairProb: overround > 0 ? (1 / m.odds.home + 1 / m.odds.draw) / overround : 0,
        consensusProb: m.consensus ? m.consensus.home + m.consensus.draw : null,
      },
      {
        key: "X2",
        selection: `${m.away} ou Empate`,
        fairProb: overround > 0 ? (1 / m.odds.draw + 1 / m.odds.away) / overround : 0,
        consensusProb: m.consensus ? m.consensus.draw + m.consensus.away : null,
      },
    ];
    for (const opt of dcOptions) {
      const market = m.markets?.find((mk) => mk.group === "Dupla hipótese" && mk.name === opt.key);
      const modelProb = market && Number.isFinite(market.probability) ? market.probability : null;
      if (modelProb === null || modelProb < MIN_CONSENSUS) continue;
      const effProb = opt.consensusProb !== null ? Math.min(modelProb, opt.consensusProb) : Math.min(modelProb, opt.fairProb);
      if (effProb < MIN_CONSENSUS) continue;
      const estOdds = opt.fairProb > 0 ? Math.max(1.03, Number((1 / (opt.fairProb * 1.04)).toFixed(2))) : 0;
      if (!Number.isFinite(estOdds) || estOdds <= 1.02) continue;
      out.push({
        id: `fb:${m.id}:${opt.key}`,
        sport: "football",
        matchId: m.id,
        match: `${m.home} vs ${m.away}`,
        league: m.league,
        market: opt.key,
        selection: opt.selection,
        odds: estOdds,
        consensusPct: effProb,
        probability: modelProb,
        kickoff: m.kickoff,
      });
    }
  }

  return out;
}

function multiSportCandidatesFromEvent(ev: MultiSportEvent): RawChallengeCandidate[] {
  if (ev.phase !== "pre") return [];
  const analysis = ev.analysis;
  if (!analysis) return [];

  const decorrelated = analysis.decorrelatedConsensus as
    | {
        weightedConsensusPct?: number;
        executedAgents?: number;
        side?: "home" | "away" | null;
        topSide?: "home" | "away" | null;
      }
    | null
    | undefined;

  const hasEnoughAgents =
    typeof decorrelated?.executedAgents === "number" ? decorrelated.executedAgents >= 6 : true;

  let consensus: number | null =
    hasEnoughAgents && typeof decorrelated?.weightedConsensusPct === "number"
      ? decorrelated.weightedConsensusPct
      : typeof analysis.consensusHomePct === "number"
        ? Math.max(analysis.consensusHomePct, 100 - analysis.consensusHomePct)
        : null;

  if (consensus !== null && consensus > 1) consensus = consensus / 100;

  const modelHome = analysis.modelProbHome;
  const modelAway = analysis.modelProbAway;

  // Fallback: usar probabilidade do modelo se ≥90% e não contrariada pelo conselho
  if (consensus === null || consensus < MIN_CONSENSUS) {
    if (modelHome != null && modelHome >= MIN_CONSENSUS) {
      consensus = modelHome;
    } else if (modelAway != null && modelAway >= MIN_CONSENSUS) {
      consensus = modelAway;
    }
  }
  if (consensus === null || consensus < MIN_CONSENSUS) return [];

  let side: "home" | "away" | null =
    decorrelated?.topSide ?? decorrelated?.side ?? null;
  if (!side && typeof analysis.consensusHomePct === "number") {
    side = analysis.consensusHomePct >= 50 ? "home" : "away";
  }
  if (!side && modelHome != null && modelAway != null) {
    side = modelHome >= modelAway ? "home" : "away";
  }
  if (!side) return [];

  let useOdds = side === "home" ? ev.odds?.homeOdds ?? null : ev.odds?.awayOdds ?? null;
  if (!useOdds || useOdds <= 1) {
    const fair = side === "home" ? modelHome : modelAway;
    if (fair && fair > 0.01 && fair < 0.99) useOdds = 1 / fair;
  }
  if (!useOdds || useOdds <= 1.01) return [];

  const prob =
    side === "home"
      ? modelHome ?? consensus
      : modelAway ?? consensus;

  return [
    {
      id: `ms:${ev.sport}:${ev.id}:${side}`,
      sport: ev.sport,
      matchId: String(ev.id),
      match: `${ev.home} vs ${ev.away}`,
      league: ev.competition,
      market: "ML",
      selection: side === "home" ? ev.home : ev.away,
      odds: useOdds,
      consensusPct: consensus,
      probability: prob ?? consensus,
      kickoff: ev.start,
    },
  ];
}

export default function Challenge1to1M({ dateOffset = 0 }: { dateOffset?: number }) {
  const [state, setState] = useState<ChallengeState>(() =>
    typeof window === "undefined"
      ? loadChallengeState(emptyStorage)
      : loadChallengeState(window.localStorage)
  );
  const [history, setHistory] = useState<ChallengeEntry[]>(() =>
    typeof window === "undefined" ? [] : loadChallengeHistory(window.localStorage)
  );
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState<RawChallengeCandidate[]>([]);
  const [poolInfo, setPoolInfo] = useState("");
  const [legPreset, setLegPreset] = useState<LegPreset>("10plus");
  const [seed, setSeed] = useState(() => Date.now());
  const [msg, setMsg] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);

  const persist = useCallback((next: ChallengeState) => {
    setState(next);
    if (typeof window !== "undefined") {
      // Um único push, já com debounce no App. Dois POSTs seguidos davam 409.
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    }
  }, []);

  const collectCandidates = useCallback(async () => {
    if (typeof window === "undefined") return [] as RawChallengeCandidate[];
    setLoading(true);
    setPoolInfo("A recolher jogos e consensos ≥90%…");
    const bestByMatchId = new Map<string, RawChallengeCandidate>();

    const upsertMatchCandidate = (c: RawChallengeCandidate) => {
      const prev = bestByMatchId.get(c.matchId);
      if (!prev) {
        bestByMatchId.set(c.matchId, c);
        return;
      }
      // Prefer straight 1/2/ML over Double Chance if both meet >=90%, else higher consensus
      const prevStraight = prev.market === "1" || prev.market === "2" || prev.market === "ML";
      const nextStraight = c.market === "1" || c.market === "2" || c.market === "ML";
      if ((nextStraight && !prevStraight) || (nextStraight === prevStraight && c.consensusPct > prev.consensusPct)) {
        bestByMatchId.set(c.matchId, c);
      }
    };

    let familyReliability: Record<string, number> = {};
    try {
      familyReliability = buildFamilyReliabilityMap(window.localStorage);
    } catch {
      familyReliability = {};
    }

    const scanDay = async (offset: number) => {
      // 1) Futebol — mercados (1, 2, 1X, X2) com probabilidade/consenso ≥90%
      try {
        const board = await loadBoard(offset, offset === dateOffset);
        const matches: MatchView[] = (board?.matches ?? []).filter((m) => m.phase === "pre");

        for (const m of matches) {
          for (const c of footballCandidatesFromMatch(m)) upsertMatchCandidate(c);
        }

        // 2) Refinar com consenso de agentes (quando ≥90%)
        try {
          const contexts: Record<string, MatchAgentContext | null> = {};
          const sample = matches.filter((m) => m.odds).slice(0, 20);
          await Promise.all(
            sample.map(async (m) => {
              try {
                contexts[m.id] = await loadMatchAgentContext(m.leagueId, m.id);
              } catch {
                contexts[m.id] = null;
              }
            })
          );

          const reports = runAgentsForBoard(matches, contexts);
          for (const r of reports) {
            const m = matches.find((x) => x.id === r.matchId);
            if (!m?.odds) continue;

            let consensus = 0;
            const votes = r.agentConsensus?.votes ?? [];
            if (votes.length >= 4) {
              try {
                const refined = refineEngineConsensusPct(votes, familyReliability);
                if (refined.side && refined.consensusPct > 0) {
                  consensus =
                    refined.consensusPct > 1
                      ? refined.consensusPct / 100
                      : refined.consensusPct;
                }
              } catch {
                /* ignore */
              }
            }
            if (!consensus) {
              const raw = r.agentConsensus?.consensusPct;
              if (typeof raw === "number" && raw > 0) {
                consensus = raw > 1 ? raw / 100 : raw;
              }
            }
            if (consensus < MIN_CONSENSUS) continue;

            const outcome =
              r.agentConsensus?.topOutcome ?? r.recommendation?.targetOutcome ?? null;
            let selection = "";
            let odds = 0;
            let market = "1X2";
            if (outcome === "1") {
              selection = m.home;
              odds = m.odds.home;
              market = "1";
            } else if (outcome === "2") {
              selection = m.away;
              odds = m.odds.away;
              market = "2";
            } else if (outcome === "X") {
              selection = "Empate";
              odds = m.odds.draw;
              market = "X";
            } else {
              continue;
            }
            if (!Number.isFinite(odds) || odds <= 1.01) continue;

            upsertMatchCandidate({
              id: `fb:${m.id}:${market}`,
              sport: "football",
              matchId: m.id,
              match: `${m.home} vs ${m.away}`,
              league: m.league,
              market,
              selection,
              odds,
              consensusPct: consensus,
              probability: consensus,
              kickoff: m.kickoff,
            });
          }
        } catch {
          /* agentes opcionais */
        }
      } catch {
        /* board futebol */
      }

      // 3) Multi-desporto
      try {
        const msBoard = await loadMultiSportBoard(offset, offset === dateOffset, {
          includeExpandedSports: true,
        });
        const events = msBoard?.events ?? [];
        for (const ev of events) {
          for (const c of multiSportCandidatesFromEvent(ev)) upsertMatchCandidate(c);
        }
      } catch {
        /* multi-sport opcional */
      }
    };

    try {
      const daysToScan = [dateOffset, dateOffset + 1, dateOffset + 2, dateOffset + 3];
      let scannedDays = 0;
      for (const offset of daysToScan) {
        await scanDay(offset);
        scannedDays++;
        const currentCount = filterHighConsensus([...bestByMatchId.values()], MIN_CONSENSUS).length;
        if (currentCount >= 22) break;
      }

      const filtered = filterHighConsensus([...bestByMatchId.values()], MIN_CONSENSUS);
      setCandidates(filtered);
      setPoolInfo(
        filtered.length >= MIN_CHALLENGE_LEGS
          ? `${filtered.length} elegíveis ≥${pctLabel(MIN_CONSENSUS)} (${scannedDays > 1 ? `${scannedDays} dias` : "dia atual"})`
          : `${filtered.length}/${MIN_CHALLENGE_LEGS} elegíveis ≥${pctLabel(MIN_CONSENSUS)} (${scannedDays} dias). Atualiza ou muda o dia.`
      );
      return filtered;
    } catch {
      setPoolInfo("Falha ao carregar mercados. Tenta outra vez.");
      setCandidates([]);
      return [] as RawChallengeCandidate[];
    } finally {
      setLoading(false);
    }
  }, [dateOffset]);

  const generateProposal = useCallback(
    async (
      forceNewSeed = false,
      overridePreset?: LegPreset,
      overridePool?: RawChallengeCandidate[]
    ) => {
      if (typeof window === "undefined") return;
      let pool = overridePool ?? candidates;
      if (!pool.length) {
        pool = await collectCandidates();
      }
      const nextSeed = forceNewSeed ? Date.now() : seed;
      if (forceNewSeed) setSeed(nextSeed);
      const excludeIds = forceNewSeed
        ? state.currentProposal?.legs.map((l) => l.id) ?? []
        : [];
      const bounds = LEG_PRESET_BOUNDS[overridePreset ?? legPreset];
      const proposal = buildChallengeProposal(pool, {
        preferMulti: true,
        minLegs: bounds.minLegs,
        maxLegs: bounds.maxLegs,
        minConsensus: MIN_CONSENSUS,
        seed: nextSeed,
        excludeIds,
        kellyK: state.kellyFraction,
      });
      if (!proposal) {
        const message =
          `Encontrados ${pool.length} jogo(s) com consenso ≥${pctLabel(MIN_CONSENSUS)}, abaixo do mínimo de ${bounds.minLegs} equipas independentes. Atualiza o pool ou seleciona outro dia.`;
        setMsg(message);
        persist(setCurrentProposal(window.localStorage, null, message));
        return;
      }
      const message = `Nova proposta: ${proposal.rationale}`;
      const next = setCurrentProposal(window.localStorage, proposal, message);
      persist(next);
      setMsg(message);
    },
    [
      candidates,
      collectCandidates,
      legPreset,
      seed,
      state.currentProposal,
      state.kellyFraction,
      persist,
    ]
  );

  useEffect(() => {
    void collectCandidates();
  }, [collectCandidates]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      setState(loadChallengeState(window.localStorage));
      setHistory(loadChallengeHistory(window.localStorage));
    };
    window.addEventListener("marb0ro:hydrated", sync);
    window.addEventListener("marb0ro:state-updated", sync);
    return () => {
      window.removeEventListener("marb0ro:hydrated", sync);
      window.removeEventListener("marb0ro:state-updated", sync);
    };
  }, []);

  useEffect(() => {
    if (!state.active || loading || candidates.length < MIN_CHALLENGE_LEGS) return;
    const cur = state.currentProposal;
    if (cur && (cur.legs.length < MIN_CHALLENGE_LEGS || cur.minConsensus < MIN_CONSENSUS)) {
      void generateProposal(true, undefined, candidates);
    }
  }, [state.active, state.currentProposal, loading, candidates, generateProposal]);

  const onStart = () => {
    if (typeof window === "undefined") return;
    const next = startChallenge(window.localStorage, {
      stakeMode: state.stakeMode,
      kellyFraction: state.kellyFraction,
    });
    persist(next);
    setMsg(next.lastMessage);
    void (async () => {
      const pool = await collectCandidates();
      await generateProposal(true, undefined, pool);
    })();
  };

  const onReset = () => {
    if (typeof window === "undefined") return;
    const next = resetChallenge(window.localStorage);
    persist(next);
    setConfirmReset(false);
    setMsg(next.lastMessage);
  };

  const onAccept = () => {
    if (typeof window === "undefined") return;
    const res = acceptCurrentProposal(window.localStorage);
    persist(res.state);
    setHistory(loadChallengeHistory(window.localStorage));
    setMsg(res.message);
  };

  const onReject = () => {
    if (typeof window === "undefined") return;
    const next = rejectCurrentProposal(window.localStorage);
    persist(next);
    setHistory(loadChallengeHistory(window.localStorage));
    setMsg(next.lastMessage);
  };

  const onSettle = (entryId: string, outcome: "won" | "lost" | "void") => {
    if (typeof window === "undefined") return;
    const next = settleChallengeEntry(window.localStorage, entryId, outcome);
    persist(next);
    setHistory(loadChallengeHistory(window.localStorage));
    setMsg(next.lastMessage);
  };

  const onModeChange = (mode: StakeMode) => {
    if (typeof window === "undefined") return;
    const next = setStakeMode(window.localStorage, mode);
    persist(next);
    setMsg(next.lastMessage);
  };

  const proposal: ChallengeProposal | null = state.currentProposal;
  const progress = progressPct(state.bankUnits, state.target);
  const acceptedOpen = history.filter((h) => h.status === "accepted");

  const previewStake = useMemo(() => {
    if (!proposal || state.bankUnits <= 0) return null;
    return computeStakeUnits(
      state.bankUnits,
      proposal,
      state.stakeMode,
      state.kellyFraction
    );
  }, [proposal, state.bankUnits, state.stakeMode, state.kellyFraction]);

  const bySport = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of candidates) {
      map[c.sport] = (map[c.sport] ?? 0) + 1;
    }
    return map;
  }, [candidates]);

  return (
    <div className="page-stack challenge-1m">
      <header className="panel" style={{ marginBottom: 16 }}>
        <div
          className="panel-head"
          style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}
        >
          <Rocket size={22} />
          <div>
            <h2 style={{ margin: 0 }}>Desafio 1 → 1 milhão</h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Múltiplas com mínimo {MIN_CHALLENGE_LEGS}+ equipas · consenso ≥ {pctLabel(MIN_CONSENSUS)} · Kelly ou
              all-in
            </p>
          </div>
        </div>

        <div className="kpi-grid" style={{ marginTop: 16 }}>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Banca</span>
              <Flame size={16} />
            </div>
            <strong>{formatUnits(state.bankUnits)} u.</strong>
            <small>Pico {formatUnits(state.peakUnits)}</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Progresso</span>
              <Target size={16} />
            </div>
            <strong>{progress.toFixed(2)}%</strong>
            <small>Meta {formatUnits(state.target)}</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Passo</span>
              <Trophy size={16} />
            </div>
            <strong>#{state.step}</strong>
            <small>{state.active ? "Ativo" : "Inativo"}</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Pool ≥{pctLabel(MIN_CONSENSUS)}</span>
              <Shuffle size={16} />
            </div>
            <strong>{loading ? "…" : candidates.length}</strong>
            <small>{poolInfo || "—"}</small>
          </div>
        </div>

        <div
          style={{
            marginTop: 12,
            height: 10,
            borderRadius: 6,
            background: "var(--border, #333)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${progress}%`,
              height: "100%",
              background:
                progress >= 100 ? "#22c55e" : "linear-gradient(90deg,#f59e0b,#ef4444)",
              transition: "width .4s ease",
            }}
          />
        </div>

        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            marginTop: 16,
            alignItems: "center",
          }}
        >
          {!state.active ? (
            <button type="button" className="btn primary" onClick={onStart} disabled={loading}>
              <Rocket size={16} /> Iniciar desafio (1 u.)
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => void generateProposal(true)}
                disabled={loading}
              >
                <RefreshCw size={16} /> Regenerar proposta
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void collectCandidates()}
                disabled={loading}
              >
                Atualizar pool
              </button>
            </>
          )}

          <label className="btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Equipas{" "}
            <select
              value={legPreset}
              onChange={(e) => {
                const nextPreset = e.target.value as LegPreset;
                setLegPreset(nextPreset);
                if (state.active) {
                  void generateProposal(true, nextPreset);
                }
              }}
              style={{ marginLeft: 4 }}
            >
              {(Object.entries(LEG_PRESET_BOUNDS) as Array<[LegPreset, { label: string }]>).map(
                ([key, cfg]) => (
                  <option key={key} value={key}>
                    {cfg.label}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Modo{" "}
            <select
              value={state.stakeMode}
              onChange={(e) => onModeChange(e.target.value as StakeMode)}
              style={{ marginLeft: 4 }}
            >
              <option value="kelly">Quarter Kelly</option>
              <option value="allin">All-in progressivo</option>
            </select>
          </label>

          {confirmReset ? (
            <>
              <button type="button" className="btn primary" onClick={onReset}>
                Confirmar reinício
              </button>
              <button type="button" className="btn ghost" onClick={() => setConfirmReset(false)}>
                Cancelar
              </button>
            </>
          ) : (
            <button type="button" className="btn ghost" onClick={() => setConfirmReset(true)}>
              Reiniciar
            </button>
          )}
        </div>

        {(msg || state.lastMessage) && (
          <p className="muted" style={{ marginTop: 12 }}>
            {msg || state.lastMessage}
          </p>
        )}

        {Object.keys(bySport).length > 0 && (
          <p className="muted" style={{ marginTop: 8, fontSize: 13 }}>
            Por desporto:{" "}
            {Object.entries(bySport)
              .map(([s, n]) => `${SPORT_LABEL[s] ?? s}: ${n}`)
              .join(" · ")}
          </p>
        )}
      </header>

      {loading && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <p className="muted">A carregar jogos e calcular consensos…</p>
        </section>
      )}

      {proposal && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div
            className="panel-head"
            style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}
          >
            <h3 style={{ margin: 0 }}>
              Proposta {proposal.kind === "multipla" ? "múltipla" : "simples"}
            </h3>
            <span className="badge">{proposal.legs.length} equipas</span>
            <span className="badge">{pctLabel(proposal.minConsensus)} mín.</span>
          </div>
          <p className="muted">{proposal.rationale}</p>
          <div style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Desporto</th>
                  <th>Jogo</th>
                  <th>Seleção</th>
                  <th>Odd</th>
                  <th>Consenso</th>
                </tr>
              </thead>
              <tbody>
                {proposal.legs.map((leg, idx) => (
                  <tr key={leg.id}>
                    <td className="mono-num">{idx + 1}</td>
                    <td>{SPORT_LABEL[leg.sport] ?? leg.sport}</td>
                    <td>
                      <div>{leg.match}</div>
                      <small className="muted">{leg.league}</small>
                    </td>
                    <td>
                      <strong>{leg.selection}</strong>
                      <small className="muted"> · {leg.market}</small>
                    </td>
                    <td>{leg.odds.toFixed(2)}</td>
                    <td>{pctLabel(leg.consensusPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div
            style={{
              marginTop: 12,
              display: "flex",
              alignItems: "center",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <strong style={{ fontSize: 18 }}>
              Odd combinada: {proposal.combinedOdds.toFixed(2)}
            </strong>
            {previewStake !== null && (
              <span className="muted">
                Stake sugerida: <strong>{formatUnits(previewStake)} u.</strong> (
                {state.stakeMode}
                {proposal.kellyQuarter != null
                  ? ` · Kelly¼ ${(proposal.kellyQuarter * 100).toFixed(2)}%`
                  : ""}
                )
              </span>
            )}
            {state.active && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn primary" onClick={onAccept}>
                  <Check size={16} /> Aceitar (entrar)
                </button>
                <button type="button" className="btn danger" onClick={onReject}>
                  <X size={16} /> Não aceito
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void generateProposal(true)}
                >
                  <Shuffle size={16} /> Outra
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {!proposal && state.active && !loading && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <p>
            Sem proposta ativa. Usa <strong>Regenerar proposta</strong> ou{" "}
            <strong>Atualizar pool</strong>.
          </p>
        </section>
      )}

      {acceptedOpen.length > 0 && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h3>Entradas abertas (liquidar o resultado)</h3>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {acceptedOpen.map((e) => (
              <li
                key={e.id}
                style={{
                  borderBottom: "1px solid var(--border,#333)",
                  padding: "12px 0",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 8,
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <div>
                  <strong>
                    {e.proposal.kind} @ {e.proposal.combinedOdds.toFixed(2)}
                  </strong>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {e.proposal.legs.map((l) => `${l.selection} (${l.match})`).join(" · ")}
                  </div>
                  <small>
                    Stake {formatUnits(e.stakeUnits)} u. · {e.stakeMode ?? "—"} ·{" "}
                    {new Date(e.decidedAt).toLocaleString("pt-PT")}
                  </small>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => onSettle(e.id, "won")}
                  >
                    Ganhou
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => onSettle(e.id, "lost")}
                  >
                    Perdeu
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => onSettle(e.id, "void")}
                  >
                    Anular
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel">
        <h3>Histórico do desafio</h3>
        {history.length === 0 ? (
          <p className="muted">Ainda sem decisões.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Tipo</th>
                  <th>Odd</th>
                  <th>Stake</th>
                  <th>Estado</th>
                  <th>Detalhe</th>
                </tr>
              </thead>
              <tbody>
                {[...history]
                  .reverse()
                  .slice(0, 40)
                  .map((e) => (
                    <tr key={e.id}>
                      <td>{new Date(e.decidedAt).toLocaleString("pt-PT")}</td>
                      <td>{e.proposal.kind}</td>
                      <td>{e.proposal.combinedOdds.toFixed(2)}</td>
                      <td>{formatUnits(e.stakeUnits)}</td>
                      <td>{e.status}</td>
                      <td>
                        <small>{e.proposal.legs.map((l) => l.selection).join(" + ")}</small>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
