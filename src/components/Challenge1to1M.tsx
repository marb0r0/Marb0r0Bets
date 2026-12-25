import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Flame,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Shuffle,
  Target,
  Trophy,
  X,
} from "lucide-react";
import {
  acceptCurrentProposal,
  autoSettleChallengeEntries,
  buildChallengeProposal,
  computeStakeUnits,
  DEFAULT_MAX_CHALLENGE_LEGS,
  evaluateProposalFairStats,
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
  summarizeOpenEntryProgress,
  type ChallengeEntry,
  type ChallengeProposal,
  type ChallengeScoreSourceMatch,
  type ChallengeScoreSourceMultiSport,
  type ChallengeSettlementSources,
  type ChallengeState,
  type RawChallengeCandidate,
  type StakeMode,
} from "../lib/challenge-1m";
import { isEspnRateLimited, loadBoard, type MatchView } from "../lib/football";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import { loadAgentLearningState } from "../lib/agent-learning";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { loadHistoricalResults } from "../lib/historical-ledger";
import { loadMultiSportBoard, type MultiSportEvent } from "../lib/multi-sport";

const SPORT_LABEL: Record<string, string> = {
  football: "Futebol",
  basketball: "Basquetebol",
  tennis: "Ténis",
  hockey: "Hóquei",
  baseball: "Basebol",
  "american-football": "Futebol Am.",
  mma: "MMA",
  rugby: "Râguebi",
  volleyball: "Voleibol",
  "australian-football": "Futebol australiano",
  lacrosse: "Lacrosse",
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

const ENTRY_STATUS_LABEL: Record<ChallengeEntry["status"], string> = {
  accepted: "Aberta",
  pending: "Pendente",
  won: "Ganha",
  lost: "Perdida",
  void: "Anulada",
  rejected: "Recusada",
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

  // Guardiões anti-armadilha: excluir eventos retidos ou com >=2 vetos ou fiabilidade insuficiente
  if (analysis.precisionShield?.tier === "Retido") return [];
  if ((analysis.precisionShield?.trapVetoes ?? 0) >= 2) return [];
  if (analysis.reliabilityScore < 48) return [];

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
  const [blockedTraps, setBlockedTraps] = useState(0);
  const [legPreset, setLegPreset] = useState<LegPreset>("10plus");
  const [seed, setSeed] = useState(() => Date.now());
  const [msg, setMsg] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [settlementSources, setSettlementSources] = useState<ChallengeSettlementSources>({
    matches: [],
    multiSportEvents: [],
    historicalResults: [],
  });

  const persist = useCallback((next: ChallengeState) => {
    setState(next);
    if (typeof window !== "undefined") {
      // Um único push, já com debounce no App. Dois POSTs seguidos davam 409.
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    }
  }, []);

  const runSettlementWithSources = useCallback(
    (sources: ChallengeSettlementSources) => {
      if (typeof window === "undefined") return 0;
      const report = autoSettleChallengeEntries(window.localStorage, sources);
      if (report.settledCount > 0) {
        setHistory(loadChallengeHistory(window.localStorage));
        setState(report.state);
        setMsg(
          `Liquidação automática: ${report.settledCount} múltipla(s) (${report.won}G · ${report.lost}P${report.voidCount > 0 ? ` · ${report.voidCount}A` : ""}).`
        );
        window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      }
      return report.settledCount;
    },
    []
  );

  const collectCandidates = useCallback(async (forceRefresh = false) => {
    if (typeof window === "undefined") return [] as RawChallengeCandidate[];
    setLoading(true);
    setPoolInfo("A recolher jogos, filtrar armadilhas e liquidar pendentes…");
    const bestByMatchId = new Map<string, RawChallengeCandidate>();
    const scoreMatches = new Map<string, ChallengeScoreSourceMatch>();
    const scoreMultiSport = new Map<string, ChallengeScoreSourceMultiSport>();
    let skippedByPrecision = 0;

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

    const scanDay = async (offset: number, collectOnlyScores = false): Promise<"ok" | "unavailable"> => {
      let footballStatus: "ok" | "unavailable" = "ok";
      // 1) Futebol — mercados (1, 2, 1X, X2) com probabilidade/consenso ≥90% + escudo anti-armadilha
      try {
        const board = await loadBoard(offset, forceRefresh && offset === dateOffset);
        if (board.feedStatus === "unavailable" && board.matches.length === 0) {
          footballStatus = "unavailable";
        }
        const allBoardMatches: MatchView[] = board?.matches ?? [];
        for (const m of allBoardMatches) {
          scoreMatches.set(m.id, {
            id: m.id,
            home: m.home,
            away: m.away,
            kickoff: m.kickoff,
            phase: m.phase,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
          });
        }

        if (!collectOnlyScores) {
          const matches = allBoardMatches.filter((m) => m.phase === "pre");
          const contexts: Record<string, MatchAgentContext | null> = {};
          const blockedMatchIds = new Set<string>();
          const reportsByMatchId = new Map<string, ReturnType<typeof runAgentsForBoard>[number]>();

          try {
            const sample = matches.filter((m) => m.odds).slice(0, 12);
            for (let idx = 0; idx < sample.length; idx += 4) {
              const chunk = sample.slice(idx, idx + 4);
              await Promise.all(
                chunk.map(async (m) => {
                  try {
                    contexts[m.id] = await loadMatchAgentContext(m.leagueId, m.id);
                  } catch {
                    contexts[m.id] = null;
                  }
                })
              );
            }

            const learningState = loadAgentLearningState(window.localStorage);
            const reports = runAgentsForBoard(matches, contexts, undefined, {
              learningState,
            });
            for (const r of reports) {
              reportsByMatchId.set(r.matchId, r);
              const isPrecisionBlocked =
                r.precisionMeta?.tier === "Bloqueado" ||
                (r.precisionMeta?.trapVetoes ?? 0) >= 2 ||
                r.reliabilityScore < 55;
              if (isPrecisionBlocked) {
                blockedMatchIds.add(r.matchId);
                skippedByPrecision++;
              }
            }
          } catch {
            /* agentes opcionais */
          }

          for (const m of matches) {
            if (blockedMatchIds.has(m.id)) continue;
            for (const c of footballCandidatesFromMatch(m)) upsertMatchCandidate(c);
          }

          // Refinar com consenso de agentes (quando ≥90% e sem bloqueio anti-armadilha)
          for (const r of reportsByMatchId.values()) {
            if (blockedMatchIds.has(r.matchId)) continue;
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

            const modelSideProb =
              outcome === "1"
                ? m.modelRaw.home
                : outcome === "2"
                  ? m.modelRaw.away
                  : m.modelRaw.draw;
            const fairMarketProb = m.consensus?.fairMarket
              ? outcome === "1"
                ? m.consensus.fairMarket.home
                : outcome === "2"
                  ? m.consensus.fairMarket.away
                  : m.consensus.fairMarket.draw
              : null;
            const calibratedProb =
              fairMarketProb !== null
                ? fairMarketProb
                : Math.min(0.98, Math.max(0.05, modelSideProb > 0 ? modelSideProb : consensus));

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
              probability: calibratedProb,
              kickoff: m.kickoff,
            });

            // Explorar também mercados multi-mercado (DNB, Handicaps AH, Dupla hipótese, Golos, BTTS) validados por estudo e estatística dos agentes
            for (const opp of r.preMatchStudy?.topOpportunities ?? []) {
              const settleable =
                /^(?:1X|X2|12|Over 1,5|Over 2,5|Under 3,5|BTTS\s*[—-]\s*(?:Sim|N[ãa]o)|Casa over [01],5|Fora over [01],5|Casa sem sofrer|Fora sem sofrer|Casa \+1 \(incl\. empate\)|Fora \+1 \(incl\. empate\)|Casa 0\.0 \(DNB\)|Fora 0\.0 \(DNB\)|(?:Casa|Fora)\s*[+-]\d+(?:[.,]\d+)?\s*\(AH\))$/i.test(
                  opp.market.trim()
                );
              if (!settleable) continue;
              if (opp.probability < 0.86) continue;
              if (
                opp.supportingAgentHitRate !== null &&
                opp.supportingAgentHitRate !== undefined &&
                opp.supportingAgentHitRate < 0.56
              ) {
                continue;
              }
              const oppOdd = opp.bookOdds ?? opp.fairOdds;
              if (!oppOdd || !Number.isFinite(oppOdd) || oppOdd < 1.03) continue;
              const oppConsensus = Math.max(consensus, opp.probability);
              if (oppConsensus < MIN_CONSENSUS) continue;
              upsertMatchCandidate({
                id: `fb:${m.id}:study:${opp.id}`,
                sport: "football",
                matchId: m.id,
                match: `${m.home} vs ${m.away}`,
                league: m.league,
                market: opp.market,
                selection: opp.selection,
                odds: oppOdd,
                consensusPct: oppConsensus,
                probability: opp.probability,
                kickoff: m.kickoff,
              });
            }
          }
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
          scoreMultiSport.set(`${ev.sport}:${ev.id}`, {
            id: String(ev.id),
            sport: ev.sport,
            home: ev.home,
            away: ev.away,
            start: ev.start,
            phase: ev.phase,
            homeScore: ev.homeScore,
            awayScore: ev.awayScore,
          });
          if (!collectOnlyScores) {
            if (
              ev.phase === "pre" &&
              ev.analysis &&
              (ev.analysis.precisionShield?.tier === "Retido" ||
                (ev.analysis.precisionShield?.trapVetoes ?? 0) >= 2)
            ) {
              skippedByPrecision++;
            }
            for (const c of multiSportCandidatesFromEvent(ev)) upsertMatchCandidate(c);
          }
        }
      } catch {
        /* multi-sport opcional */
      }
      return footballStatus;
    };

    try {
      const openEntries = loadChallengeHistory(window.localStorage).filter(
        (h) => h.status === "accepted"
      );
      const visitedOffsets = new Set<number>();
      const pastScoreOffsets = new Set<number>();
      const futureScoreOffsets = new Set<number>();
      if (openEntries.length > 0) {
        pastScoreOffsets.add(dateOffset - 1);
        const nowDayMs = new Date().setHours(0, 0, 0, 0);
        for (const entry of openEntries) {
          for (const leg of entry.proposal.legs) {
            if (!leg.kickoff) continue;
            const kMs = Date.parse(leg.kickoff);
            if (!Number.isFinite(kMs)) continue;
            const legDayMs = new Date(kMs).setHours(0, 0, 0, 0);
            const diffDays = Math.round((legDayMs - nowDayMs) / 86_400_000);
            if (diffDays < dateOffset && diffDays >= -6) {
              pastScoreOffsets.add(diffDays);
            } else if (diffDays >= dateOffset && diffDays <= 3) {
              futureScoreOffsets.add(diffDays);
            }
          }
        }
      }
      for (const settleOffset of pastScoreOffsets) {
        if (isEspnRateLimited()) break;
        await scanDay(settleOffset, true);
        visitedOffsets.add(settleOffset);
      }

      const daysToScan = [dateOffset, dateOffset + 1, dateOffset + 2, dateOffset + 3];
      let scannedDays = 0;
      for (const offset of daysToScan) {
        if (isEspnRateLimited()) break;
        if (scannedDays > 0) {
          await new Promise((resolve) => window.setTimeout(resolve, 150));
        }
        const status = await scanDay(offset, false);
        visitedOffsets.add(offset);
        scannedDays++;
        const currentCount = filterHighConsensus([...bestByMatchId.values()], MIN_CONSENSUS).length;
        if (currentCount >= 22 || status === "unavailable") break;
      }

      for (const settleOffset of futureScoreOffsets) {
        if (!visitedOffsets.has(settleOffset) && !isEspnRateLimited()) {
          await scanDay(settleOffset, true);
          visitedOffsets.add(settleOffset);
        }
      }

      let historicalResults: ChallengeSettlementSources["historicalResults"] = [];
      try {
        historicalResults = loadHistoricalResults(window.localStorage).map((hr) => ({
          home: hr.home,
          away: hr.away,
          kickoff: hr.kickoff,
          homeGoals: hr.homeGoals,
          awayGoals: hr.awayGoals,
        }));
      } catch {
        historicalResults = [];
      }

      const nextSources: ChallengeSettlementSources = {
        matches: [...scoreMatches.values()],
        multiSportEvents: [...scoreMultiSport.values()],
        historicalResults,
      };
      setSettlementSources(nextSources);
      runSettlementWithSources(nextSources);

      const filtered = filterHighConsensus([...bestByMatchId.values()], MIN_CONSENSUS);
      setCandidates(filtered);
      setBlockedTraps(skippedByPrecision);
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
  }, [dateOffset, runSettlementWithSources]);

  const seedRef = useRef(seed);
  seedRef.current = seed;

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
      const nextSeed = forceNewSeed ? Date.now() : seedRef.current;
      if (forceNewSeed) {
        seedRef.current = nextSeed;
        setSeed(nextSeed);
      }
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

  const autoUpgradedProposalKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!state.active || loading || candidates.length < MIN_CHALLENGE_LEGS) return;
    const cur = state.currentProposal;
    if (cur && (cur.legs.length < MIN_CHALLENGE_LEGS || cur.minConsensus < MIN_CONSENSUS)) {
      const upgradeKey = `${cur.id}:${candidates.length}`;
      if (autoUpgradedProposalKeysRef.current.has(upgradeKey)) return;
      autoUpgradedProposalKeysRef.current.add(upgradeKey);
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
  const fairStats = useMemo(
    () => (proposal ? evaluateProposalFairStats(proposal) : null),
    [proposal]
  );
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
    <div className="stack-lg">
      <header className="panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">
              Escudo Anti-Armadilha · Múltiplas ≥{MIN_CHALLENGE_LEGS} equipas · Consenso ≥ {pctLabel(MIN_CONSENSUS)}
            </span>
            <h2>
              <Rocket size={20} className="inline-icon" /> Desafio 1 → 1 milhão
            </h2>
            <p>
              Combina apenas seleções independentes de futebol e multidesporto acima de {pctLabel(MIN_CONSENSUS)} com filtragem meta-quórum, Kelly calibrado e liquidação automática.
            </p>
          </div>
          {acceptedOpen.length > 0 && (
            <div className="toolbar-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void collectCandidates()}
                disabled={loading}
              >
                <ShieldCheck size={14} /> Liquidar autom.
              </button>
            </div>
          )}
        </div>

        <div className="kpi-grid mt-md">
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Banca</span>
              <Flame size={16} />
            </div>
            <strong className="mono-num">{formatUnits(state.bankUnits)} u.</strong>
            <small className="mono-num">Pico {formatUnits(state.peakUnits)} u.</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Progresso</span>
              <Target size={16} />
            </div>
            <strong className="mono-num">{progress.toFixed(2)}%</strong>
            <small className="mono-num">Meta {formatUnits(state.target)} u.</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Passo</span>
              <Trophy size={16} />
            </div>
            <strong className="mono-num">#{state.step}</strong>
            <small>{state.active ? "Ativo" : "Inativo"}</small>
          </div>
          <div className="kpi-card">
            <div className="kpi-head">
              <span>Pool ≥{pctLabel(MIN_CONSENSUS)}</span>
              <Shuffle size={16} />
            </div>
            <strong className="mono-num">{loading ? "…" : candidates.length}</strong>
            <small>{poolInfo || "—"}</small>
          </div>
        </div>

        <progress
          className="challenge-progress"
          value={progress}
          max={100}
          aria-label="Progresso até 1 milhão"
        />

        <div className="challenge-controls">
          {!state.active ? (
            <button type="button" className="primary-btn" onClick={onStart} disabled={loading}>
              <Rocket size={15} /> Iniciar desafio (1 u.)
            </button>
          ) : (
            <>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void generateProposal(true)}
                disabled={loading}
              >
                <RefreshCw size={15} /> Regenerar proposta
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void collectCandidates(true)}
                disabled={loading}
              >
                Atualizar pool
              </button>
            </>
          )}

          <label className="challenge-select-wrap">
            <span>Equipas</span>
            <select
              value={legPreset}
              onChange={(e) => {
                const nextPreset = e.target.value as LegPreset;
                setLegPreset(nextPreset);
                if (state.active) {
                  void generateProposal(true, nextPreset);
                }
              }}
              aria-label="Número de equipas na múltipla"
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

          <label className="challenge-select-wrap">
            <span>Modo</span>
            <select
              value={state.stakeMode}
              onChange={(e) => onModeChange(e.target.value as StakeMode)}
              aria-label="Modo de stake"
            >
              <option value="kelly">Quarter Kelly</option>
              <option value="allin">All-in progressivo</option>
            </select>
          </label>

          {confirmReset ? (
            <>
              <button type="button" className="danger-btn" onClick={onReset}>
                Confirmar reinício
              </button>
              <button type="button" className="ghost-btn" onClick={() => setConfirmReset(false)}>
                Cancelar
              </button>
            </>
          ) : (
            <button type="button" className="ghost-btn" onClick={() => setConfirmReset(true)}>
              Reiniciar
            </button>
          )}
        </div>

        {(msg || state.lastMessage) && (
          <div className="notice-box mt-md" role="status">
            <ShieldCheck size={16} />
            <span>{msg || state.lastMessage}</span>
          </div>
        )}

        {(Object.keys(bySport).length > 0 || blockedTraps > 0) && (
          <div className="challenge-meta-strip mono-num">
            {Object.keys(bySport).length > 0 && (
              <span>
                Por desporto:{" "}
                {Object.entries(bySport)
                  .map(([s, n]) => `${SPORT_LABEL[s] ?? s}: ${n}`)
                  .join(" · ")}
              </span>
            )}
            {blockedTraps > 0 && (
              <span>
                · {blockedTraps} armadilha(s) bloqueada(s) pelos guardiões
              </span>
            )}
          </div>
        )}
      </header>

      {loading && (
        <section className="panel">
          <p className="muted-inline">A carregar jogos, filtrar riscos e calcular consensos…</p>
        </section>
      )}

      {proposal && (
        <section className="panel stack-md">
          <div className="panel-head">
            <div>
              <span className="eyebrow">
                {proposal.kind === "multipla" ? "Múltipla" : "Simples"} · {proposal.legs.length} equipas · Mínimo {pctLabel(proposal.minConsensus)}
              </span>
              <h3>Proposta ativa do desafio</h3>
              <p>{proposal.rationale}</p>
            </div>
            {fairStats && (
              <div className="challenge-meta-strip mono-num">
                <span>Prob. conjunta {(fairStats.jointProbability * 100).toFixed(1)}%</span>
                {fairStats.fairCombinedOdds !== null && (
                  <span>· Odd justa @{fairStats.fairCombinedOdds.toFixed(2)}</span>
                )}
                {fairStats.expectedValue !== null && (
                  <span className={fairStats.expectedValue >= 0 ? "text-positive" : "text-warning"}>
                    · EV {fairStats.expectedValue >= 0 ? "+" : ""}
                    {(fairStats.expectedValue * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="num-col">#</th>
                  <th>Desporto</th>
                  <th>Jogo</th>
                  <th>Seleção</th>
                  <th className="num-col">Odd</th>
                  <th className="num-col">Consenso</th>
                </tr>
              </thead>
              <tbody>
                {proposal.legs.map((leg, idx) => (
                  <tr key={leg.id}>
                    <td className="mono-num num-col">{idx + 1}</td>
                    <td>{SPORT_LABEL[leg.sport] ?? leg.sport}</td>
                    <td>
                      <strong>{leg.match}</strong>
                      <small>{leg.league}</small>
                    </td>
                    <td>
                      <strong>{leg.selection}</strong>
                      <small>{leg.market}</small>
                    </td>
                    <td className="mono-num num-col">{leg.odds.toFixed(2)}</td>
                    <td className="mono-num num-col">{pctLabel(leg.consensusPct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="challenge-proposal-summary">
            <div className="challenge-proposal-nums mono-num">
              <strong className="challenge-combined-odds">
                Odd combinada: {proposal.combinedOdds.toFixed(2)}
              </strong>
              {previewStake !== null && (
                <span className="muted-inline">
                  Stake sugerida: <b>{formatUnits(previewStake)} u.</b> ({state.stakeMode}
                  {proposal.kellyQuarter != null
                    ? ` · Kelly¼ ${(proposal.kellyQuarter * 100).toFixed(2)}%`
                    : ""}
                  )
                </span>
              )}
            </div>

            {state.active && (
              <div className="toolbar-actions">
                <button type="button" className="primary-btn" onClick={onAccept}>
                  <Check size={15} /> Aceitar (entrar)
                </button>
                <button type="button" className="danger-btn" onClick={onReject}>
                  <X size={15} /> Não aceito
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => void generateProposal(true)}
                >
                  <Shuffle size={15} /> Outra
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {!proposal && state.active && !loading && (
        <section className="panel">
          <div className="empty-box">
            Sem proposta ativa. Usa <strong>Regenerar proposta</strong> ou{" "}
            <strong>Atualizar pool</strong>.
          </div>
        </section>
      )}

      {acceptedOpen.length > 0 && (
        <section className="panel stack-md">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Acompanhamento em tempo real</span>
              <h3>Entradas abertas ({acceptedOpen.length})</h3>
            </div>
          </div>
          <ul className="challenge-open-list">
            {acceptedOpen.map((e) => {
              const prog = summarizeOpenEntryProgress(e, settlementSources);
              return (
                <li key={e.id} className="challenge-open-item">
                  <div className="challenge-open-main">
                    <strong className="mono-num">
                      {e.proposal.kind} ({e.proposal.legs.length} equipas) @ {e.proposal.combinedOdds.toFixed(2)}
                      {" · "}
                      <span className={prog.lost > 0 ? "text-danger" : prog.won > 0 ? "text-positive" : undefined}>
                        {prog.won}/{e.proposal.legs.length} ganhas · {prog.pending} pendentes
                        {prog.voidCount > 0 ? ` · ${prog.voidCount} anul.` : ""}
                      </span>
                    </strong>
                    <div className="challenge-open-legs">
                      {e.proposal.legs
                        .map((l, idx) => {
                          const st = prog.legStatuses[idx];
                          const mark = st === "won" ? " [✓]" : st === "lost" ? " [✗]" : st === "void" ? " [—]" : "";
                          return `${l.selection} (${l.match})${mark}`;
                        })
                        .join(" · ")}
                    </div>
                    <small className="challenge-open-meta mono-num">
                      Stake {formatUnits(e.stakeUnits)} u. · {e.stakeMode ?? "—"} ·{" "}
                      {new Date(e.decidedAt).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon" })}
                    </small>
                  </div>
                  <div className="toolbar-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={() => onSettle(e.id, "won")}
                    >
                      Ganhou
                    </button>
                    <button
                      type="button"
                      className="danger-btn"
                      onClick={() => onSettle(e.id, "lost")}
                    >
                      Perdeu
                    </button>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => onSettle(e.id, "void")}
                    >
                      Anular
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="panel stack-md">
        <div className="panel-head">
          <div>
            <span className="eyebrow">Registo auditável</span>
            <h3>Histórico do desafio</h3>
          </div>
        </div>
        {history.length === 0 ? (
          <div className="empty-box">Ainda sem decisões registadas no desafio.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Tipo</th>
                  <th className="num-col">Odd</th>
                  <th className="num-col">Stake</th>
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
                      <td className="mono-num">
                        {new Date(e.decidedAt).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon" })}
                      </td>
                      <td>
                        {e.proposal.kind} ({e.proposal.legs.length})
                      </td>
                      <td className="mono-num num-col">{e.proposal.combinedOdds.toFixed(2)}</td>
                      <td className="mono-num num-col">{formatUnits(e.stakeUnits)}</td>
                      <td>
                        <span className={`challenge-status-text is-${e.status}`}>
                          {ENTRY_STATUS_LABEL[e.status]}
                        </span>
                      </td>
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
