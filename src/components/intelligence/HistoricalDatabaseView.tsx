import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Database, Download, ShieldCheck, Upload } from "lucide-react";
import { COMPETITIONS } from "../../lib/football";
import { exportHistoricalResults, importHistoricalResults, loadHistoricalResults, type StoredHistoricalResult } from "../../lib/historical-ledger";
import { syncEspnHistoricalResults } from "../../lib/historical-sync";
import { buildHistoricalTeamTable } from "../../lib/historical-team-stats";

export function HistoricalDatabaseView() {
  const [records, setRecords] = useState<StoredHistoricalResult[]>(() =>
    typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage)
  );
  const [json, setJson] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncLeague, setSyncLeague] = useState<string>("por.1");
  const [tableLeague, setTableLeague] = useState<string>("por.1");
  const teamTable = useMemo(
    () => buildHistoricalTeamTable(records, tableLeague),
    [records, tableLeague]
  );
  const [syncEnd, setSyncEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [syncStart, setSyncStart] = useState(() =>
    new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10)
  );

  const refresh = () => setRecords(loadHistoricalResults(window.localStorage));

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncBus = () => setRecords(loadHistoricalResults(window.localStorage));
    window.addEventListener("marb0ro:state-updated", syncBus);
    window.addEventListener("marb0ro:hydrated", syncBus);
    return () => {
      window.removeEventListener("marb0ro:state-updated", syncBus);
      window.removeEventListener("marb0ro:hydrated", syncBus);
    };
  }, []);

  const handleSync = async () => {
    setBusy(true);
    setMessage("");
    try {
      const report = await syncEspnHistoricalResults(
        window.localStorage,
        syncLeague,
        syncStart,
        syncEnd
      );
      refresh();
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setMessage(
        `ESPN: ${report.imported} novos resultados, ${report.duplicates} duplicados, ${report.successfulDays}/${report.requestedDays} dias consultados. Total guardado: ${report.total}.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível sincronizar resultados ESPN."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImport = () => {
    setBusy(true);
    setMessage("");
    try {
      const report = importHistoricalResults(window.localStorage, json);
      refresh();
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      setJson("");
      setMessage(
        `Importação concluída: ${report.imported} novos, ${report.duplicates} duplicados, ${report.invalid} inválidos. Total: ${report.total}.`
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível importar o histórico."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 25_000_000) {
      setMessage("O ficheiro excede o limite de 25 MB.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setJson(typeof reader.result === "string" ? reader.result : "");
      setMessage("Ficheiro carregado. Confirma a importação para validar e guardar.");
    };
    reader.onerror = () => setMessage("Não foi possível ler o ficheiro selecionado.");
    reader.readAsText(file);
    event.target.value = "";
  };

  const handleExport = () => {
    try {
      const data = exportHistoricalResults(window.localStorage);
      const blob = new Blob([data], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "marb0ro-historico-resultados.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setMessage(`Exportação preparada: ${records.length} resultados.`);
    } catch {
      setMessage("Não foi possível exportar o histórico.");
    }
  };

  const byLeague = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of records) {
      counts.set(row.leagueId, (counts.get(row.leagueId) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [records]);

  return (
    <div className="stack-lg">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Resultados guardados</span>
          </div>
          <strong>{records.length.toLocaleString("pt-PT")}</strong>
          <small>Neste navegador</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Competições com dados</span>
          </div>
          <strong>{byLeague.length}</strong>
          <small>Usados no modelo histórico</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Capacidade máxima</span>
          </div>
          <strong>50.000</strong>
          <small>Registos validados</small>
        </div>
      </div>

      <div className="two-col-grid">
        <div className="form-card">
          <h3>Sincronizar resultados da ESPN</h3>
          <p>Consulta resultados finalizados para uma competição e intervalo de até 31 dias.</p>

          <div className="field-col">
            <label htmlFor="sync-league">Competição</label>
            <select
              id="sync-league"
              value={syncLeague}
              onChange={(e) => setSyncLeague(e.target.value)}
              disabled={busy}
            >
              {COMPETITIONS.map((league) => (
                <option key={league.id} value={league.id}>
                  {league.name}
                </option>
              ))}
            </select>
          </div>

          <div className="two-col-grid">
            <div className="field-col">
              <label htmlFor="sync-start">Data inicial</label>
              <input
                id="sync-start"
                type="date"
                value={syncStart}
                max={syncEnd}
                onChange={(e) => setSyncStart(e.target.value)}
                disabled={busy}
              />
            </div>
            <div className="field-col">
              <label htmlFor="sync-end">Data final</label>
              <input
                id="sync-end"
                type="date"
                value={syncEnd}
                min={syncStart}
                onChange={(e) => setSyncEnd(e.target.value)}
                disabled={busy}
              />
            </div>
          </div>

          <button
            type="button"
            className="primary-btn"
            onClick={() => void handleSync()}
            disabled={busy || !syncStart || !syncEnd}
          >
            {busy ? "A consultar ESPN…" : "Sincronizar resultados"}
          </button>
        </div>

        <div className="form-card">
          <h3>Importar / Exportar JSON</h3>
          <p>Carrega ou descarrega cópias de segurança no formato versionado da aplicação.</p>

          <div className="toolbar-actions">
            <label className="secondary-btn file-btn">
              <Upload size={14} /> Selecionar JSON
              <input type="file" accept=".json,application/json" onChange={handleFile} />
            </label>
            <button
              type="button"
              className="secondary-btn"
              onClick={handleExport}
              disabled={records.length === 0}
            >
              <Download size={14} /> Exportar ({records.length})
            </button>
          </div>

          <textarea
            id="historical-json"
            value={json}
            onChange={(e) => setJson(e.target.value)}
            placeholder='Cola aqui o JSON com schema "marb0ro-historical-results/v1"...'
            rows={4}
          />
          <button
            type="button"
            className="primary-btn"
            onClick={handleImport}
            disabled={busy || !json.trim()}
          >
            Validar e importar
          </button>
        </div>
      </div>

      {message && (
        <div className="notice-box" role="status">
          <ShieldCheck size={16} />
          <span>{message}</span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Classificação do histórico local</h3>
          </div>
          <select
            aria-label="Competição a analisar"
            value={tableLeague}
            onChange={(e) => setTableLeague(e.target.value)}
          >
            {COMPETITIONS.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
          </select>
        </div>

        {teamTable.length === 0 ? (
          <div className="empty-box">
            <Database size={24} />
            <h4>Sem resultados para esta competição</h4>
            <p>Sincroniza ou importa resultados confirmados acima para construir a classificação.</p>
          </div>
        ) : (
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
                  <th>Forma</th>
                </tr>
              </thead>
              <tbody>
                {teamTable.map((team, index) => (
                  <tr key={team.team}>
                    <td className="mono-num">{index + 1}</td>
                    <td>
                      <strong>{team.team}</strong>
                    </td>
                    <td className="mono-num">{team.played}</td>
                    <td className="mono-num">{team.wins}</td>
                    <td className="mono-num">{team.draws}</td>
                    <td className="mono-num">{team.losses}</td>
                    <td className="mono-num">{team.goalsFor}</td>
                    <td className="mono-num">{team.goalsAgainst}</td>
                    <td className="mono-num">
                      {team.goalDifference > 0 ? `+${team.goalDifference}` : team.goalDifference}
                    </td>
                    <td className="mono-num">
                      <strong>{team.points}</strong>
                    </td>
                    <td>
                      <span className="form-chips">
                        {team.recentForm.map((item, i) => (
                          <span
                            key={i}
                            className={`form-chip ${item === "W" ? "win" : item === "D" ? "draw" : "loss"}`}
                          >
                            {item === "W" ? "V" : item === "D" ? "E" : "D"}
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
