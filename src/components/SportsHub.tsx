import { useEffect, useState } from "react";
import { Database, RefreshCw } from "lucide-react";
import {
  loadMultiSportBoard,
  MULTI_SPORT_FEED_COVERAGE,
  type MultiSportBoard,
  type MultiSportEvent,
} from "../lib/multi-sport";

export default function SportsHub({ dateOffset }: { dateOffset: number }) {
  const [board, setBoard] = useState<MultiSportBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<
    "all" | "basketball" | "tennis" | "handball" | "futsal" | "cs2"
  >("all");

  const refresh = async (force = false) => {
    force ? setRefreshing(true) : setLoading(true);
    try {
      setBoard(await loadMultiSportBoard(dateOffset, force));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(true), 60000);
    return () => window.clearInterval(timer);
  }, [dateOffset]);

  const allEvents = board?.events ?? [];
  const events = allEvents.filter((event) => filter === "all" || event.sport === filter);

  const labelDate = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString("pt-PT", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "Hora por confirmar";
  };

  const statusText =
    board?.status === "available"
      ? "Feeds ativos"
      : board?.status === "partial"
        ? "Feed parcial"
        : board?.status === "empty"
          ? "Sem eventos"
          : "Sem ligação";

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Calendário multidesportivo</span>
          <h2>Outras modalidades</h2>
          <p>
            Basquetebol, ténis, andebol, futsal e CS2 a partir de fontes gratuitas. Sem odds ou previsões inferidas.
          </p>
        </div>
        <div className="toolbar-actions">
          <span className="status-text">
            {loading ? "A carregar…" : statusText}
            {board
              ? ` · ${new Date(board.generatedAt).toLocaleTimeString("pt-PT", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
              : ""}
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void refresh(true)}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? "spin" : ""} />
            {refreshing ? "A atualizar…" : "Atualizar"}
          </button>
        </div>
      </div>

      <div className="segmented-tabs" role="tablist" aria-label="Filtrar modalidade">
        {(
          [
            { id: "all", label: "Todas" },
            { id: "basketball", label: "Basquetebol" },
            { id: "tennis", label: "Ténis" },
            { id: "handball", label: "Andebol" },
            { id: "futsal", label: "Futsal" },
            { id: "cs2", label: "CS2" },
          ] as const
        ).map((item) => {
          const count =
            item.id === "all"
              ? allEvents.length
              : allEvents.filter((e) => e.sport === item.id).length;
          return (
            <button
              type="button"
              key={item.id}
              role="tab"
              aria-selected={filter === item.id}
              className={filter === item.id ? "seg-tab active" : "seg-tab"}
              onClick={() => setFilter(item.id)}
            >
              {item.label} <span className="tab-num">{count}</span>
            </button>
          );
        })}
      </div>

      {loading && !board ? (
        <div className="empty-box">A consultar os calendários gratuitos…</div>
      ) : events.length === 0 ? (
        <div className="empty-box">
          {board?.failedCompetitions.some((x) => x.includes("chave gratuita")) &&
          ["all", "handball", "futsal", "cs2"].includes(filter)
            ? "Algumas modalidades requerem configuração opcional das variáveis SPORTS_API_KEY ou GGSCORE_API_KEY no servidor."
            : "Não existem eventos devolvidos para esta seleção e data."}
        </div>
      ) : (
        <div className="multisport-grid">
          {events.map((event) => (
            <MultiSportCard key={event.id} event={event} labelDate={labelDate} />
          ))}
        </div>
      )}

      {board && board.failedCompetitions.length > 0 && (
        <div className="notice-box">
          <Database size={16} />
          <span>
            Fontes sem resposta ou por configurar: {board.failedCompetitions.join(" · ")}. Os restantes calendários continuam ativos.
          </span>
        </div>
      )}

      <div className="coverage-section">
        <h3>Cobertura e limites das fontes gratuitas</h3>
        <div className="coverage-grid">
          {MULTI_SPORT_FEED_COVERAGE.map((item) => (
            <div className="clean-card" key={item.sport}>
              <div className="clean-card-head">
                <strong>{item.sport}</strong>
                <span
                  className={
                    item.status === "Ligado" ? "text-positive" : "text-warning"
                  }
                >
                  {item.status}
                </span>
              </div>
              <p className="muted-inline">{item.competitions.join(" · ")}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MultiSportCard({
  event,
  labelDate,
}: {
  event: MultiSportEvent;
  labelDate: (value: string) => string;
}) {
  const live = event.phase === "in";
  const finished = event.phase === "post";
  return (
    <article
      className={
        live
          ? "clean-card is-live"
          : finished
            ? "clean-card is-finished"
            : "clean-card"
      }
    >
      <div className="clean-card-head">
        <span className="muted-inline">
          {event.competition} · {labelDate(event.start)}
        </span>
        <span className={`state-text state-${event.phase}`}>
          {live ? "Em direto" : finished ? "Terminado" : event.detail || "Agendado"}
        </span>
      </div>
      <div className="multisport-scores">
        <div>
          <span>{event.home}</span>
          <strong className="mono-num">{event.homeScore ?? "—"}</strong>
        </div>
        <div>
          <span>{event.away}</span>
          <strong className="mono-num">{event.awayScore ?? "—"}</strong>
        </div>
      </div>
    </article>
  );
}
