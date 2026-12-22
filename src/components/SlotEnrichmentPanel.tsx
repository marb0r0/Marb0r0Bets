import { useEffect, useMemo, useState } from "react";
import { Activity, Database, Dices, FlaskConical, Loader2, RefreshCw, Search, ShieldAlert } from "lucide-react";
import type { SlotEntry, SlotSessionStats } from "../lib/betclic-slots";
import {
  computeProviderCalibrationBias,
  estimateBonusProbabilityLayered,
  formatVolatilityPt,
  normalizeSlotName,
  type SlotEnrichmentApiResponse,
} from "../lib/slot-enrichment";
import {
  analyzeSlotMarkovChain,
  computeHybridBonusModel,
  evaluateBayesianHmmAnomaly,
  runFastSlotMonteCarlo,
  type FastMonteCarloResult,
} from "../lib/slot-advanced-models";

type Props = {
  selectedSlot: SlotEntry;
  catalog: SlotEntry[];
  sessions: Record<string, SlotSessionStats>;
};

export default function SlotEnrichmentPanel({
  selectedSlot,
  catalog,
  sessions,
}: Props) {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<SlotEnrichmentApiResponse | null>(null);
  const [mcResult, setMcResult] = useState<FastMonteCarloResult | null>(null);

  // Clear previous slot result when user switches selected slot and has no custom query
  useEffect(() => {
    if (!query.trim()) {
      setResult(null);
      setError("");
      setMcResult(null);
    }
  }, [selectedSlot.id, query]);

  const runLookup = async (name: string, provider?: string, refresh = false) => {
    const clean = name.trim();
    if (!clean) return;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ lookup: clean });
      if (provider) qs.set("provider", provider);
      if (refresh) qs.set("refresh", "1");
      const resp = await fetch(`/api/betclic-slots?${qs.toString()}`);
      if (!resp.ok) {
        throw new Error(resp.status === 429 ? "Muitas atualizações seguidas — aguarda 1 minuto." : `HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as SlotEnrichmentApiResponse;
      setResult(data);
      setMcResult(null);
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes("Muitas")
          ? e.message
          : "Não foi possível consultar a base pública de slots neste momento.",
      );
    } finally {
      setLoading(false);
    }
  };

  // Fase 5: recalculate live estimate with the user's real recorded session & provider bias
  const liveEstimate = useMemo(() => {
    if (!result) return null;
    const matchedNorm = normalizeSlotName(result.match.record?.name ?? result.query);
    const localMatch =
      catalog.find((s) => normalizeSlotName(s.name) === matchedNorm) ??
      (!query.trim() ? selectedSlot : null);
    const targetProvider = result.match.record?.provider ?? localMatch?.provider ?? null;
    const providerNorm = targetProvider ? normalizeSlotName(targetProvider) : "";

    const providerObs = providerNorm
      ? catalog
          .filter((s) => normalizeSlotName(s.provider) === providerNorm)
          .map((s) => {
            const st = sessions[s.id];
            if (!st || st.spins <= 0) return null;
            return {
              estimatedProbPerSpin: 1 / Math.max(1, s.bonusFrequencySpins),
              spins: st.spins,
              bonuses: st.bonuses,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null)
      : [];

    const providerBias = computeProviderCalibrationBias(providerObs, 100);
    const slotSession = localMatch ? sessions[localMatch.id] ?? null : null;
    const hasEmpirical = slotSession && slotSession.spins > 0;

    if (!hasEmpirical && !providerBias.eligible) {
      return { estimate: result.estimate, providerBias, usedEmpirical: false };
    }

    const updated = estimateBonusProbabilityLayered({
      name: result.match.record?.name ?? result.query,
      volatility: result.match.record?.volatility ?? localMatch?.volatility,
      rtp: result.match.record?.rtp ?? localMatch?.rtpDefault,
      hitFrequencyPct: result.match.record?.hitFrequencyPct ?? localMatch?.hitFrequencyPct,
      maxWin: result.match.record?.maxWin ?? localMatch?.maxWinMultiplier,
      hasBonusBuy: result.match.record?.hasBonusBuy,
      knownBonusFrequencySpins: localMatch?.bonusFrequencySpins ?? null,
      providerBiasMultiplier: providerBias.eligible ? providerBias.multiplier : null,
      empirical: hasEmpirical
        ? { spins: slotSession.spins, bonuses: slotSession.bonuses }
        : null,
      sourceLabel: result.estimate.fonte_dados,
    });

    return { estimate: updated, providerBias, usedEmpirical: Boolean(hasEmpirical) };
  }, [result, catalog, sessions, query, selectedSlot]);

  const activeEstimate = liveEstimate?.estimate ?? null;

  const advancedAnalysis = useMemo(() => {
    const matchedRecord = result?.match.record ?? null;
    const targetName = matchedRecord?.name ?? result?.query ?? selectedSlot.name;
    const matchedNorm = normalizeSlotName(targetName);
    const localMatch =
      catalog.find((s) => normalizeSlotName(s.name) === matchedNorm) ??
      (!query.trim() ? selectedSlot : null);

    const volatility = matchedRecord?.volatility ?? localMatch?.volatility ?? null;
    const hitFrequencyPct = matchedRecord?.hitFrequencyPct ?? localMatch?.hitFrequencyPct ?? null;
    const rtpPct = matchedRecord?.rtp ?? localMatch?.rtpDefault ?? null;
    const maxWinMultiplier = matchedRecord?.maxWin ?? localMatch?.maxWinMultiplier ?? null;
    const hasBonusBuy =
      typeof matchedRecord?.hasBonusBuy === "boolean" ? matchedRecord.hasBonusBuy : null;

    const hybrid = computeHybridBonusModel({
      volatility,
      hitFrequencyPct,
      rtpPct,
      maxWinMultiplier,
      hasBonusBuy,
    });

    const bonusProb = activeEstimate?.probabilidade_bonus_estimada ?? hybrid.probabilityPerSpin;
    const markov = analyzeSlotMarkovChain({
      bonusProbPerSpin: bonusProb,
      hitFrequencyPct,
    });

    const slotSession = localMatch ? sessions[localMatch.id] ?? null : null;
    const hmm =
      slotSession && slotSession.spins > 0
        ? evaluateBayesianHmmAnomaly({
            baseProbPerSpin: bonusProb,
            spins: slotSession.spins,
            bonuses: slotSession.bonuses,
          })
        : null;

    return {
      targetName,
      hybrid,
      markov,
      hmm,
      slotSession,
    };
  }, [result, selectedSlot, catalog, query, activeEstimate, sessions]);

  const mcResetKey = `${selectedSlot.id}|${result?.slug ?? ""}|${activeEstimate?.probabilidade_bonus_estimada ?? ""}`;
  useEffect(() => {
    setMcResult(null);
  }, [mcResetKey]);

  const runMonteCarlo = () => {
    const sim = runFastSlotMonteCarlo({
      markov: advancedAnalysis.markov,
      spins: 25_000,
      seed: advancedAnalysis.targetName,
    });
    setMcResult(sim);
  };

  const confidenceClass =
    activeEstimate?.nivel_confianca === "Alta"
      ? "text-positive"
      : activeEstimate?.nivel_confianca === "Média"
        ? "text-warning"
        : "text-danger";

  const fetchedLabel = result
    ? new Date(result.fetchedAt).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  const hmmToneClass =
    advancedAnalysis.hmm?.verdict === "consistente_rng"
      ? "success"
      : advancedAnalysis.hmm?.verdict === "anomalia_estatistica"
        ? "error"
        : "";

  const hmmLabel =
    advancedAnalysis.hmm?.verdict === "consistente_rng"
      ? "Consistente com RNG i.i.d."
      : advancedAnalysis.hmm?.verdict === "variancia_notavel"
        ? "Variância notável"
        : advancedAnalysis.hmm?.verdict === "anomalia_estatistica"
          ? "Anomalia estatística"
          : "Amostra insuficiente";

  return (
    <details className="essential-disclosure">
      <summary>
        <Database size={15} />
        <span>
          Metadados Públicos &amp; Estimativa de Bónus ({selectedSlot.name} ou qualquer slot)
        </span>
      </summary>
      <div className="stack-md mt-md">
        <div className="toolbar-actions">
          <label>
            Nome da slot
            <input
              type="text"
              placeholder={`Ex.: ${selectedSlot.name}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void runLookup(
                    query || selectedSlot.name,
                    query.trim() ? undefined : selectedSlot.provider,
                  );
                }
              }}
            />
          </label>
          <button
            type="button"
            className="primary-btn"
            disabled={loading}
            onClick={() =>
              void runLookup(
                query || selectedSlot.name,
                query.trim() ? undefined : selectedSlot.provider,
              )
            }
          >
            {loading ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
            <span>{query.trim() ? "Pesquisar slot" : "Enriquecer selecionada"}</span>
          </button>
          {result && (
            <button
              type="button"
              className="secondary-btn"
              disabled={loading}
              onClick={() =>
                void runLookup(
                  result.query,
                  query.trim() ? undefined : selectedSlot.provider,
                  true,
                )
              }
            >
              <RefreshCw size={14} />
              <span>Atualizar cache</span>
            </button>
          )}
        </div>

        {error && (
          <div className="notice-box error" role="alert">
            {error}
          </div>
        )}

        {result && activeEstimate && (
          <div className="form-card stack-md">
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Prob. bónus estimada</span>
                </div>
                <strong>1 em {activeEstimate.um_em_n_spins} spins</strong>
                <small>
                  {(activeEstimate.probabilidade_bonus_estimada * 100).toFixed(3)}% · intervalo{" "}
                  {activeEstimate.intervalo_spins.min}–{activeEstimate.intervalo_spins.max} spins
                </small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Confiança</span>
                </div>
                <strong className={confidenceClass}>{activeEstimate.nivel_confianca}</strong>
                <small>{activeEstimate.camada}</small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Correspondência</span>
                </div>
                <strong>
                  {result.match.record ? result.match.record.name : "Sem match exato"}
                </strong>
                <small>
                  {result.match.matchType === "exact"
                    ? "Match exato (100%)"
                    : result.match.matchType === "fuzzy"
                      ? `Match aproximado (${Math.round(result.match.confidence * 100)}%)`
                      : `Fallback indústria (slug: ${result.slug})`}
                  {result.cached ? " · cache" : ""}
                  {fetchedLabel ? ` · ${fetchedLabel}` : ""}
                </small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Metadados</span>
                </div>
                <strong>
                  {result.match.record?.rtp ? `${result.match.record.rtp.toFixed(2)}% RTP` : "RTP n/d"}
                </strong>
                <small>
                  Vol.: {formatVolatilityPt(result.match.record?.volatility)}
                  {result.match.record?.hitFrequencyPct
                    ? ` · Hit freq.: ${result.match.record.hitFrequencyPct.toFixed(1)}%`
                    : ""}
                  {typeof result.match.record?.hasBonusBuy === "boolean"
                    ? ` · Bonus Buy: ${result.match.record.hasBonusBuy ? "Sim" : "Não"}`
                    : ""}
                </small>
              </div>
            </div>

            {liveEstimate?.providerBias.eligible && (
              <div className="notice-box success" role="status">
                <span>
                  Calibração empírica do provedor ativa ({liveEstimate.providerBias.totalSpins} spins
                  registados): fator ×{liveEstimate.providerBias.multiplier.toFixed(2)} aplicado à
                  estimativa base.
                </span>
              </div>
            )}

            <div className="muted-inline">
              <strong>Fonte:</strong> {activeEstimate.fonte_dados}
              {result.match.record?.provider ? ` · Provedor: ${result.match.record.provider}` : ""}
              {result.match.record?.mechanic ? ` · Mecânica: ${result.match.record.mechanic}` : ""}
              {result.match.record?.grid ? ` · Grelha: ${result.match.record.grid}` : ""}
            </div>

            {result.match.record?.features && (
              <div className="muted-inline">
                <strong>Features:</strong> {result.match.record.features}
              </div>
            )}

            <ul className="muted-inline">
              {activeEstimate.fatores.map((f, idx) => (
                <li key={idx}>{f}</li>
              ))}
            </ul>

            <aside className="notice-box" role="note">
              <ShieldAlert size={15} />
              <span>{activeEstimate.avisoRng}</span>
            </aside>
          </div>
        )}

        <div className="form-card stack-md">
          <div className="kpi-head">
            <FlaskConical size={15} />
            <strong>
              Modelação Avançada (Níveis 2 e 3) — {advancedAnalysis.targetName}
            </strong>
          </div>

          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Nível 2 · Modelo Híbrido</span>
              </div>
              <strong>1 em {advancedAnalysis.hybrid.expectedSpins} spins</strong>
              <small>
                {(advancedAnalysis.hybrid.probabilityPerSpin * 100).toFixed(3)}% ·{" "}
                {advancedAnalysis.hybrid.segment}
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Markov (4 estados) · E[T]</span>
              </div>
              <strong>{advancedAnalysis.markov.expectedSpinsToBonus} spins</strong>
              <small>
                DP[T]: ±{advancedAnalysis.markov.stdDevSpinsToBonus} spins · taxa{" "}
                {(advancedAnalysis.markov.effectiveBonusTriggerRate * 100).toFixed(3)}%
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Quantis de Espera</span>
              </div>
              <strong>Mediana {advancedAnalysis.markov.quantiles.median}</strong>
              <small>
                p25: {advancedAnalysis.markov.quantiles.p25} · p75:{" "}
                {advancedAnalysis.markov.quantiles.p75} · p90:{" "}
                {advancedAnalysis.markov.quantiles.p90} spins
              </small>
            </div>
            <div className="kpi-card">
              <div className="kpi-head">
                <span>Ocupação Estacionária</span>
              </div>
              <strong>Base {advancedAnalysis.markov.stationaryDistribution.basePct}%</strong>
              <small>
                Respin {advancedAnalysis.markov.stationaryDistribution.respinPct}% · Bónus{" "}
                {advancedAnalysis.markov.stationaryDistribution.bonusEntryPct}% · Retrigger{" "}
                {advancedAnalysis.markov.stationaryDistribution.retriggerPct}%
              </small>
            </div>
          </div>

          <div className="muted-inline">
            <strong>Fórmula log-odds:</strong> {advancedAnalysis.hybrid.formulaSummary}
            {!advancedAnalysis.hybrid.usedHitFrequency
              ? " (sem hit_frequency disponível — termo neutro)"
              : ""}
          </div>

          <div className="toolbar-actions">
            <button type="button" className="secondary-btn" onClick={runMonteCarlo}>
              <Dices size={14} />
              <span>
                {mcResult ? "Reexecutar Monte Carlo (25.000 spins)" : "Correr Monte Carlo (25.000 spins)"}
              </span>
            </button>
          </div>

          {mcResult && (
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Monte Carlo ({mcResult.spinsSimulated.toLocaleString("pt-PT")} spins)</span>
                </div>
                <strong>
                  {mcResult.observedOneInN !== null
                    ? `1 em ${mcResult.observedOneInN} spins`
                    : "Sem bónus na amostra"}
                </strong>
                <small>
                  {mcResult.bonusesHit} bónus · {(mcResult.observedRate * 100).toFixed(3)}% ·{" "}
                  {mcResult.durationMs} ms
                </small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>IC 95% de Wilson</span>
                </div>
                <strong>
                  {mcResult.wilson95SpinsLow !== null && mcResult.wilson95SpinsHigh !== null
                    ? `${mcResult.wilson95SpinsLow}–${mcResult.wilson95SpinsHigh} spins`
                    : "n/d"}
                </strong>
                <small>
                  {(mcResult.wilson95RateLow * 100).toFixed(3)}%–
                  {(mcResult.wilson95RateHigh * 100).toFixed(3)}%
                </small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Desvio vs. Markov</span>
                </div>
                <strong>
                  {mcResult.markovDeltaPct !== null
                    ? `${mcResult.markovDeltaPct > 0 ? "+" : ""}${mcResult.markovDeltaPct}%`
                    : "n/d"}
                </strong>
                <small>
                  Teórico: {mcResult.markovExpectedSpins} spins · semente {mcResult.seed}
                </small>
              </div>
              <div className="kpi-card">
                <div className="kpi-head">
                  <span>Esperas Simuladas</span>
                </div>
                <strong>
                  {mcResult.observedMeanWaitSpins !== null
                    ? `Média ${mcResult.observedMeanWaitSpins}`
                    : "n/d"}
                </strong>
                <small>
                  {mcResult.observedMedianWaitSpins !== null && mcResult.observedP90WaitSpins !== null
                    ? `Mediana ${mcResult.observedMedianWaitSpins} · p90 ${mcResult.observedP90WaitSpins} spins`
                    : "Sem intervalos suficientes"}
                </small>
              </div>
            </div>
          )}

          {advancedAnalysis.hmm && (
            <div className="stack-md">
              <div className="kpi-head">
                <Activity size={14} />
                <strong>Nível 3 · Teste Bayesiano HMM (vs. RNG i.i.d.)</strong>
              </div>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Fator de Bayes (Alt vs. Nula)</span>
                  </div>
                  <strong>BF = {advancedAnalysis.hmm.bayesFactorAltVsNull.toFixed(2)}</strong>
                  <small>{hmmLabel}</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Observado vs. Esperado</span>
                  </div>
                  <strong>
                    {advancedAnalysis.hmm.bonusesObserved} / {advancedAnalysis.hmm.expectedBonusesUnderNull}
                  </strong>
                  <small>{advancedAnalysis.hmm.spinsObserved} spins registados</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Posteriores de Regime</span>
                  </div>
                  <strong>
                    Base {(advancedAnalysis.hmm.posteriorProbs.baselineIid * 100).toFixed(1)}%
                  </strong>
                  <small>
                    Baixo {(advancedAnalysis.hmm.posteriorProbs.lowerRate * 100).toFixed(1)}% ·
                    Elevado {(advancedAnalysis.hmm.posteriorProbs.higherRate * 100).toFixed(1)}%
                  </small>
                </div>
              </div>
              <div className={`notice-box ${hmmToneClass}`.trim()} role="status">
                <span>{advancedAnalysis.hmm.explanation}</span>
              </div>
              <aside className="notice-box" role="note">
                <ShieldAlert size={15} />
                <span>{advancedAnalysis.hmm.disclaimer}</span>
              </aside>
            </div>
          )}

          {!advancedAnalysis.hmm && (
            <div className="muted-inline">
              <strong>Nível 3 (Teste Bayesiano HMM):</strong> regista spins nesta slot para testar
              se a amostra observada é consistente com o RNG i.i.d. esperado (deteta variância e
              anomalias, nunca prevê &ldquo;horários quentes&rdquo;).
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
