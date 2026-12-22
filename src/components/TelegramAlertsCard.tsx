import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, Bell, CheckCircle2, RefreshCw, Send } from "lucide-react";

type TelegramStatus = {
  configured: boolean;
  botTokenConfigured: boolean;
  defaultChatConfigured: boolean;
  webhookSecretConfigured: boolean;
  cronSecretConfigured: boolean;
  persistenceMode?: "postgres" | "file" | "memory";
  activeSubscribersCount: number;
  dedupedKeysCount: number;
  lastScan?: {
    at: string;
    matchesScanned: number;
    preMatchCount?: number;
    historicalResults: number;
    rawCandidates: number;
    qualityEligible: number;
    missingOdds: number;
    invalidOdds: number;
    blockedReason: string | null;
    result: string;
  } | null;
  lastNoPickReportAt?: string | null;
  apiFootball?: {
    keyConfigured: boolean;
    requestsToday: number;
    remaining: number | null;
    preOddsAvailable: number;
    liveOddsAvailable: number;
    preFetchedAt: string | null;
    liveFetchedAt: string | null;
    lastError: string | null;
  };
  stats: {
    sentCount: number;
    failedCount: number;
    lastDigestAt: string | null;
    lastLiveAt: string | null;
    lastError: string | null;
  };
  lastDailySlateDate?: string | null;
  lastDailySummaryDate?: string | null;
  study?: {
    updatedAt: string;
    totalMatches: number;
    dateSpanDays: number;
    leaguesReadyCount: number;
    dataQualityScore: number;
    driftScore: number;
    driftNote: string;
    rollingBrier: number | null;
    rollingLogLoss: number | null;
    lastBackfillAdded: number;
    quantLab?: {
      winnerModel: string | null;
      recommendedTemperature: number;
      walkForwardEvaluated: number;
    } | null;
  };
  audit?: {
    integrityScore: number;
    totalRecords: number;
    settledRecords: number;
    abstainedRecords: number;
    withAgentSnapshotPct: number;
    totalErrorsAnalyzed: number;
    abstentionThreshold: number;
  };
};

const dateFmt = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatTimestamp(iso: string | null): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "—";
  return dateFmt.format(new Date(ts));
}

export default function TelegramAlertsCard() {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch("/api/telegram/status", { cache: "no-store" });
      if (!resp.ok) {
        setFeedback({ kind: "error", text: "Não foi possível consultar o estado dos alertas Telegram." });
        return;
      }
      const data = (await resp.json()) as TelegramStatus;
      setStatus(data);
    } catch {
      setFeedback({ kind: "error", text: "Sem ligação ao endpoint de alertas Telegram." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const sendTestAlert = async () => {
    setSending(true);
    setFeedback(null);
    try {
      const resp = await fetch("/api/telegram/dispatch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "test" }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: number;
        failed?: number;
        reason?: string;
        error?: string;
      };
      if (!resp.ok) {
        setFeedback({
          kind: "error",
          text:
            data.reason === "telegram_not_configured"
              ? "Alertas ainda não configurados no servidor (faltam variáveis de ambiente)."
              : data.error === "unauthorized"
                ? "Sessão não autorizada para disparar alertas."
                : "Falha ao enviar mensagem de teste.",
        });
        return;
      }
      if ((data.sent ?? 0) > 0) {
        setFeedback({
          kind: "success",
          text: `Teste enviado para ${data.sent} destino${data.sent === 1 ? "" : "s"} no Telegram.`,
        });
      } else {
        setFeedback({
          kind: "error",
          text:
            data.reason === "no_recipients"
              ? "Sem destinatários ativos. Configura TELEGRAM_CHAT_ID ou envia /start ao bot."
              : "Nenhum alerta enviado (verifica limite por hora ou permissões do bot).",
        });
      }
      await fetchStatus();
    } catch {
      setFeedback({ kind: "error", text: "Erro de rede ao enviar teste para o Telegram." });
    } finally {
      setSending(false);
    }
  };

  const isConfigured = Boolean(status?.configured);

  return (
    <div className="form-card stack-md">
      <div className="subpanel-head">
        <div>
          <h3>
            <Bell size={16} aria-hidden="true" style={{ verticalAlign: "-2px", marginRight: 6 }} />
            Telegram
          </h3>
          <p>
            {loading
              ? "A verificar o bot…"
              : !isConfigured
                ? "O bot ainda não está ligado."
                : status?.stats.lastError
                  ? `Ligado, mas o último envio falhou: ${status.stats.lastError}`
                  : `Ligado. Último envio: ${formatTimestamp(status?.stats.lastDigestAt ?? null)}.`}
          </p>
        </div>
        <div className="toolbar-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void fetchStatus()}
            disabled={loading}
          >
            <RefreshCw size={14} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => void sendTestAlert()}
            disabled={!isConfigured || sending || loading}
          >
            <Send size={14} />
            <span>{sending ? "A enviar…" : "Enviar teste"}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`notice-box ${feedback.kind === "success" ? "success" : "error"}`}
          role={feedback.kind === "error" ? "alert" : "status"}
        >
          {feedback.kind === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      <details className="essential-disclosure">
        <summary>Estado técnico do bot</summary>
        <div className="essential-disclosure-body">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Estado do bot</span>
            {isConfigured ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          </div>
          <strong className={isConfigured ? "text-positive" : undefined}>
            {loading ? "A verificar…" : isConfigured ? "Pronto" : "Por configurar"}
          </strong>
          <small>
            {status
              ? `Token: ${status.botTokenConfigured ? "OK" : "—"} · Destino: ${status.defaultChatConfigured || status.activeSubscribersCount > 0 ? "OK" : "—"} · Webhook: ${status.webhookSecretConfigured ? "OK" : "—"}`
              : "Sem leitura"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Subscritores ativos</span>
            <Bell size={16} />
          </div>
          <strong className="mono-num">{status?.activeSubscribersCount ?? 0}</strong>
          <small>
            {status?.dedupedKeysCount ?? 0} alertas deduplicados (7d)
            {status?.persistenceMode
              ? ` · ${status.persistenceMode === "postgres" ? "Postgres" : status.persistenceMode === "file" ? "Ficheiro" : "Memória"}`
              : ""}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Envios / Falhas</span>
            <Send size={16} />
          </div>
          <strong className="mono-num">
            {status?.stats.sentCount ?? 0} / {status?.stats.failedCount ?? 0}
          </strong>
          <small>
            {status?.stats.lastError ? `Último erro: ${status.stats.lastError}` : "Sem erros registados"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Scanner de jogos</span>
            <Activity size={16} />
          </div>
          <strong className="mono-num">
            {status?.lastScan ? `${status.lastScan.qualityEligible} elegíveis` : "A aguardar"}
          </strong>
          <small>
            {status?.lastScan
              ? `${status.lastScan.matchesScanned} jogos · ${status.lastScan.preMatchCount ?? 0} pré-jogos · ${status.lastScan.missingOdds} sem odds`
              : "Ainda sem execução registada"}
          </small>
          <small>
            {status?.lastScan
              ? `Último scan: ${formatTimestamp(status.lastScan.at)} · ${status.lastScan.historicalResults} resultados históricos`
              : " "}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Odds API-Football</span>
            <Activity size={16} />
          </div>
          <strong className={status?.apiFootball?.keyConfigured ? "text-positive" : undefined}>
            {status?.apiFootball?.keyConfigured ? "Ligada" : "Chave por ligar"}
          </strong>
          <small>
            {status?.apiFootball?.keyConfigured
              ? `${status.apiFootball.preOddsAvailable} pré-live · ${status.apiFootball.liveOddsAvailable} live · ${status.apiFootball.requestsToday}/80 pedidos usados`
              : "Adiciona API_FOOTBALL_KEY nas variáveis da Vercel"}
          </small>
          <small>
            {status?.apiFootball?.lastError
              ? `Último erro: ${status.apiFootball.lastError}`
              : status?.apiFootball?.remaining !== null && status?.apiFootball?.remaining !== undefined
                ? `${status.apiFootball.remaining} pedidos restantes segundo a API`
                : status?.apiFootball?.keyConfigured
                  ? "Quota ainda sem consumo registado"
                  : "A quota só começa a ser consumida depois de ligar a chave"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Estudo autónomo · Q50</span>
            <Activity size={16} />
          </div>
          <strong className="mono-num">
            {status?.study ? `${status.study.totalMatches} jogos` : "A iniciar"}
          </strong>
          <small>
            {status?.study
              ? `Qualidade ${status.study.dataQualityScore}/100 · ${status.study.leaguesReadyCount} ligas prontas (A/B)`
              : "Recolha automática em segundo plano"}
          </small>
          <small>
            {status?.study?.rollingBrier != null
              ? `Brier ${status.study.rollingBrier.toFixed(3)} · 50 sinais ativos`
              : "Suite Quant-50 ativa · grátis"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Auditoria · Lab · Erros</span>
            <CheckCircle2 size={16} />
          </div>
          <strong className="mono-num">
            {status?.audit ? `${status.audit.integrityScore}/100` : "100/100"}
          </strong>
          <small>
            {status?.audit
              ? `${status.audit.totalRecords} reg. · ${status.audit.totalErrorsAnalyzed} pós-mortes · abst. ${Math.round(status.audit.abstentionThreshold * 100)}%`
              : "Log imutável SHA-256 ativo"}
          </small>
          <small>
            {status?.study?.quantLab?.winnerModel
              ? `Lab: ${status.study.quantLab.winnerModel} · T=${status.study.quantLab.recommendedTemperature.toFixed(2)}`
              : "Walk-forward a acumular histórico"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Último envio</span>
            <CheckCircle2 size={16} />
          </div>
          <strong className="mono-num" style={{ fontSize: "1rem" }}>
            {formatTimestamp(status?.stats.lastDigestAt ?? null)}
          </strong>
          <small>Ao vivo: {formatTimestamp(status?.stats.lastLiveAt ?? null)}</small>
        </div>
      </div>
        </div>
      </details>

      <details className="essential-disclosure">
        <summary>Como ligar o bot</summary>
        <ol className="stack-xs" style={{ margin: 0, padding: "4px 20px 16px 40px" }}>
          <li>
            No Telegram, fala com <strong>@BotFather</strong> → <code>/newbot</code> e adiciona o
            bot como administrador do teu canal/grupo privado (ou envia <code>/start</code> por DM).
          </li>
          <li>
            No painel de ambiente da Vercel (e do servidor), define{" "}
            <code>TELEGRAM_BOT_TOKEN</code>, <code>TELEGRAM_CHAT_ID</code>,{" "}
            <code>TELEGRAM_WEBHOOK_SECRET</code>, <code>CRON_SECRET</code> e{" "}
            <code>APP_PUBLIC_URL</code> (HTTPS). Para odds pré-jogo e live, adiciona também{" "}
            <code>API_FOOTBALL_KEY</code> nas variáveis de ambiente da Vercel. Nunca coloques tokens no código nem no frontend.
          </li>
          <li>
            O workflow <code>telegram-scheduler.yml</code> envia a lista completa às{" "}
            <strong>00:01</strong>, monitoriza jogos ao vivo e histórico autónomo a cada 5 minutos e
            envia o resumo completo às <strong>23:59</strong> (Lisboa), sem precisares de abrir a
            app. Comandos: <code>/hoje</code>, <code>/picks</code>, <code>/live</code>,{" "}
            <code>/resumo</code>, <code>/stats</code>, <code>/estudo</code>,{" "}
            <code>/auditoria</code> e <code>/grupo</code>.
          </li>
        </ol>
      </details>
    </div>
  );
}
