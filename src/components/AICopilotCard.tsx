import { isAdmin } from "../lib/role";
import { useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import {
  AiClientError,
  getCachedAiAnalysis,
  requestAiAnalysis,
  type AiAnalysisResult,
  type AiTask,
} from "../lib/ai-copilot";

type Props = {
  task: AiTask;
  cacheKey: string;
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  questionPlaceholder?: string;
  compact?: boolean;
  buildContext: () => Record<string, unknown>;
  className?: string;
};

const VERDICT_LABEL: Record<AiAnalysisResult["verdict"], string> = {
  favoravel: "Favorável",
  cautela: "Cautela",
  abster: "Abster",
};

/** A IA gasta a quota da conta: só o admin a vê, e o servidor recusa os outros. */
export default function AICopilotCard(props: Props) {
  return isAdmin() ? <CopilotCard {...props} /> : null;
}

function CopilotCard({
  task,
  cacheKey,
  title,
  subtitle,
  ctaLabel = "Analisar com IA",
  questionPlaceholder = "Pergunta específica sobre estes dados (opcional)…",
  compact = false,
  buildContext,
  className = "",
}: Props) {
  const [questionInput, setQuestionInput] = useState("");
  const [activeQuestion, setActiveQuestion] = useState("");
  const [result, setResult] = useState<AiAnalysisResult | null>(() =>
    getCachedAiAnalysis(task, cacheKey)
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    setQuestionInput("");
    setActiveQuestion("");
    setResult(getCachedAiAnalysis(task, cacheKey));
    setErrorMsg("");
  }, [task, cacheKey]);

  const run = async (forceRefresh = false, customQuestion?: string) => {
    if (loading) return;
    const nextQuestion = (customQuestion ?? activeQuestion).trim();
    setLoading(true);
    setErrorMsg("");
    try {
      const context = buildContext();
      const res = await requestAiAnalysis({
        task,
        cacheKey,
        context,
        question: nextQuestion || undefined,
        forceRefresh,
      });
      setActiveQuestion(nextQuestion);
      setResult(res);
    } catch (err) {
      if (err instanceof AiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Não foi possível contactar o Copiloto IA.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuestionSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed) {
      void run(false, "");
      return;
    }
    void run(false, trimmed);
  };

  const resetQuestion = () => {
    setQuestionInput("");
    setActiveQuestion("");
    const baseCached = getCachedAiAnalysis(task, cacheKey);
    if (baseCached) {
      setResult(baseCached);
      setErrorMsg("");
    }
  };

  const verdictClass =
    result?.verdict === "favoravel"
      ? "is-favoravel"
      : result?.verdict === "abster"
        ? "is-abster"
        : "is-cautela";

  return (
    <section
      className={`ai-copilot-card ${compact ? "is-compact" : ""} ${result ? `has-result ${verdictClass}` : ""} ${className}`.trim()}
      aria-label={title}
    >
      <div className="ai-copilot-head">
        <div className="ai-copilot-title-wrap">
          <div className="ai-copilot-kicker">
            <Sparkles size={14} />
            <span>Copiloto IA Quantitativo</span>
            {result && (
              <strong className={`ai-verdict-text ${verdictClass}`}>
                · {VERDICT_LABEL[result.verdict]}
              </strong>
            )}
          </div>
          <h4>{title}</h4>
          {subtitle && !result && <p className="muted-inline">{subtitle}</p>}
        </div>

        <button
          type="button"
          className={result ? "secondary-btn ai-trigger-btn" : "primary-btn ai-trigger-btn"}
          onClick={() => void run(Boolean(result), activeQuestion)}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? "spin" : ""} />
          <span>
            {loading
              ? "A analisar…"
              : result
                ? "Atualizar IA"
                : ctaLabel}
          </span>
        </button>
      </div>

      <form className="ai-question-form" onSubmit={handleQuestionSubmit}>
        <input
          type="text"
          className="ai-question-input"
          value={questionInput}
          onChange={(e) => setQuestionInput(e.target.value)}
          placeholder={questionPlaceholder}
          maxLength={240}
          aria-label="Pergunta específica ao Copiloto IA"
          disabled={loading}
        />
        {(questionInput || activeQuestion) && (
          <button
            type="button"
            className="secondary-btn ai-question-clear-btn"
            onClick={resetQuestion}
            aria-label="Limpar pergunta"
            disabled={loading}
          >
            <X size={14} />
          </button>
        )}
        <button
          type="submit"
          className="secondary-btn ai-question-send-btn"
          disabled={loading || !questionInput.trim()}
          aria-label="Perguntar à IA"
        >
          <Send size={14} />
          <span>Perguntar</span>
        </button>
      </form>

      {errorMsg && (
        <div className="notice-box error ai-copilot-error" role="alert">
          <ShieldAlert size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && (
        <div className="ai-copilot-body">
          {activeQuestion && (
            <div className="ai-asked-banner">
              <span className="muted-label">Pergunta:</span>{" "}
              <span>{activeQuestion}</span>
            </div>
          )}

          <div className="ai-copilot-headline-row">
            <strong>{result.headline}</strong>
            <span className="muted-inline mono-num">
              {result.confidenceNote}
            </span>
          </div>

          <p className="ai-copilot-summary">{result.summary}</p>

          {result.tacticalInsights.length > 0 && (
            <ul className="ai-insights-list">
              {result.tacticalInsights.map((insight, idx) => (
                <li key={idx}>
                  <CheckCircle2 size={13} className="text-positive" />
                  <span>{insight}</span>
                </li>
              ))}
            </ul>
          )}

          {result.opportunities.length > 0 && (
            <div className="ai-opps-grid">
              {result.opportunities.map((opp, idx) => (
                <div className="ai-opp-item" key={`${opp.market}-${idx}`}>
                  <div className="ai-opp-head">
                    <strong>{opp.market}</strong>
                    <span className="text-positive">{opp.selection}</span>
                  </div>
                  <p>{opp.rationale}</p>
                  <small className="muted-inline">{opp.caution}</small>
                </div>
              ))}
            </div>
          )}

          {result.risks.length > 0 && (
            <div className="ai-risk-box">
              <div className="ai-risk-head">
                <AlertTriangle size={13} className="text-warning" />
                <strong>Riscos &amp; Armadilhas</strong>
              </div>
              <p>{result.risks.join(" · ")}</p>
            </div>
          )}

          <div className="ai-copilot-foot">
            <div>
              <span className="muted-label">Gestão de banca</span>
              <p>{result.bankrollGuidance}</p>
            </div>
            <div>
              <span className="muted-label">Próximo passo</span>
              <p>{result.nextAction}</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

