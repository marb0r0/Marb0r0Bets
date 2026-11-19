import { useEffect, useRef, useState } from "react";
import { LayoutDashboard, RefreshCw, Target, Wallet } from "lucide-react";
import {
  loadBoard,
  type Board,
  type MatchView,
} from "./lib/football";
import {
  isValidForecastDistribution,
} from "./lib/calibration";
import {
  loadMatchAgentContext,
  type MatchAgentContext,
} from "./lib/agent-engine";
import BetPerformance from "./components/BetPerformance";
import DecisionScannerConnected from "./components/DecisionScannerConnected";
import type { ForecastRecord, Page } from "./types";

const FORECAST_KEY = "marb0ro-bets:forecast-ledger:v1";

function readForecasts(): ForecastRecord[] {
  try {
    const raw = localStorage.getItem(FORECAST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is ForecastRecord =>
            Boolean(
              x &&
                typeof x.id === "string" &&
                typeof x.match === "string" &&
                typeof x.kickoff === "string" &&
                isValidForecastDistribution([x.home, x.draw, x.away])
            )
        )
      : [];
  } catch {
    return [];
  }
}

type SimplePage = "Scanner" | "Apostas";

export default function App() {
  const [page, setPage] = useState<SimplePage>("Scanner");
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [agentContexts, setAgentContexts] = useState<
    Record<string, MatchAgentContext | null>
  >({});
  const [forecastRecords] = useState<ForecastRecord[]>(() =>
    typeof window === "undefined" ? [] : readForecasts()
  );
  const enrichedRef = useRef<Set<string>>(new Set());

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await loadBoard(0, true);
      setBoard(data);
    } catch {
      setError("Não foi possível contactar a ESPN neste momento.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 45_000);
    return () => window.clearInterval(t);
  }, []);

  const matches: MatchView[] = board?.matches ?? [];

  // Enriquece top 8 pré-live com contexto de agentes (ESPN summary)
  useEffect(() => {
    const pre = matches
      .filter((m) => m.phase === "pre")
      .sort(
        (a, b) =>
          (b.odds ? 2 : 0) +
          (b.modelSource === "historical-strength" ? 1 : 0) -
          ((a.odds ? 2 : 0) + (a.modelSource === "historical-strength" ? 1 : 0))
      )
      .slice(0, 8)
      .filter((m) => !enrichedRef.current.has(m.id));
    if (!pre.length) return;
    for (const m of pre) enrichedRef.current.add(m.id);
    void Promise.all(
      pre.map(
        async (m) =>
          [m.id, await loadMatchAgentContext(m.leagueId, m.id)] as const
      )
    ).then((results) => {
      setAgentContexts((prev) => {
        const next = { ...prev };
        for (const [id, ctx] of results) next[id] = ctx;
        return next;
      });
    });
  }, [matches]);

  return (
    <div className="app-shell" style={{ maxWidth: 1100, margin: "0 auto", padding: 16 }}>
      <header style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <strong style={{ fontSize: 18 }}>Marb0r0Bets · Tipster</strong>
        <button type="button" className={page === "Scanner" ? "primary-btn" : "secondary-btn"} onClick={() => setPage("Scanner")}>
          <Target size={14} /> Scanner
        </button>
        <button type="button" className={page === "Apostas" ? "primary-btn" : "secondary-btn"} onClick={() => setPage("Apostas")}>
          <Wallet size={14} /> Apostas
        </button>
        <button type="button" className="secondary-btn" onClick={() => void refresh()} disabled={loading}>
          <RefreshCw size={14} /> Atualizar
        </button>
        <span className="status-text">
          {loading ? "A carregar…" : `${matches.length} jogos`}
          {Object.keys(agentContexts).length
            ? ` · ${Object.keys(agentContexts).length} contextos agente`
            : ""}
        </span>
      </header>

      {error && (
        <div className="notice-box error" role="alert">
          {error}
        </div>
      )}

      {page === "Scanner" && (
        <DecisionScannerConnected
          matches={matches}
          records={forecastRecords}
          board={board}
          agentContexts={agentContexts}
        />
      )}

      {page === "Apostas" && <BetPerformance />}

      <footer style={{ marginTop: 24, opacity: 0.7, fontSize: 12 }}>
        <LayoutDashboard size={12} /> Shell tipster com consenso de agentes ligado ao scanner.
        A UI completa multi-página pode ser reintegrada a partir de main.
      </footer>
    </div>
  );
}
