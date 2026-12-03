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
import { settleTipBankrollOnServer } from "../lib/bankroll-remote";
import { buildSessionKpis, formatSessionLine } from "../lib/tipster-session";

const ERROR_OPTIONS: Array<{ id: ErrorTag; label: string }> = [
  { id: "modelo", label: "Modelo" },
  { id: "lineup", label: "Onze inicial" },
  { id: "variance", label: "Variância" },
  { id: "odd_late", label: "Odd tardia" },
  { id: "disciplina", label: "Disciplina" },
  { id: "dados", label: "Dados" },
  { id: "outro", label: "Outro" },
];

function formatOutcomeLabel(outcome?: TipJournalEntry["outcome"]): string {
  if (outcome === "won") return "Acertada";
  if (outcome === "lost") return "Perdida";
  if (outcome === "void") return "Nula";
  return "Pendente";
}

export default function TipJournalPanel() {
  const [entries, setEntries] = useState<TipJournalEntry[]>(() =>
    typeof window === "undefined" ? [] : loadTipJournal(window.localStorage)
  );
  const [closingDraft, setClosingDraft] = useState<Record<string, string>>({});
  const [pmDraft, setPmDraft] = useState<Record<string, string>>({});
  const [tagDraft, setTagDraft] = useState<Record<string, ErrorTag>>({});
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [settlementError, setSettlementError] = useState("");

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

  const settle = async (id: string, outcome: "won" | "lost" | "void") => {
    if (settlingId) return;
    setSettlingId(id);
    setSettlementError("");
    const raw = closingDraft[id];
    const closingOdds = raw ? Number(raw.replace(",", ".")) : undefined;
    const validClosingOdds = Number.isFinite(closingOdds) && (closingOdds as number) > 1 ? closingOdds : undefined;
    const errorTag = outcome === "lost" ? tagDraft[id] : undefined;
    const postMortem = outcome === "lost" ? pmDraft[id] : undefined;
    try {
      const server = await settleTipBankrollOnServer(window.localStorage, id, outcome, {
        closingOdds: validClosingOdds,
        errorTag,
        postMortem: postMortem?.trim() || undefined,
      });
      if (!server.ok) {
        setSettlementError(server.message || "O servidor não confirmou a liquidação.");
        return;
      }
      setEntries(updateTipOutcome(window.localStorage, id, outcome, {
        closingOdds: validClosingOdds,
        errorTag,
        postMortem: postMortem?.trim() || undefined,
        skipBankrollSettlement: server.hasBet,
      }));
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    } finally {
      setSettlingId(null);
    }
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
          <span className="eyebrow">Processo · Ciclo de feedback</span>
          <h2>Diário de tips</h2>
          <p>
            Liquida com odd de fecho (CLV), marca o tipo de erro e regista a análise pós-jogo nas tips perdidas. Fecha também a stake na banca.
          </p>
        </div>
      </div>

      {settlementError && <div className="notice-box error" role="alert">{settlementError}</div>}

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
          <small className="mono-num">
            {review.won}V · {review.lost}D
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>CLV médio</span>
            <CheckCircle2 size={17} />
          </div>
          <strong>{review.avgClv === null ? "—" : (review.avgClv * 100).toFixed(1) + "%"}</strong>
          <small>vs odd de fecho</small>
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
            <p>V/D + odd de fecho + etiqueta de erro + análise pós-jogo.</p>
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
                            <button type="button" disabled={settlingId !== null} onClick={() => void settle(e.id, "won")}>
                              V
                            </button>
                            <button type="button" disabled={settlingId !== null} onClick={() => void settle(e.id, "lost")}>
                              D
                            </button>
                            <button type="button" disabled={settlingId !== null} onClick={() => void settle(e.id, "void")}>
                              Nula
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
                            <option value="">Etiqueta de erro (se D)</option>
                            {ERROR_OPTIONS.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Análise pós-jogo (se D)"
                            value={pmDraft[e.id] ?? ""}
                            onChange={(ev) =>
                              setPmDraft((d) => ({ ...d, [e.id]: ev.target.value }))
                            }
                          />
                        </div>
                      ) : (
                        <div className="stack-md">
                          <strong>
                            {formatOutcomeLabel(e.outcome)}
                            {e.errorTag
                              ? ` · ${ERROR_OPTIONS.find((o) => o.id === e.errorTag)?.label ?? e.errorTag}`
                              : ""}
                          </strong>
                          {e.postMortem ? (
                            <small>{e.postMortem}</small>
                          ) : e.outcome === "lost" ? (
                            <div className="journal-pm-inline">
                              <input
                                type="text"
                                placeholder="Análise pós-jogo"
                                value={pmDraft[e.id] ?? ""}
                                onChange={(ev) =>
                                  setPmDraft((d) => ({ ...d, [e.id]: ev.target.value }))
                                }
                              />
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => savePm(e.id)}
                                disabled={!pmDraft[e.id]?.trim()}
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
