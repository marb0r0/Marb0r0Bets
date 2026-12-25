import { isAdmin } from "../lib/role";
import { ClubRanking, SeasonOutlook } from "./SeasonOutlook";
import { useEffect, useMemo, useState } from "react";
import { Database, MapPin, ShieldCheck, Trophy, Users } from "lucide-react";
import { COMPETITIONS } from "../lib/football";
import { loadHistoricalResults, type StoredHistoricalResult } from "../lib/historical-ledger";
import {
  buildHistoricalPerformanceRankings,
  buildHistoricalTeamEvolution,
  buildHistoricalTeamTable,
} from "../lib/historical-team-stats";
import {
  fetchCompetitionStandings,
  fetchCompetitionTeams,
  fetchPlayerStatistics,
  fetchTeamSeasonStatistics,
  fetchTeamSquad,
  type CompetitionStanding,
  type CompetitionTeam,
  type PlayerStatistic,
  type SquadPlayer,
  type TeamSeasonMetric,
  standingColumns,
} from "../lib/team-data";
import { buildTeamScoutAiContext } from "../lib/ai-copilot";
import AICopilotCard from "./AICopilotCard";

/** As mensagens de rede do browser vêm em inglês e sem contexto. */
function feedErrorPt(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message) return fallback;
  return /failed to fetch|networkerror|load failed|aborted|timed? ?out/i.test(error.message)
    ? "A ESPN não respondeu. Tenta de novo dentro de momentos."
    : error.message;
}

type TeamTab = "standings" | "team" | "squad" | "ranking";

export default function TeamHub() {
  const [tab, setTab] = useState<TeamTab>("standings");
  const [leagueId, setLeagueId] = useState<string>("por.1");
  const [teams, setTeams] = useState<CompetitionTeam[]>([]);
  const [standings, setStandings] = useState<CompetitionStanding[]>([]);
  const [standingsSeason, setStandingsSeason] = useState<string | null>(null);
  const [loadingStandings, setLoadingStandings] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [squad, setSquad] = useState<SquadPlayer[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [playerStats, setPlayerStats] = useState<PlayerStatistic[]>([]);
  const [loadingPlayerStats, setLoadingPlayerStats] = useState(false);
  const [playerStatsMessage, setPlayerStatsMessage] = useState("");
  const [comparisonPlayerId, setComparisonPlayerId] = useState("");
  const [comparisonStats, setComparisonStats] = useState<PlayerStatistic[]>([]);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonMessage, setComparisonMessage] = useState("");
  const [teamSeasonMetrics, setTeamSeasonMetrics] = useState<TeamSeasonMetric[]>([]);
  const [teamSeasonSample, setTeamSeasonSample] = useState(0);
  const [teamSeasonLoading, setTeamSeasonLoading] = useState(false);
  const [teamSeasonMessage, setTeamSeasonMessage] = useState("");
  const [comparisonTeamId, setComparisonTeamId] = useState("");
  const [comparisonTeamMetrics, setComparisonTeamMetrics] = useState<TeamSeasonMetric[]>([]);
  const [comparisonTeamLoading, setComparisonTeamLoading] = useState(false);
  const [comparisonTeamMessage, setComparisonTeamMessage] = useState("");
  const [teamSeason, setTeamSeason] = useState(new Date().getUTCFullYear());
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [error, setError] = useState("");
  const [records, setRecords] = useState<StoredHistoricalResult[]>(() =>
    typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage)
  );
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncHistory = () => setRecords(loadHistoricalResults(window.localStorage));
    window.addEventListener("marb0ro:state-updated", syncHistory);
    window.addEventListener("marb0ro:hydrated", syncHistory);
    return () => {
      window.removeEventListener("marb0ro:state-updated", syncHistory);
      window.removeEventListener("marb0ro:hydrated", syncHistory);
    };
  }, []);

  const selectedLeague = COMPETITIONS.find((x) => x.id === leagueId);
  const selectedTeam =
    teams.find((x) => x.id === teamId) ??
    (() => {
      const row = standings.find((x) => x.teamId === teamId);
      return row
        ? {
            id: row.teamId,
            name: row.teamName,
            abbreviation: row.teamName,
            logo: row.logo,
            location: "",
          }
        : undefined;
    })();
  const selectedOfficialStanding = standings.find((x) => x.teamId === teamId);
  const standingCols = useMemo(
    () => standingColumns(standings),
    [standings]
  );
  const table = useMemo(() => buildHistoricalTeamTable(records, leagueId), [records, leagueId]);
  const performanceRankings = useMemo(
    () => buildHistoricalPerformanceRankings(records, leagueId, 3),
    [records, leagueId]
  );
  const teamEvolution = useMemo(
    () => (selectedTeam ? buildHistoricalTeamEvolution(records, leagueId, selectedTeam.name) : []),
    [records, leagueId, selectedTeam]
  );
  const teamStats = useMemo(
    () =>
      table.find(
        (x) =>
          x.team.trim().toLocaleLowerCase() === selectedTeam?.name.trim().toLocaleLowerCase()
      ) ?? null,
    [table, selectedTeam]
  );

  useEffect(() => {
    let active = true;
    setLoadingTeams(true);
    setError("");
    setTeams([]);
    setTeamId("");
    setSquad([]);
    setSelectedPlayerId("");
    setPlayerStats([]);
    setComparisonPlayerId("");
    setComparisonStats([]);
    setComparisonTeamId("");
    setComparisonTeamMetrics([]);

    fetchCompetitionTeams(leagueId)
      .then((result) => {
        if (!active) return;
        setTeams(result.items);
        if (result.warning) setError(result.warning);
      })
      .catch((e) => {
        if (active)
          setError(
            feedErrorPt(e, "Não foi possível carregar as equipas.")
          );
      })
      .finally(() => {
        if (active) setLoadingTeams(false);
      });

    setLoadingStandings(true);
    setStandings([]);
    setStandingsSeason(null);
    fetchCompetitionStandings(leagueId)
      .then((result) => {
        if (!active) return;
        setStandings(result.items);
        setStandingsSeason(result.season);
        if (result.warning) setError((current) => current || result.warning || "");
      })
      .catch((e) => {
        if (active)
          setError(
            (current) =>
              current ||
              (feedErrorPt(e, "Não foi possível carregar a classificação oficial."))
          );
      })
      .finally(() => {
        if (active) setLoadingStandings(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId]);

  useEffect(() => {
    let active = true;
    if (!teamId) {
      setSquad([]);
      return () => {
        active = false;
      };
    }
    setLoadingSquad(true);
    setSquad([]);
    setSelectedPlayerId("");
    setComparisonPlayerId("");
    setComparisonStats([]);
    setComparisonTeamId("");
    setComparisonTeamMetrics([]);
    fetchTeamSquad(leagueId, teamId)
      .then((result) => {
        if (active) {
          setSquad(result.items);
          if (result.warning) setError(result.warning);
        }
      })
      .catch((e) => {
        if (active)
          setError(
            feedErrorPt(e, "Não foi possível carregar o plantel.")
          );
      })
      .finally(() => {
        if (active) setLoadingSquad(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, teamId]);

  useEffect(() => {
    let active = true;
    if (!teamId) {
      setTeamSeasonMetrics([]);
      setTeamSeasonSample(0);
      setTeamSeasonMessage("");
      return () => {
        active = false;
      };
    }
    setTeamSeasonLoading(true);
    setTeamSeasonMetrics([]);
    setTeamSeasonMessage("");
    fetchTeamSeasonStatistics(leagueId, teamId, teamSeason, 10)
      .then((result) => {
        if (active) {
          setTeamSeasonMetrics(result.items);
          setTeamSeasonSample(result.matchesSampled);
          setTeamSeasonMessage(result.warning ?? "");
        }
      })
      .catch((e) => {
        if (active)
          setTeamSeasonMessage(
            feedErrorPt(e, "Não foi possível carregar as estatísticas avançadas.")
          );
      })
      .finally(() => {
        if (active) setTeamSeasonLoading(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, teamId, teamSeason]);

  useEffect(() => {
    let active = true;
    if (!comparisonTeamId || comparisonTeamId === teamId) {
      setComparisonTeamMetrics([]);
      setComparisonTeamMessage("");
      return () => {
        active = false;
      };
    }
    setComparisonTeamLoading(true);
    setComparisonTeamMetrics([]);
    setComparisonTeamMessage("");
    fetchTeamSeasonStatistics(leagueId, comparisonTeamId, teamSeason, 10)
      .then((result) => {
        if (active) {
          setComparisonTeamMetrics(result.items);
          setComparisonTeamMessage(result.warning ?? "");
        }
      })
      .catch((e) => {
        if (active)
          setComparisonTeamMessage(
            feedErrorPt(e, "Não foi possível carregar as estatísticas da segunda equipa.")
          );
      })
      .finally(() => {
        if (active) setComparisonTeamLoading(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, comparisonTeamId, teamSeason, teamId]);

  useEffect(() => {
    let active = true;
    if (!selectedPlayerId) {
      setPlayerStats([]);
      setPlayerStatsMessage("");
      return () => {
        active = false;
      };
    }
    setLoadingPlayerStats(true);
    setPlayerStats([]);
    setPlayerStatsMessage("");
    fetchPlayerStatistics(leagueId, selectedPlayerId)
      .then((result) => {
        if (active) {
          setPlayerStats(result.items);
          setPlayerStatsMessage(result.warning ?? "");
        }
      })
      .catch((e) => {
        if (active)
          setPlayerStatsMessage(
            feedErrorPt(e, "Não foi possível carregar as estatísticas individuais.")
          );
      })
      .finally(() => {
        if (active) setLoadingPlayerStats(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, selectedPlayerId]);

  useEffect(() => {
    let active = true;
    if (!comparisonPlayerId) {
      setComparisonStats([]);
      setComparisonMessage("");
      return () => {
        active = false;
      };
    }
    setComparisonLoading(true);
    setComparisonStats([]);
    setComparisonMessage("");
    fetchPlayerStatistics(leagueId, comparisonPlayerId)
      .then((result) => {
        if (active) {
          setComparisonStats(result.items);
          setComparisonMessage(result.warning ?? "");
        }
      })
      .catch((e) => {
        if (active)
          setComparisonMessage(
            feedErrorPt(e, "Não foi possível carregar a comparação.")
          );
      })
      .finally(() => {
        if (active) setComparisonLoading(false);
      });
    return () => {
      active = false;
    };
  }, [leagueId, comparisonPlayerId]);

  const comparisonPlayer = squad.find((p) => p.id === comparisonPlayerId);
  const comparisonTeam = teams.find((t) => t.id === comparisonTeamId);
  const comparisonTeamKeys = [
    ...new Set([...teamSeasonMetrics, ...comparisonTeamMetrics].map((m) => m.name)),
  ];
  const selectedPlayer = squad.find((p) => p.id === selectedPlayerId);
  const comparisonKeys = [
    ...new Set([...playerStats, ...comparisonStats].map((s) => `${s.category}|${s.name}`)),
  ];
  const filteredTeams = teams.filter((team) =>
    team.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())
  );

  const selectTeamFromTable = (id: string) => {
    setTeamId(id);
    setTab("team");
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Competições · Clubes · Jogadores</span>
          {isAdmin() && <p>
            Consulta a classificação oficial publicada pela ESPN, compara métricas de clubes e explora plantéis e estatísticas individuais.
          </p>}
        </div>
        <span className="status-text">{COMPETITIONS.length} competições</span>
      </div>

      <div className="team-toolbar">
        <div className="field-col">
          <label htmlFor="team-league">Competição</label>
          <select
            id="team-league"
            value={leagueId}
            onChange={(e) => setLeagueId(e.target.value)}
          >
            {COMPETITIONS.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
          </select>
        </div>

        <div className="field-col">
          <label htmlFor="team-search">Procurar equipa</label>
          <input
            id="team-search"
            type="search"
            className="text-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar clube…"
          />
        </div>

        <div className="field-col">
          <label htmlFor="team-select">Equipa selecionada</label>
          <select
            id="team-select"
            value={teamId}
            onChange={(e) => {
              setTeamId(e.target.value);
              if (e.target.value && tab === "standings") setTab("team");
            }}
            disabled={loadingTeams || teams.length === 0}
          >
            <option value="">
              {loadingTeams
                ? "A carregar equipas…"
                : teams.length
                  ? "Seleciona uma equipa…"
                  : "Sem equipas disponíveis"}
            </option>
            {filteredTeams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="notice-box">
          <ShieldCheck size={16} />
          <span>{error} A cobertura depende da competição e dos dados publicados pela fonte.</span>
        </div>
      )}

      <div className="segmented-tabs" role="tablist" aria-label="Secções de equipas e ligas">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "standings"}
          className={tab === "standings" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("standings")}
        >
          Classificação {standings.length > 0 ? `(${standings.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "team"}
          className={tab === "team" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("team")}
        >
          Ficha da equipa e comparação
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "squad"}
          className={tab === "squad" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("squad")}
        >
          Plantel e jogadores {squad.length > 0 ? `(${squad.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "ranking"}
          className={tab === "ranking" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("ranking")}
        >
          Ranking de clubes
        </button>
      </div>

      {tab === "ranking" && <ClubRanking />}

      {tab === "standings" && (
        <div className="stack-lg">
          <div>
            <div className="subpanel-head">
              <div>
                <h3>
                  Classificação oficial {standingsSeason ? `· ${standingsSeason}` : ""}
                </h3>
                <p>Clica numa equipa para abrir a ficha estatística e o comparador.</p>
              </div>
              <span className="status-text">
                {loadingStandings ? "A carregar…" : `${standings.length} equipas`}
              </span>
            </div>

            {loadingStandings ? (
              <div className="empty-box">A carregar classificação oficial…</div>
            ) : standings.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Equipa</th>
                      {standingCols.map((col) => (
                        <th key={col.key} title={col.label}>
                          {col.short}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((row) => (
                      <tr key={row.group + "-" + row.teamId}>
                        <td>
                          <button
                            type="button"
                            className="table-link-btn"
                            onClick={() => selectTeamFromTable(row.teamId)}
                          >
                            {row.teamName}
                          </button>
                        </td>
                        {standingCols.map(({ key }) => (
                          <td key={key} className="mono-num">
                            {row.stats[key] ?? "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-box">
                <Trophy size={24} />
                <h4>Classificação oficial indisponível</h4>
                <p>
                  A ESPN não publicou a tabela para esta competição ou época.
                </p>
              </div>
            )}
          </div>

          <SeasonOutlook leagueId={leagueId} />

          {isAdmin() && table.length > 0 && (
            <div>
              <div className="subpanel-head">
                <div>
                  <h3>Tabela do histórico local</h3>
                  <p>Calculada apenas com resultados confirmados guardados neste navegador.</p>
                </div>
                <span className="status-text">{table.length} equipas</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Equipa</th>
                      <th>J</th>
                      <th>V</th>
                      <th>E</th>
                      <th>D</th>
                      <th>GM</th>
                      <th>GS</th>
                      <th>DG</th>
                      <th>PTS</th>
                      <th>GM/J</th>
                      <th>GS/J</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table.map((row, index) => (
                      <tr key={row.team}>
                        <td className="mono-num">{index + 1}</td>
                        <td>
                          <strong>{row.team}</strong>
                        </td>
                        <td className="mono-num">{row.played}</td>
                        <td className="mono-num">{row.wins}</td>
                        <td className="mono-num">{row.draws}</td>
                        <td className="mono-num">{row.losses}</td>
                        <td className="mono-num">{row.goalsFor}</td>
                        <td className="mono-num">{row.goalsAgainst}</td>
                        <td className="mono-num">
                          {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                        </td>
                        <td className="mono-num">
                          <strong>{row.points}</strong>
                        </td>
                        <td className="mono-num">{row.goalsForPerMatch.toFixed(2)}</td>
                        <td className="mono-num">{row.goalsAgainstPerMatch.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {performanceRankings.length > 0 && (
            <div>
              <div className="subpanel-head">
                <div>
                  <h3>Rankings de ataque, defesa e casa/fora</h3>
                  <p>Equipas com amostra mínima de 3 jogos no histórico local.</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Equipa</th>
                      <th>J</th>
                      <th>Ataque</th>
                      <th>GM/J</th>
                      <th>Defesa</th>
                      <th>GS/J</th>
                      <th>Casa</th>
                      <th>Pts/J Casa</th>
                      <th>Fora</th>
                      <th>Pts/J Fora</th>
                    </tr>
                  </thead>
                  <tbody>
                    {performanceRankings.map((row) => (
                      <tr key={row.team}>
                        <td>
                          <strong>{row.team}</strong>
                        </td>
                        <td className="mono-num">{row.played}</td>
                        <td className="mono-num">{row.attackRank}.º</td>
                        <td className="mono-num">{row.goalsForPerMatch.toFixed(2)}</td>
                        <td className="mono-num">{row.defenceRank}.º</td>
                        <td className="mono-num">{row.goalsAgainstPerMatch.toFixed(2)}</td>
                        <td className="mono-num">{row.homeRank === null ? "—" : `${row.homeRank}.º`}</td>
                        <td className="mono-num">
                          {row.homePointsPerMatch === null ? "—" : row.homePointsPerMatch.toFixed(2)}
                        </td>
                        <td className="mono-num">{row.awayRank === null ? "—" : `${row.awayRank}.º`}</td>
                        <td className="mono-num">
                          {row.awayPointsPerMatch === null ? "—" : row.awayPointsPerMatch.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "team" && (
        <div className="stack-lg">
          {!selectedTeam ? (
            <div className="empty-box">
              <Trophy size={26} />
              <h4>Seleciona uma equipa acima</h4>
              <p>Escolhe uma equipa no seletor ou na tabela de classificação para ver estatísticas avançadas, forma e comparação.</p>
            </div>
          ) : (
            <>
              <div className="entity-header">
                {selectedTeam.logo ? (
                  <img
                    src={selectedTeam.logo}
                    alt={selectedTeam.name}
                    referrerPolicy="no-referrer"
                    className="entity-logo"
                  />
                ) : (
                  <div className="entity-logo-fallback">
                    <Trophy size={22} />
                  </div>
                )}
                <div>
                  <span className="eyebrow">{selectedLeague?.name}</span>
                  <h3>{selectedTeam.name}</h3>
                  <p className="muted-inline">
                    {selectedTeam.location ? (
                      <>
                        <MapPin size={13} /> {selectedTeam.location} ·{" "}
                      </>
                    ) : null}
                    ID ESPN {selectedTeam.id} · {squad.length} jogadores no plantel
                  </p>
                </div>
              </div>

              <AICopilotCard
                task="team_scout"
                cacheKey={`scout:${leagueId}:${selectedTeam.id}:${teamSeason}:${comparisonTeamId || "none"}:${teamSeasonSample}:${teamStats?.played ?? 0}`}
                title={`Scouting IA · ${selectedTeam.name}${comparisonTeam ? ` vs ${comparisonTeam.name}` : ""}`}
                subtitle="Sintetiza classificação oficial, métricas recentes da ESPN, splits casa/fora e confronto direto com a segunda equipa."
                questionPlaceholder="Ex.: Esta equipa tem perfil mais estável em casa ou fora?"
                compact
                buildContext={() =>
                  buildTeamScoutAiContext({
                    leagueName: selectedLeague?.name ?? leagueId,
                    team: selectedTeam,
                    season: teamSeason,
                    officialStanding: selectedOfficialStanding,
                    recentMetrics: teamSeasonMetrics,
                    sampleMatches: teamSeasonSample,
                    comparisonTeam,
                    comparisonMetrics: comparisonTeamMetrics,
                    localHistory: teamStats,
                  })
                }
              />

              {selectedOfficialStanding && (
                <div className="mini-stat-grid">
                  {standingColumns([selectedOfficialStanding]).map((col) => (
                    <div className="mini-stat" key={col.key}>
                      <span>{col.label}</span>
                      <strong>{selectedOfficialStanding.stats[col.key]}</strong>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Médias recentes da equipa (últimos 10 jogos)</h3>
                    <p>Média por jogo a partir de encontros concluídos com resumo estatístico ESPN.</p>
                  </div>
                  <div className="inline-control">
                    <label htmlFor="team-season">Época</label>
                    <select
                      id="team-season"
                      value={teamSeason}
                      onChange={(e) => setTeamSeason(Number(e.target.value))}
                    >
                      {[
                        new Date().getUTCFullYear(),
                        new Date().getUTCFullYear() - 1,
                        new Date().getUTCFullYear() - 2,
                      ].map((year) => (
                        <option key={year} value={year}>
                          {year}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {teamSeasonLoading ? (
                  <div className="empty-box">A recolher resumos dos jogos concluídos…</div>
                ) : teamSeasonMetrics.length ? (
                  <div className="mini-stat-grid">
                    {teamSeasonMetrics.map((metric) => (
                      <div className="mini-stat" key={metric.name}>
                        <span>{metric.name}</span>
                        <strong>
                          {metric.average.toFixed(2)}
                          {metric.unit || ""}
                        </strong>
                        <small>
                          {metric.category} · {metric.matches}/{teamSeasonSample} jogos
                        </small>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="empty-box">
                    <Database size={22} />
                    <p>{teamSeasonMessage || "Sem estatísticas avançadas publicadas para esta equipa/época."}</p>
                  </div>
                )}
              </div>

              <div>
                <div className="subpanel-head">
                  <div>
                    <h3>Comparador entre equipas</h3>
                    <p>Compara médias por jogo da época {teamSeason} lado a lado.</p>
                  </div>
                  <select
                    aria-label="Segunda equipa para comparar"
                    value={comparisonTeamId}
                    onChange={(e) => setComparisonTeamId(e.target.value)}
                  >
                    <option value="">Selecionar segunda equipa…</option>
                    {teams
                      .filter((team) => team.id !== teamId)
                      .map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                  </select>
                </div>

                {comparisonTeamId &&
                  (comparisonTeamLoading ? (
                    <div className="empty-box">A carregar estatísticas da segunda equipa…</div>
                  ) : comparisonTeamKeys.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Indicador</th>
                            <th>{selectedTeam.name}</th>
                            <th>{comparisonTeam?.name ?? "Segunda equipa"}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {comparisonTeamKeys.map((name) => {
                            const left = teamSeasonMetrics.find((m) => m.name === name);
                            const right = comparisonTeamMetrics.find((m) => m.name === name);
                            const unit = left?.unit ?? right?.unit ?? "";
                            return (
                              <tr key={name}>
                                <td>
                                  <strong>{name}</strong>
                                  <small>{left?.category ?? right?.category ?? "Estatística"}</small>
                                </td>
                                <td className="mono-num">
                                  {left ? `${left.average.toFixed(2)}${unit} (${left.matches} j)` : "—"}
                                </td>
                                <td className="mono-num">
                                  {right ? `${right.average.toFixed(2)}${unit} (${right.matches} j)` : "—"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="empty-box">
                      <p>{comparisonTeamMessage || "Sem indicadores comuns para comparar."}</p>
                    </div>
                  ))}
              </div>

              {teamStats && (
                <div>
                  <div className="subpanel-head">
                    <div>
                      <h3>Histórico local confirmado</h3>
                      <p>Último jogo: {new Date(teamStats.lastMatch).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}</p>
                    </div>
                    <div className="form-chips">
                      {teamStats.recentForm.map((item, i) => (
                        <span
                          key={i}
                          className={`form-chip ${item === "W" ? "win" : item === "D" ? "draw" : "loss"}`}
                        >
                          {item === "W" ? "V" : item === "D" ? "E" : "D"}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Condição</th>
                          <th>Jogos</th>
                          <th>GM</th>
                          <th>GS</th>
                          <th>GM/J</th>
                          <th>GS/J</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Casa</td>
                          <td className="mono-num">{teamStats.homePlayed}</td>
                          <td className="mono-num">{teamStats.homeGoalsFor}</td>
                          <td className="mono-num">{teamStats.homeGoalsAgainst}</td>
                          <td className="mono-num">
                            {teamStats.homePlayed ? (teamStats.homeGoalsFor / teamStats.homePlayed).toFixed(2) : "—"}
                          </td>
                          <td className="mono-num">
                            {teamStats.homePlayed ? (teamStats.homeGoalsAgainst / teamStats.homePlayed).toFixed(2) : "—"}
                          </td>
                        </tr>
                        <tr>
                          <td>Fora</td>
                          <td className="mono-num">{teamStats.awayPlayed}</td>
                          <td className="mono-num">{teamStats.awayGoalsFor}</td>
                          <td className="mono-num">{teamStats.awayGoalsAgainst}</td>
                          <td className="mono-num">
                            {teamStats.awayPlayed ? (teamStats.awayGoalsFor / teamStats.awayPlayed).toFixed(2) : "—"}
                          </td>
                          <td className="mono-num">
                            {teamStats.awayPlayed ? (teamStats.awayGoalsAgainst / teamStats.awayPlayed).toFixed(2) : "—"}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {teamEvolution.length > 0 && (
                    <div className="table-wrap mt-md">
                      <table>
                        <thead>
                          <tr>
                            <th>Data</th>
                            <th>Adversário</th>
                            <th>Local</th>
                            <th>Resultado</th>
                            <th>Pts acum.</th>
                            <th>Posição</th>
                          </tr>
                        </thead>
                        <tbody>
                          {teamEvolution.slice(-15).reverse().map((row, idx) => (
                            <tr key={`${row.kickoff}-${idx}`}>
                              <td className="mono-num">
                                {new Date(row.kickoff).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}
                              </td>
                              <td>{row.opponent}</td>
                              <td>{row.venue}</td>
                              <td className="mono-num">
                                {row.goalsFor}–{row.goalsAgainst} ({row.result})
                              </td>
                              <td className="mono-num">{row.cumulativePoints}</td>
                              <td className="mono-num">{row.leaguePosition}.º</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {tab === "squad" && (
        <div className="stack-lg">
          {!selectedTeam ? (
            <div className="empty-box">
              <Users size={26} />
              <h4>Seleciona uma equipa acima</h4>
              <p>Depois de escolheres o clube, carregamos o plantel publicado pela ESPN e as fichas individuais.</p>
            </div>
          ) : loadingSquad ? (
            <div className="empty-box">A consultar o plantel de {selectedTeam.name}…</div>
          ) : !squad.length ? (
            <div className="empty-box">
              <Users size={26} />
              <h4>Plantel não disponibilizado</h4>
              <p>A fonte não publicou jogadores para esta equipa.</p>
            </div>
          ) : (
            <>
              <div className="subpanel-head">
                <div>
                  <h3>Plantel · {selectedTeam.name}</h3>
                  <p>Clica num jogador para abrir as estatísticas individuais e o comparador.</p>
                </div>
                <span className="status-text">{squad.length} jogadores</span>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Jogador</th>
                      <th>Posição</th>
                      <th>N.º</th>
                      <th>Idade</th>
                      <th>Nacionalidade</th>
                      <th>Altura</th>
                      <th>Peso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {squad.map((player) => (
                      <tr key={player.id}>
                        <td>
                          <button
                            type="button"
                            className="table-link-btn"
                            onClick={() =>
                              setSelectedPlayerId((curr) =>
                                curr === player.id ? "" : player.id
                              )
                            }
                            aria-expanded={selectedPlayerId === player.id}
                          >
                            {player.photo && (
                              <img
                                src={player.photo}
                                alt=""
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="player-avatar"
                              />
                            )}
                            <span>{player.name}</span>
                          </button>
                        </td>
                        <td>{player.position}</td>
                        <td className="mono-num">{player.jersey}</td>
                        <td className="mono-num">{player.age ?? "—"}</td>
                        <td>{player.nationality}</td>
                        <td className="mono-num">{player.height}</td>
                        <td className="mono-num">{player.weight}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedPlayerId && (
                <div className="stack-md">
                  <div className="subpanel-head">
                    <div>
                      <h3>Ficha individual · {selectedPlayer?.name}</h3>
                      <p>Indicadores da época publicados pela ESPN.</p>
                    </div>
                  </div>
                  {loadingPlayerStats ? (
                    <div className="empty-box">A consultar estatísticas individuais…</div>
                  ) : playerStats.length ? (
                    <div className="mini-stat-grid">
                      {playerStats.map((stat, idx) => (
                        <div className="mini-stat" key={`${stat.category}-${stat.name}-${idx}`}>
                          <span>{stat.name}</span>
                          <strong>{stat.value}</strong>
                          <small>{stat.category}</small>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-box">
                      <p>{playerStatsMessage || "Sem estatísticas publicadas para este jogador."}</p>
                    </div>
                  )}

                  <div className="subpanel-head">
                    <div>
                      <h3>Comparar jogadores do plantel</h3>
                    </div>
                    <select
                      aria-label="Segundo jogador para comparar"
                      value={comparisonPlayerId}
                      onChange={(e) => setComparisonPlayerId(e.target.value)}
                    >
                      <option value="">Selecionar jogador…</option>
                      {squad
                        .filter((p) => p.id !== selectedPlayerId)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.position}
                          </option>
                        ))}
                    </select>
                  </div>

                  {comparisonPlayerId &&
                    (comparisonLoading ? (
                      <div className="empty-box">A carregar estatísticas do segundo jogador…</div>
                    ) : comparisonKeys.length ? (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Indicador</th>
                              <th>{selectedPlayer?.name}</th>
                              <th>{comparisonPlayer?.name}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {comparisonKeys.map((key) => {
                              const [category, name] = key.split("|");
                              const left = playerStats.find(
                                (s) => s.category === category && s.name === name
                              );
                              const right = comparisonStats.find(
                                (s) => s.category === category && s.name === name
                              );
                              return (
                                <tr key={key}>
                                  <td>
                                    <strong>{name}</strong>
                                    <small>{category}</small>
                                  </td>
                                  <td className="mono-num">{left?.value ?? "—"}</td>
                                  <td className="mono-num">{right?.value ?? "—"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="empty-box">
                        <p>{comparisonMessage || "Sem indicadores comuns para comparação."}</p>
                      </div>
                    ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {isAdmin() && <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Integridade dos dados: plantéis e tabelas oficiais dependem da cobertura da ESPN; estatísticas históricas dependem dos resultados sincronizados ou importados localmente.
        </span>
      </div>}
    </section>
  );
}
