import { useEffect, useMemo, useState } from "react";
import { BookOpen, CheckCircle2, NotebookPen, AlertTriangle } from "lucide-react";
import {
  buildWeeklyReview,
  loadTipJournal,
  updateTipOutcome,
  setTipPostMortem,
  type TipJournalEntry,
  type ErrorTag,
} from "../lib/tip-journal";
import { gradeLabel } from "../lib/tipster-engine";
import { buildSessionKpis, formatSessionLine } from "../lib/tipster-session";

const ERROR_OPTIONS: Array<{ id: ErrorTag; label: string }> = [
  { id: "modelo", label: "Modelo" },
  { id: "lineup", label: "Lineup" },
  { id: "variance", label: "Variance" },
  { id: "odd_late", label: "Odd late" },
  { id: "disciplina", label: "Disciplina" },
  { id: "dados", label: "Dados" },
  { id: "outro", label: "Outro" },
];

export default function TipJournalPanel() {
  const [entries, setEntries] = useState<TipJournalEntry[]>(() =>
    typeof window === "undefined" ? [] : loadTipJournal(window.localStorage)
  );
  const [closingDraft, setClosingDraft] = useState<Record<string, string>>({});
  const [pmDraft, setPmDraft] = useState<Record<string, string>>({});
  const [tagDraft, setTagDraft] = useState<Record<string, ErrorTag>>({});

  useEffect(() => {
    const sync = () => setEntries(loadTipJournal(window.localStorage));
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);

  const review = useMemo(() => buildWeeklyReview(entries), [entries]);
  const session = useMemo(
    () => (typeof window === "undefined" ? null : buildSessionKpis(window.localStorage)),
    [entries]
  );
  const ordered = useMemo(
    () => [...entries].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),
    [entries]
  );

  const settle = (id: string, outcome: "won" | "lost" | "void") => {
    const raw = closingDraft[id];
    const closingOdds = raw ? Number(raw.replace(",", ".")) : undefined;
    const errorTag = outcome === "lost" ? tagDraft[id] : undefined;
    const postMortem = outcome === "lost" ? pmDraft[id] : undefined;
    setEntries(
      updateTipOutcome(window.localStorage, id, outcome, {
        closingOdds:
          Number.isFinite(closingOdds) && (closingOdds as number) > 1 ? closingOdds : undefined,
        errorTag,
        postMortem: postMortem?.trim() || undefined,
      })
    );
    window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
  };

  const savePm = (id: string) => {
    const text = pmDraft[id]?.trim();
    if (!text) return;
    setEntries(setTipPostMortem(window.localStorage, id, text, tagDraft[id]));
    window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
  };

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Processo · Feedback loop</span>
          <h2>Diário de tips</h2>
          <p>
            Liquida com odd de fecho (CLV), marca erro e escreve post-mortem nas tips perdidas. Fecha
            também a stake na banca.
          </p>
        </div>
      </div>

      {session && (
        <div className="notice-box tipster-notice">
          <NotebookPen size={16} />
          <span>
            <strong>Sessão:</strong> {formatSessionLine(session)}
            {session.paused && session.pauseReason ? ` — ${session.pauseReason}` : ""}
          </span>
        </div>
      )}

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
          <small>Distribuição</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Acerto</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>{review.hitRate === null ? "—" : (review.hitRate * 100).toFixed(0) + "%"}</strong>
          <small>
            {review.won}W · {review.lost}L
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>CLV médio</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>{review.avgClv === null ? "—" : (review.avgClv * 100).toFixed(1) + "%"}</strong>
          <small>vs closing line</small>
        </div>
      </div>

      {review.notes.length > 0 && (
        <div className="notice-box tipster-notice">
          <AlertTriangle size={16} />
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
            <p>W/L + odd fecho + tag de erro + post-mortem.</p>
          </div>
        </div>
        {!ordered.length ? (
          <div className="empty-box">Ainda não há tips. Usa o scanner em modo tipster.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Grau</th>
                  <th>Jogo</th>
                  <th className="num-col">Odd</th>
                  <th className="num-col">Edge</th>
                  <th className="num-col">Fecho / CLV</th>
                  <th>Resultado</th>
                </tr>
              </thead>
              <tbody>
                {ordered.slice(0, 40).map((e) => (
                  <tr key={e.id}>
                    <td>
                      <span className={`grade-text is-${e.grade.replace("+", "plus").toLowerCase()}`}>
                        {e.grade}
                      </span>
                      <small>{gradeLabel(e.grade).split("·")[1]?.trim()}</small>
                    </td>
                    <td>
                      <strong>{e.match}</strong>
                      <small>
                        {e.selection} · {e.league}
                      </small>
                    </td>
                    <td className="mono-num num-col">{e.odds.toFixed(2)}</td>
                    <td className="mono-num num-col text-positive">+{(e.edge * 100).toFixed(1)}%</td>
                    <td className="num-col">
                      {e.outcome === "pending" || !e.outcome ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Odd fecho"
                          className="closing-odd-input"
                          value={closingDraft[e.id] ?? ""}
                          onChange={(ev) =>
                            setClosingDraft((d) => ({ ...d, [e.id]: ev.target.value }))
                          }
                        />
                      ) : (
                        <span className="mono-num">
                          {e.closingOdds?.toFixed(2) ?? "—"}
                          {e.clv !== undefined ? ` · ${(e.clv * 100).toFixed(1)}%` : ""}
                        </span>
                      )}
                    </td>
                    <td>
                      {e.outcome === "pending" || !e.outcome ? (
                        <div className="stack-md">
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
                          <select
                            value={tagDraft[e.id] ?? ""}
                            onChange={(ev) =>
                              setTagDraft((d) => ({
                                ...d,
                                [e.id]: ev.target.value as ErrorTag,
                              }))
                            }
                          >
                            <option value="">Tag erro (se L)</option>
                            {ERROR_OPTIONS.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Post-mortem se L"
                            value={pmDraft[e.id] ?? ""}
                            onChange={(ev) =>
                              setPmDraft((d) => ({ ...d, [e.id]: ev.target.value }))
                            }
                          />
                        </div>
                      ) : (
                        <div className="stack-md">
                          <strong>
                            {e.outcome}
                            {e.errorTag ? ` · ${e.errorTag}` : ""}
                          </strong>
                          {e.postMortem ? (
                            <small>{e.postMortem}</small>
                          ) : e.outcome === "lost" ? (
                            <div>
                              <input
                                type="text"
                                placeholder="Post-mortem"
                                value={pmDraft[e.id] ?? ""}
                                onChange={(ev) =>
                                  setPmDraft((d) => ({ ...d, [e.id]: ev.target.value }))
                                }
                              />
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => savePm(e.id)}
                              >
                                Guardar
                              </button>
                            </div>
                          ) : null}
                        </div>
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
