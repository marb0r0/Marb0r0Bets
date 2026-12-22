import { isAdmin } from "../lib/role";
import { quarterKelly as quarterKellyStake } from "../lib/kelly";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Calculator } from "lucide-react";
import type { LiveMatchStudy } from "../lib/agent-engine";
import { buildLiveMatchAiContext } from "../lib/ai-copilot";
import { loadBankroll } from "../lib/bankroll";
import type { MatchView } from "../lib/football";
import AICopilotCard from "./AICopilotCard";
import { pct } from "../types";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

type Props = {
  match: MatchView;
  study: LiveMatchStudy;
  reliabilityScore: number;
  compact?: boolean;
};

/** Ferramenta do admin. */
export default function LiveValueCalculator(props: Props) {
  return isAdmin() ? <ValueCalculator {...props} /> : null;
}

function ValueCalculator({
  match,
  study,
  reliabilityScore,
  compact = false,
}: Props) {
  const options = study.topOpportunities;
  const optionIdsKey = useMemo(() => options.map((o) => o.id).join("|"), [options]);
  const firstOptionId = options[0]?.id ?? "";
  const [selectedId, setSelectedId] = useState<string>(() => firstOptionId);
  const [oddInput, setOddInput] = useState<string>("");

  useEffect(() => {
    if (!firstOptionId) {
      if (selectedId !== "") setSelectedId("");
      return;
    }
    const ids = optionIdsKey.split("|");
    if (!ids.includes(selectedId) && firstOptionId !== selectedId) {
      setSelectedId(firstOptionId);
    }
  }, [optionIdsKey, firstOptionId, selectedId]);

  const activeOpp = useMemo(
    () => options.find((o) => o.id === selectedId) ?? study.bestPick ?? options[0] ?? null,
    [options, selectedId, study.bestPick]
  );

  const bankrollAmount = useMemo(() => {
    if (typeof window === "undefined") return 1000;
    try {
      return loadBankroll(window.localStorage).bankroll;
    } catch {
      return 1000;
    }
  }, [match.id, study.status]);

  const parsedOdd = Number(oddInput.replace(",", "."));
  const validOdd = Number.isFinite(parsedOdd) && parsedOdd > 1.01 && parsedOdd <= 100;

  const metrics = useMemo(() => {
    if (!activeOpp || !validOdd) return null;
    const modelProb = activeOpp.probability;
    const impliedProb = 1 / parsedOdd;
    const edgePp = (modelProb - impliedProb) * 100;
    const ev = modelProb * parsedOdd - 1;
    // Quanto pior a leitura do jogo, maior o erro possível da probabilidade e menor a stake.
    const quarterKelly = quarterKellyStake(modelProb, parsedOdd, { error: 0.02 + 0.06 * (1 - Math.min(100, Math.max(0, reliabilityScore)) / 100) });
    const suggestedStake = Number((bankrollAmount * quarterKelly).toFixed(2));
    const blocked = study.status === "bloqueado" || reliabilityScore < 50;
    const hasValue = !blocked && ev > 0.015 && edgePp >= 1.5;

    return {
      modelProb,
      impliedProb,
      edgePp,
      ev,
      quarterKelly,
      suggestedStake,
      blocked,
      hasValue,
      fairOdds: activeOpp.fairOdds ?? Number((1 / Math.max(0.02, modelProb)).toFixed(2)),
    };
  }, [activeOpp, validOdd, parsedOdd, reliabilityScore, bankrollAmount, study.status]);

  if (!activeOpp) return null;

  return (
    <div className={compact ? "live-calc-box is-compact" : "live-calc-box"}>
      <div className="live-calc-head">
        <span className="live-calc-title">
          <Calculator size={13} />
          Calculadora +EV &amp; ¼-Kelly Live
        </span>
        <span className="muted-inline mono-num">
          Banca: {euro.format(bankrollAmount)} · Justa @{activeOpp.fairOdds?.toFixed(2) ?? "—"}
        </span>
      </div>

      <div className="live-calc-controls">
        {options.length > 1 ? (
          <select
            aria-label={`Mercado live para ${match.home} vs ${match.away}`}
            value={activeOpp.id}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.market} ({pct(o.probability)} · @{o.fairOdds?.toFixed(2) ?? "—"})
              </option>
            ))}
          </select>
        ) : (
          <span className="live-calc-market-label mono-num">
            {activeOpp.market} ({pct(activeOpp.probability)})
          </span>
        )}

        <label className="live-calc-odd-field">
          <span>Odd casa</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="1.02"
            max="100"
            placeholder={activeOpp.fairOdds ? (activeOpp.fairOdds * 1.05).toFixed(2) : "1.95"}
            value={oddInput}
            onChange={(e) => setOddInput(e.target.value)}
            aria-label="Odd externa da casa de apostas"
          />
        </label>
      </div>

      {metrics ? (
        <div className="live-calc-result">
          <div className="live-calc-metrics mono-num">
            <span>
              Implícita: <b>{pct(metrics.impliedProb)}</b>
            </span>
            <span className={metrics.edgePp > 0 ? "text-positive" : "text-warning"}>
              Edge: <b>{metrics.edgePp >= 0 ? "+" : ""}{metrics.edgePp.toFixed(1)} p.p.</b>
            </span>
            <span className={metrics.ev > 0 ? "text-positive" : "text-warning"}>
              EV: <b>{metrics.ev >= 0 ? "+" : ""}{(metrics.ev * 100).toFixed(1)}%</b>
            </span>
            <span>
              ¼-Kelly aj.: <b>{(metrics.quarterKelly * 100).toFixed(2)}%</b>
            </span>
            <span className={metrics.hasValue ? "text-positive" : undefined}>
              Stake: <b>{metrics.hasValue ? euro.format(metrics.suggestedStake) : "0,00 €"}</b>
            </span>
          </div>
          {metrics.blocked ? (
            <p className="text-warning live-calc-warn">
              <AlertTriangle size={12} /> Sem telemetria ou integridade suficiente ({reliabilityScore}/100) — entrada desaconselhada mesmo com odd alta.
            </p>
          ) : metrics.ev <= 0 ? (
            <p className="text-warning live-calc-warn">
              <AlertTriangle size={12} /> Sem valor esperado positivo (odd oferecida abaixo da justa @{metrics.fairOdds.toFixed(2)}).
            </p>
          ) : !metrics.hasValue ? (
            <p className="muted-inline">
              Margem curta (&lt;1,5% EV) para o risco live atual; requer odd superior para compensar latência.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="muted-inline">
          Introduz a odd decimal atual da tua casa de apostas para validar +EV e stake ajustada à fiabilidade.
        </p>
      )}

      <AICopilotCard
        compact
        task="match_live"
        cacheKey={`calc:${match.id}:${match.homeScore ?? 0}-${match.awayScore ?? 0}:${activeOpp.id}:${validOdd ? parsedOdd.toFixed(2) : "no-odd"}`}
        title="Leitura Tática IA em Direto"
        subtitle="Valida ritmo de jogo, risco de golos tardios e odd externa com IA."
        ctaLabel="Consultar IA Live"
        buildContext={() =>
          buildLiveMatchAiContext({
            match,
            detail: null,
            liveReport: null,
            liveStudy: study,
            reliabilityScore,
            externalOdd: validOdd ? parsedOdd : null,
            selectedMarketLabel: `${activeOpp.market} — ${activeOpp.selection}`,
            computedMetrics: metrics
              ? {
                  impliedProb: metrics.impliedProb,
                  edgePp: metrics.edgePp,
                  ev: metrics.ev,
                  quarterKelly: metrics.quarterKelly,
                  suggestedStake: metrics.suggestedStake,
                  fairOdds: metrics.fairOdds,
                  hasValue: metrics.hasValue,
                }
              : null,
          })
        }
      />
    </div>
  );
}
