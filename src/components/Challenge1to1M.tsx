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
  filterHighConsensus,
  formatUnits,
  loadChallengeHistory,
  loadChallengeState,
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
  MIN_CONSENSUS,
} from "../lib/challenge-1m";
import { loadBoard, type MatchView } from "../lib/football";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import {
  evaluateMultiSportEvent,
  loadMultiSportBoard,
  type MultiSportEvent,
} from "../lib/multi-sport";
import { computeMultiSportAgentWeights } from "../lib/multi-sport-agents";
import { loadMultiSportForecastLedger } from "../lib/multi-sport-ledger";
import { pushStateToServer } from "../lib/server-sync";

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
  getItem: () => null,
  setItem: () => {},
};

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
  const [preferMulti, setPreferMulti] = useState(true);
  const [seed, setSeed] = useState(() => Date.now());
  const [msg, setMsg] = useState("");

  const persist = useCallback((next: ChallengeState) => {
    setState(next);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      void pushStateToServer(window.localStorage);
    }
  }, []);

  const collectCandidates = useCallback(async () => {
    if (typeof window === "undefined") return [] as RawChallengeCandidate[];
    setLoading(true);
    setPoolInfo("A recolher jogos e consensos…");
    try {
      const storage = window.localStorage;
      const out: RawChallengeCandidate[] = [];

      const board = await loadBoard(dateOffset, true);
      const matches: MatchView[] = (board?.matches ?? []).filter((m) => m.phase === "pre");
      const contexts: Record<string, MatchAgentContext | null> = {};
      const sample = matches.slice(0, 24);
      await Promise.all(
        sample.map(async (m) => {
          try {
            contexts[m.id] = await loadMatchAgentContext(m.leagueId, m.id);
          } catch {
            contexts[m.id] = null;
          }
        })
      );

      let familyReliability: Record<string, number> = {};
      try {
        familyReliability = buildFamilyReliabilityMap(storage);
      } catch {
        familyReliability = {};
      }

      const reports = runAgentsForBoard(matches, contexts, undefined, {});
      for (const r of reports) {
        const m = matches.find((x) => x.id === r.matchId);
        if (!m?.odds) continue;

        let consensus = 0;
        const votes = r.agentConsensus?.votes ?? [];
        if (votes.length >= 3) {
          try {
            const refined = refineEngineConsensusPct(votes, familyReliability);
            if (refined.side && refined.consensusPct > 0) {
              consensus =
                refined.consensusPct > 1 ? refined.consensusPct / 100 : refined.consensusPct;
            }
          } catch {
            /* ignore refine errors */
          }
        }
        if (!consensus) {
          const raw = r.agentConsensus?.consensusPct;
          if (typeof raw === "number" && raw > 0) consensus = raw > 1 ? raw / 100 : raw;
        }
        if (consensus < MIN_CONSENSUS) continue;

        const outcome = r.agentConsensus?.topOutcome ?? r.recommendation?.targetOutcome;
        let selection = r.agentConsensus?.topSelection ?? "";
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
          const markets =
            m.markets?.filter(
              (mk) => mk.group === "Resultado" && Number(mk.probability) >= MIN_CONSENSUS
            ) ?? [];
          const best = [...markets].sort((a, b) => b.probability - a.probability)[0];
          if (!best) continue;
          market = best.name;
          selection = best.name === "1" ? m.home : best.name === "2" ? m.away : "Empate";
          odds =
            best.name === "1" ? m.odds.home : best.name === "2" ? m.odds.away : m.odds.draw;
          consensus = Math.max(consensus, best.probability);
        }

        if (!Number.isFinite(odds) || odds <= 1.01) continue;

        out.push({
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

      try {
        const msBoard = await loadMultiSportBoard(dateOffset, true, {
          includeExpandedSports: true,
        });
        const ledger = loadMultiSportForecastLedger(storage);
        const weights = computeMultiSportAgentWeights(ledger);
        const events: MultiSportEvent[] = (msBoard?.events ?? []).filter((e) => e.phase === "pre");

        for (const ev of events) {
          const analysis =
            ev.analysis ??
            evaluateMultiSportEvent(ev, {
              agentWeights: weights.agentWeights,
              familyWeights: weights.familyWeights,
            });

          const cons =
            analysis?.decorrelatedConsensus?.weightedConsensusPct ??
            analysis?.consensusHomePct ??
            null;
          if (cons === null || cons === undefined) continue;
          const consensus = cons > 1 ? cons / 100 : cons;
          if (consensus < MIN_CONSENSUS) continue;

          const side =
            analysis?.decorrelatedConsensus?.side ??
            (analysis?.modelProbHome != null && analysis?.modelProbAway != null
              ? analysis.modelProbHome >= analysis.modelProbAway
                ? "home"
                : "away"
              : null);
          if (!side) continue;

          let useOdds =
            side === "home" ? ev.odds?.homeOdds ?? null : ev.odds?.awayOdds ?? null;
          if (!useOdds || useOdds <= 1) {
            const fair =
              side === "home" ? analysis?.modelProbHome : analysis?.modelProbAway;
            if (fair && fair > 0.01 && fair < 0.99) useOdds = 1 / fair;
          }
          if (!useOdds || useOdds <= 1.01) continue;

          out.push({
            id: `ms:${ev.sport}:${ev.id}:${side}`,
            sport: ev.sport,
            matchId: String(ev.id),
            match: `${ev.home} vs ${ev.away}`,
            league: ev.competition,
            market: "ML",
            selection: side === "home" ? ev.home : ev.away,
            odds: useOdds,
            consensusPct: consensus,
            probability:
              side === "home"
                ? analysis?.modelProbHome ?? consensus
                : analysis?.modelProbAway ?? consensus,
            kickoff: ev.start,
          });
        }
      } catch {
        /* multi-sport opcional */
      }

      const filtered = filterHighConsensus(out);
      setCandidates(filtered);
      setPoolInfo(
        `${filtered.length} elegível(eis) ≥${pctLabel(MIN_CONSENSUS)} · ${out.length} analisadas`
      );
      return filtered;
    } catch {
      setPoolInfo("Falha ao carregar mercados. Tenta outra vez.");
      return [] as RawChallengeCandidate[];
    } finally {
      setLoading(false);
    }
  }, [dateOffset]);

  const generateProposal = useCallback(
    async (forceNewSeed = false) => {
      if (typeof window === "undefined") return;
      const pool = candidates.length ? candidates : await collectCandidates();
      const nextSeed = forceNewSeed ? Date.now() : seed;
      if (forceNewSeed) setSeed(nextSeed);
      const excludeIds = forceNewSeed
        ? state.currentProposal?.legs.map((l) => l.id) ?? []
        : [];
      const proposal = buildChallengeProposal(pool, {
        preferMulti,
        seed: nextSeed,
        excludeIds,
        kellyK: state.kellyFraction,
      });
      if (!proposal) {
        const message = "Sem candidatos com consenso ≥75% neste momento.";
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
      preferMulti,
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

  const onStart = () => {
    if (typeof window === "undefined") return;
    const next = startChallenge(window.localStorage, {
      stakeMode: state.stakeMode,
      kellyFraction: state.kellyFraction,
    });
    persist(next);
    setMsg(next.lastMessage);
    void generateProposal(true);
  };

  const onReset = () => {
    if (typeof window === "undefined") return;
    if (
      !window.confirm(
        "Reiniciar o desafio? O progresso atual será apagado (o histórico mantém-se)."
      )
    ) {
      return;
    }
    const next = resetChallenge(window.localStorage);
    persist(next);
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
              Consenso ≥ {pctLabel(MIN_CONSENSUS)} · simples/múltiplas · Quarter Kelly ou all-in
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
              <span>Pool ≥75%</span>
              <Shuffle size={16} />
            </div>
            <strong>{candidates.length}</strong>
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

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16, alignItems: "center" }}>
          {!state.active ? (
            <button type="button" className="btn primary" onClick={onStart}>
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
            <input
              type="checkbox"
              checked={preferMulti}
              onChange={(e) => setPreferMulti(e.target.checked)}
            />
            Preferir múltiplas
          </label>

          <label className="btn" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Modo
            <select
              value={state.stakeMode}
              onChange={(e) => onModeChange(e.target.value as StakeMode)}
              style={{ marginLeft: 4 }}
            >
              <option value="kelly">Quarter Kelly</option>
              <option value="allin">All-in progressivo</option>
            </select>
          </label>

          <button type="button" className="btn ghost" onClick={onReset}>
            Reiniciar
          </button>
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

      {proposal && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>
              Proposta {proposal.kind === "multipla" ? "múltipla" : "simples"}
            </h3>
            <span className="badge">{pctLabel(proposal.minConsensus)} consenso mín.</span>
          </div>
          <p className="muted">{proposal.rationale}</p>
          <div style={{ overflowX: "auto" }}>
            <table className="data-table" style={{ width: "100%" }}>
              <thead>
                <tr>
                  <th>Desporto</th>
                  <th>Jogo</th>
                  <th>Seleção</th>
                  <th>Odd</th>
                  <th>Consenso</th>
                </tr>
              </thead>
              <tbody>
                {proposal.legs.map((leg) => (
                  <tr key={leg.id}>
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
                Stake sugerida: <strong>{formatUnits(previewStake)} u.</strong>{" "}
                ({state.stakeMode}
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
                <button type="button" className="btn" onClick={() => void generateProposal(true)}>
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
            Sem proposta ativa. Carrega em <strong>Regenerar proposta</strong>.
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
                  <button type="button" className="btn primary" onClick={() => onSettle(e.id, "won")}>
                    Ganhou
                  </button>
                  <button type="button" className="btn danger" onClick={() => onSettle(e.id, "lost")}>
                    Perdeu
                  </button>
                  <button type="button" className="btn ghost" onClick={() => onSettle(e.id, "void")}>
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
