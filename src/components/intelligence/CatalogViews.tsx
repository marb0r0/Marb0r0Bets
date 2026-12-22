import { useMemo, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { AGENT_PHASES, AGENT_REGISTRY, RUNTIME_AGENT_COUNT, RUNTIME_LIVE_COUNT, RUNTIME_PREGAME_COUNT } from "../../lib/agents";
import { INNOVATION_PILLARS, PROGNOSTIC_INNOVATIONS } from "../../lib/innovations";

export function AgentCatalogView({
  matchesCount,
  liveCount,
  opportunitiesCount,
  statusLabel,
}: {
  matchesCount: number;
  liveCount: number;
  opportunitiesCount: number;
  statusLabel: string;
}) {
  const [selectedPhase, setSelectedPhase] = useState("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(
    () =>
      AGENT_REGISTRY.filter(
        (agent) =>
          (selectedPhase === "all" || agent.phase === selectedPhase) &&
          (agent.name + " " + agent.family + " " + agent.responsibility)
            .toLowerCase()
            .includes(search.toLowerCase())
      ),
    [selectedPhase, search]
  );

  return (
    <div className="stack-lg">
      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Catálogo completo dos {AGENT_REGISTRY.length} especialistas organizados em {AGENT_PHASES.length} fases, com {RUNTIME_AGENT_COUNT} agentes autónomos em execução condicional ({RUNTIME_PREGAME_COUNT} pré-jogo + {RUNTIME_LIVE_COUNT} em direto). Apenas os módulos com dados reais disponíveis na ESPN executam cálculo ({matchesCount} jogos no feed · {liveCount} em direto · {opportunitiesCount} sinais · {statusLabel}).
        </span>
      </div>

      <div className="filter-bar">
        <div className="segmented-tabs">
          <button
            type="button"
            className={selectedPhase === "all" ? "seg-tab active" : "seg-tab"}
            onClick={() => setSelectedPhase("all")}
          >
            Todas <span className="tab-num">{AGENT_REGISTRY.length}</span>
          </button>
          {AGENT_PHASES.map((phase) => (
            <button
              type="button"
              key={phase.id}
              className={selectedPhase === phase.id ? "seg-tab active" : "seg-tab"}
              onClick={() => setSelectedPhase(phase.id)}
            >
              {phase.name}
            </button>
          ))}
        </div>

        <div className="inline-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Procurar especialista (ex.: xG, odds)…"
            aria-label="Procurar especialista"
          />
        </div>
      </div>

      {AGENT_PHASES.filter(
        (phase) => selectedPhase === "all" || phase.id === selectedPhase
      ).map((phase) => {
        const group = filtered.filter((agent) => agent.phase === phase.id);
        if (!group.length) return null;
        return (
          <div key={phase.id} className="stack-md">
            <div className="subpanel-head">
              <div>
                <h3>
                  {phase.name} — {phase.supervisor}
                </h3>
                <p>{phase.description}</p>
              </div>
              <span className="status-text">{group.length} especialistas</span>
            </div>
            <div className="catalog-grid">
              {group.map((agent) => (
                <article className="clean-card" key={agent.id}>
                  <div className="clean-card-head">
                    <strong>{agent.name}</strong>
                    <span className="muted-inline">{agent.family}</span>
                  </div>
                  <p className="card-body-text">{agent.responsibility}</p>
                  <small className="muted-inline">
                    {agent.method} · Requer: {agent.requires.join(", ")}
                  </small>
                </article>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function InnovationsRoadmapView() {
  const [pillar, setPillar] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "Implementada" | "Em evolução">("all");
  const [search, setSearch] = useState("");

  const implementedCount = PROGNOSTIC_INNOVATIONS.filter(
    (item) => item.status === "Implementada"
  ).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return PROGNOSTIC_INNOVATIONS.filter(
      (item) =>
        (pillar === "all" || item.pillar === pillar) &&
        (statusFilter === "all" || item.status === statusFilter) &&
        (!q ||
          `${item.id} ${item.title} ${item.detail} ${item.pillar} ${item.phase}`
            .toLowerCase()
            .includes(q))
    );
  }, [pillar, statusFilter, search]);

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Ideias catalogadas</span>
          </div>
          <strong>{PROGNOSTIC_INNOVATIONS.length}</strong>
          <small>{INNOVATION_PILLARS.length} pilares técnicos de engenharia</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Já implementadas na app</span>
          </div>
          <strong className="text-positive">{implementedCount}</strong>
          <small>
            {Math.round((implementedCount / PROGNOSTIC_INNOVATIONS.length) * 100)}% do plano ativo no motor
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Em evolução / próximas fases</span>
          </div>
          <strong>{PROGNOSTIC_INNOVATIONS.length - implementedCount}</strong>
          <small>Sem promessas irreais ou dados inventados</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Visíveis no filtro</span>
          </div>
          <strong>{filtered.length}</strong>
          <small>Prontas para consulta e auditoria</small>
        </div>
      </div>

      <div className="filter-bar">
        <div className="filter-controls">
          <select
            value={pillar}
            onChange={(e) => setPillar(e.target.value)}
            aria-label="Filtrar por pilar de inovação"
          >
            <option value="all">Todos os pilares ({INNOVATION_PILLARS.length})</option>
            {INNOVATION_PILLARS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <div className="segmented-tabs" role="tablist" aria-label="Estado das ideias">
            {(["all", "Implementada", "Em evolução"] as const).map((st) => (
              <button
                type="button"
                key={st}
                role="tab"
                aria-selected={statusFilter === st}
                className={statusFilter === st ? "seg-tab active" : "seg-tab"}
                onClick={() => setStatusFilter(st)}
              >
                {st === "all" ? "Todas (100)" : st}
              </button>
            ))}
          </div>
        </div>

        <div className="inline-search">
          <Search size={15} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Procurar ideia (ex.: Kelly, xG, 11, CLV)…"
            aria-label="Procurar ideia de prognóstico"
          />
        </div>
      </div>

      <div className="innovations-grid">
        {filtered.map((item) => (
          <article
            key={item.id}
            className={
              item.status === "Implementada" ? "innovation-card is-done" : "innovation-card"
            }
          >
            <div className="innovation-card-head">
              <span className="innovation-num mono-num">
                #{String(item.id).padStart(3, "0")}
              </span>
              <span className="innovation-meta">{item.phase} · Impacto {item.impact}</span>
              <span
                className={
                  item.status === "Implementada"
                    ? "innovation-status is-done"
                    : "innovation-status is-next"
                }
              >
                {item.status}
              </span>
            </div>
            <strong>{item.title}</strong>
            <p className="card-body-text">{item.detail}</p>
            <small className="muted-inline">{item.pillar}</small>
          </article>
        ))}
      </div>
    </div>
  );
}
