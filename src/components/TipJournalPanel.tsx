import { useMemo, useState } from "react";
import { BookOpen, CheckCircle2, NotebookPen } from "lucide-react";
import {
  buildWeeklyReview,
  loadTipJournal,
  updateTipOutcome,
  type TipJournalEntry,
} from "../lib/tip-journal";
import { gradeLabel } from "../lib/tipster-engine";

export default function TipJournalPanel() {
  const [entries, setEntries] = useState<TipJournalEntry[]>(() =>
    typeof window === "undefined" ? [] : loadTipJournal(window.localStorage)
  );

  const review = useMemo(() => buildWeeklyReview(entries), [entries]);
  const ordered = useMemo(
    () => [...entries].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),
    [entries]
  );

  const settle = (id: string, outcome: "won" | "lost" | "void") => {
    setEntries(updateTipOutcome(window.localStorage, id, outcome));
  };

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Processo · Feedback loop</span>
          <h2>Diário de tips</h2>
          <p>
            Tips A+/A/B capturadas pelo scanner ficam registadas com motivo e grau.
            Revisa resultados para saber onde o edge está real.
          </p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Semana</span>
            <NotebookPen size={17} />
          </div>
          <strong>{review.total}</strong>
          <small>{review.weekLabel}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>A+ / A / B</span>
            <BookOpen size={17} />
          </div>
          <strong>
            {review.byGrade["A+"]} / {review.byGrade.A} / {review.byGrade.B}
          </strong>
          <small>Distribuição de graus</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Acerto (liq.)</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>
            {review.hitRate === null ? "—" : (review.hitRate * 100).toFixed(0) + "%"}
          </strong>
          <small>
            {review.won}W · {review.lost}L
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>CLV médio</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>
            {review.avgClv === null ? "—" : (review.avgClv * 100).toFixed(1) + "%"}
          </strong>
          <small>Edge vs closing line</small>
        </div>
      </div>

      {review.notes.length > 0 && (
        <div className="notice-box tipster-notice">
          <NotebookPen size={16} />
          <span>
            {review.notes.map((n) => (
              <div key={n}>{n}</div>
            ))}
          </span>
        </div>
      )}

      <div>
        <div className="subpanel-head">
          <div>
            <h3>Registos recentes</h3>
            <p>Marca o resultado após o jogo. Opcionalmente preenche closing odd noutro passo.</p>
          </div>
        </div>
        {!ordered.length ? (
          <div className="empty-box">
            Ainda não há tips no diário. Usa o scanner em modo tipster e as oportunidades A+/A passam a ser registáveis.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Grau</th>
                  <th>Jogo</th>
                  <th>Seleção</th>
                  <th>Odd</th>
                  <th>Edge</th>
                  <th>Motivo</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {ordered.slice(0, 40).map((e) => (
                  <tr key={e.id}>
                    <td>
                      <span className={`grade-badge grade-${e.grade.replace("+", "plus").toLowerCase()}`}>
                        {e.grade}
                      </span>
                      <small>{gradeLabel(e.grade).split("·")[1]?.trim()}</small>
                    </td>
                    <td>
                      <strong>{e.match}</strong>
                      <small>{e.league}</small>
                    </td>
                    <td>
                      {e.selection}
                      <small>{e.market}</small>
                    </td>
                    <td className="mono-num">{e.odds.toFixed(2)}</td>
                    <td className="mono-num text-positive">+{(e.edge * 100).toFixed(1)}%</td>
                    <td className="reasons-cell">
                      {e.reasons.slice(0, 2).map((r) => (
                        <small key={r} className="reason-tag">{r}</small>
                      ))}
                    </td>
                    <td>
                      {e.outcome === "pending" || !e.outcome ? (
                        <div className="bet-settle-actions">
                          <button type="button" onClick={() => settle(e.id, "won")}>
                            W
                          </button>
                          <button type="button" onClick={() => settle(e.id, "lost")}>
                            L
                          </button>
                          <button type="button" onClick={() => settle(e.id, "void")}>
                            Void
                          </button>
                        </div>
                      ) : (
                        <strong>
                          {e.outcome}
                          {e.clv !== undefined ? ` · CLV ${(e.clv * 100).toFixed(1)}%` : ""}
                        </strong>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
