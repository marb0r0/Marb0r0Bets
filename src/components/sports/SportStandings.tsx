import { useEffect, useState } from "react";
import { loadMultiSportStandings, MULTI_SPORT_STANDINGS_LEAGUES, type MultiSportStandings } from "../../lib/multi-sport";
import { computePythagoreanWinPct } from "../../lib/multi-sport-agents";

/** Classificações oficiais das ligas americanas. */
export default function SportStandings() {
  const [standingsLeagueIdx, setStandingsLeagueIdx] = useState(0);
  const [standings, setStandings] = useState<MultiSportStandings | null>(null);
  const [standingsLoading, setStandingsLoading] = useState(true);

  useEffect(() => {
    const cfg = MULTI_SPORT_STANDINGS_LEAGUES[standingsLeagueIdx];
    if (!cfg) return;
    let active = true;
    setStandingsLoading(true);
    void loadMultiSportStandings(cfg.sport, cfg.espnSport, cfg.slug).then((data) => {
      if (!active) return;
      setStandings(data);
      setStandingsLoading(false);
    });
    return () => { active = false; };
  }, [standingsLeagueIdx]);

  return (
    <div className="stack-lg">
      <div className="segmented-tabs" role="tablist" aria-label="Liga da classificação">
        {MULTI_SPORT_STANDINGS_LEAGUES.map((cfg, idx) => (
          <button
            type="button"
            key={cfg.slug}
            role="tab"
            aria-selected={standingsLeagueIdx === idx}
            className={standingsLeagueIdx === idx ? "seg-tab active" : "seg-tab"}
            onClick={() => setStandingsLeagueIdx(idx)}
          >
            {cfg.name}
          </button>
        ))}
      </div>

      {standingsLoading ? (
        <div className="empty-box">A carregar classificações oficiais ESPN…</div>
      ) : !standings || standings.groups.length === 0 ? (
        <div className="empty-box">
          Classificação indisponível neste momento para esta liga.
        </div>
      ) : (
        <div className="stack-lg">
          {standings.groups.map((group) => (
            <div key={group.name}>
              <div className="subpanel-head">
                <div>
                  <h3>{group.name}</h3>
                  <p>Classificação oficial ESPN · registo, percentagem real, expectativa Pitagórica e diferencial</p>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Equipa</th>
                      <th className="num-col">V</th>
                      <th className="num-col">D</th>
                      <th className="num-col">% Vit.</th>
                      <th className="num-col">% Pitag.</th>
                      <th className="num-col">Média PF</th>
                      <th className="num-col">Média PA</th>
                      <th className="num-col">Dif.</th>
                      <th className="num-col">Série</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.entries.map((row) => {
                      const pf = row.avgFor ? Number(String(row.avgFor).replace(/[^0-9.\-]/g, "")) : null;
                      const pa = row.avgAgainst ? Number(String(row.avgAgainst).replace(/[^0-9.\-]/g, "")) : null;
                      const pyth = computePythagoreanWinPct(
                        pf !== null && Number.isFinite(pf) ? pf : null,
                        pa !== null && Number.isFinite(pa) ? pa : null,
                        standings.sport
                      );
                      return (
                        <tr key={`${group.name}-${row.team}`}>
                          <td className="mono-num">{row.rank ?? "—"}</td>
                          <td>
                            <strong>{row.team}</strong>
                          </td>
                          <td className="num-col mono-num">{row.wins ?? "—"}</td>
                          <td className="num-col mono-num">{row.losses ?? "—"}</td>
                          <td className="num-col mono-num">
                            {row.winPct !== null ? `${(row.winPct * 100).toFixed(1)}%` : "—"}
                          </td>
                          <td className="num-col mono-num">
                            {pyth !== null ? `${(pyth * 100).toFixed(1)}%` : "—"}
                          </td>
                          <td className="num-col mono-num">{row.avgFor ?? "—"}</td>
                          <td className="num-col mono-num">{row.avgAgainst ?? "—"}</td>
                          <td className="num-col mono-num">{row.differential ?? "—"}</td>
                          <td className="num-col mono-num">{row.streak ?? "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
