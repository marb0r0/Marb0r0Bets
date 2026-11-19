import { useMemo, useState } from "react";
import { ArrowRight, Calculator, ShieldCheck, Ticket, Trash2, Wallet, X } from "lucide-react";
import { calibrateProbability } from "../lib/agent-evolution";
import { getExposureStatus, placeTipStake, registerStake } from "../lib/bankroll";
import { recordBet } from "../lib/bet-ledger";
import type { MatchView } from "../lib/football";
import { addTipEntry } from "../lib/tip-journal";
import { computeStakePct, gradeOpportunity, TIPSTER_STRICT } from "../lib/tipster-engine";
import type { Page, SlipPick } from "../types";

type SlipProps = {
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  matches?: MatchView[];
  onExploreMatches: () => void;
  onStateMutated?: () => void;
};

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

function extractSideKey(pick: SlipPick): "1" | "X" | "2" | null {
  const head = pick.market.trim().charAt(0).toUpperCase();
  if (head === "1" || head === "X" || head === "2") return head;
  if (pick.id.endsWith(":1")) return "1";
  if (pick.id.endsWith(":X")) return "X";
  if (pick.id.endsWith(":2")) return "2";
  return null;
}

function useSlipKellyStats(picks: SlipPick[], matches: MatchView[] = []) {
  return useMemo(() => {
    const exposure =
      typeof window !== "undefined" ? getExposureStatus(window.localStorage, TIPSTER_STRICT) : null;
    const matchById = new Map(matches.map((m) => [m.id, m]));
    let jointProb = 1;
    let allProbsKnown = picks.length > 0;
    let firstMatch: MatchView | null = null;
    let firstSide: "1" | "X" | "2" | null = null;
    let firstProb: number | null = null;
    let firstEdge: number | null = null;

    for (let i = 0; i < picks.length; i++) {
      const p = picks[i];
      const m = matchById.get(p.matchId);
      const side = extractSideKey(p);
      if (!m || !side) {
        allProbsKnown = false;
        continue;
      }
      const rawProb =
        side === "1" ? m.modelRaw.home : side === "X" ? m.modelRaw.draw : m.modelRaw.away;
      const calProb =
        typeof window !== "undefined"
          ? calibrateProbability(window.localStorage, m.league, side, rawProb).probability
          : rawProb;
      jointProb *= calProb;
      if (i === 0) {
        firstMatch = m;
        firstSide = side;
        firstProb = calProb;
        const fairProb =
          m.consensus?.fairMarket &&
          (side === "1"
            ? m.consensus.fairMarket.home
            : side === "X"
              ? m.consensus.fairMarket.draw
              : m.consensus.fairMarket.away);
        firstEdge = fairProb != null ? calProb - fairProb : calProb - 1 / p.odds;
      }
    }

    const totalOdds = picks.reduce((v, p) => v * p.odds, 1);
    let suggestedPct = 0;
    if (allProbsKnown && totalOdds > 1) {
      suggestedPct = computeStakePct(jointProb, totalOdds, TIPSTER_STRICT, 1);
    }
    const suggestedEuro =
      exposure && suggestedPct > 0 ? +(exposure.bankroll * suggestedPct).toFixed(2) : 0;

    return {
      exposure,
      totalOdds,
      allProbsKnown,
      jointProb: allProbsKnown ? jointProb : null,
      suggestedPct,
      suggestedEuro,
      firstMatch,
      firstSide,
      firstProb,
      firstEdge,
    };
  }, [picks, matches]);
}

function registerSlipSelection(
  picks: SlipPick[],
  stake: number,
  stats: ReturnType<typeof useSlipKellyStats>,
  onStateMutated?: () => void
): { ok: boolean; message: string } {
  if (typeof window === "undefined" || !picks.length) {
    return { ok: false, message: "Boletim vazio." };
  }
  if (!Number.isFinite(stake) || stake <= 0) {
    return { ok: false, message: "Define uma stake positiva em €." };
  }
  const exposure = getExposureStatus(window.localStorage, TIPSTER_STRICT);
  if (!exposure.canBet) {
    return { ok: false, message: exposure.message };
  }

  if (picks.length === 1) {
    const pick = picks[0];
    const m = stats.firstMatch;
    const side = stats.firstSide ?? extractSideKey(pick) ?? "1";
    const prob = stats.firstProb ?? Math.min(0.95, Math.max(0.05, 1 / pick.odds));
    const edge = stats.firstEdge ?? prob - 1 / pick.odds;
    const ev = prob * pick.odds - 1;
    const stakePct = Math.max(0.002, Math.min(TIPSTER_STRICT.maxStakePct, stake / exposure.bankroll));
    const graded = gradeOpportunity({
      probability: prob,
      odds: pick.odds,
      edge,
      expectedValue: ev,
      consensusPct: null,
      historicalMatches: m?.historicalMatches ?? 0,
      modelBasis: m?.modelSource,
    });
    const tipId = `tip:${pick.matchId}:${side}`;
    addTipEntry(window.localStorage, {
      id: tipId,
      matchId: pick.matchId,
      match: pick.match,
      league: pick.league,
      market: side,
      selection: pick.selection,
      grade: graded.grade,
      probability: prob,
      odds: pick.odds,
      edge,
      expectedValue: ev,
      stakePct,
      reasons: graded.reasons.length ? graded.reasons : ["Registada via Boletim virtual"],
      cautions: graded.cautions,
      capturedAt: new Date().toISOString(),
      kickoff: m?.kickoff ?? new Date().toISOString(),
    });
    const res = placeTipStake(window.localStorage, {
      tipId,
      matchId: pick.matchId,
      match: pick.match,
      market: side,
      selection: pick.selection,
      odds: pick.odds,
      stakePct,
      grade: graded.grade,
      league: pick.league,
      probability: prob,
      kickoff: m?.kickoff ?? new Date().toISOString(),
    });
    if (res.ok) {
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      onStateMutated?.();
    }
    return { ok: res.ok, message: res.message };
  }

  if (stake > exposure.dailyRemaining) {
    return {
      ok: false,
      message: `Stake ${stake.toFixed(2)}€ excede restante diário ${exposure.dailyRemaining.toFixed(2)}€.`,
    };
  }
  const comboId = `combo:${picks.map((p) => p.id).join("+")}:${Date.now()}`;
  const comboMatch = picks.map((p) => p.match).join(" + ").slice(0, 155);
  const comboSelection = picks.map((p) => `${p.selection} (${p.odds.toFixed(2)})`).join(" · ").slice(0, 155);
  const firstLeague = picks[0].league;
  const prob = stats.jointProb ?? Math.max(0.02, Math.min(0.95, 1 / stats.totalOdds));

  recordBet(window.localStorage, {
    id: comboId,
    matchId: picks[0].matchId,
    match: comboMatch,
    league: picks.every((p) => p.league === firstLeague) ? firstLeague : "Múltipla",
    market: `Combinada (${picks.length})`,
    selection: comboSelection,
    capturedAt: new Date().toISOString(),
    kickoff: stats.firstMatch?.kickoff ?? new Date().toISOString(),
    probability: prob,
    odds: Number(stats.totalOdds.toFixed(2)),
    stake,
  });
  registerStake(window.localStorage, stake);
  window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
  onStateMutated?.();
  return {
    ok: true,
    message: `Combinada de ${picks.length} seleções registada (${euro.format(stake)} @ ${stats.totalOdds.toFixed(2)}).`,
  };
}

export function BetSlipPanel({
  picks,
  setPicks,
  stake,
  setStake,
  matches = [],
  onExploreMatches,
  onStateMutated,
}: SlipProps) {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const stats = useSlipKellyStats(picks, matches);
  const valid = Number.isFinite(stake) && stake > 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Simulação + Registo Auditável</span>
          <h2>Boletim e Gestão ¼-Kelly</h2>
          <p>
            Seleciona odds 1X2 nos jogos, calcula o retorno com dimensionamento ¼-Kelly e regista diretamente na banca e histórico.
          </p>
        </div>
        <span className="status-text">{picks.length} seleções</span>
      </div>

      {!picks.length ? (
        <div className="empty-box">
          <Ticket size={28} />
          <h4>O boletim está vazio</h4>
          <p>
            Vai a Jogos e mercados e clica numa odd 1, X ou 2 para a adicionar aqui.
          </p>
          <button type="button" className="primary-btn" onClick={onExploreMatches}>
            Explorar jogos <ArrowRight size={15} />
          </button>
        </div>
      ) : (
        <div className="stack-md">
          <div className="slip-list">
            {picks.map((p) => (
              <div className="slip-item" key={p.id}>
                <div className="slip-item-info">
                  <strong>{p.match}</strong>
                  <span>
                    {p.league} · {p.market}
                  </span>
                </div>
                <strong className="mono-num slip-odd">{p.odds.toFixed(2)}</strong>
                <button
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => {
                    setFeedback(null);
                    setPicks((current) => current.filter((x) => x.id !== p.id));
                  }}
                  aria-label="Remover seleção"
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="slip-calc-grid">
            <div className="field-col">
              <label htmlFor="slip-stake">Stake (€)</label>
              <input
                id="slip-stake"
                type="number"
                min="0.01"
                max="10000"
                step="0.5"
                value={stake}
                onChange={(e) => {
                  setFeedback(null);
                  setStake(Math.max(0, Number(e.target.value)));
                }}
              />
            </div>
            <div className="mini-stat">
              <span>Odd combinada</span>
              <strong className="mono-num">{stats.totalOdds.toFixed(2)}</strong>
            </div>
            <div className="mini-stat">
              <span>Retorno potencial</span>
              <strong className="mono-num">
                {valid ? `${(stake * stats.totalOdds).toFixed(2)} €` : "—"}
              </strong>
            </div>
            <div className="mini-stat">
              <span>Lucro potencial</span>
              <strong className="mono-num text-positive">
                {valid ? `${(stake * (stats.totalOdds - 1)).toFixed(2)} €` : "—"}
              </strong>
            </div>
          </div>

          {stats.exposure && (
            <div className="notice-box tipster-notice">
              <Calculator size={15} />
              <span>
                Banca atual: <strong>{euro.format(stats.exposure.bankroll)}</strong> · Disponível hoje:{" "}
                <strong>{euro.format(stats.exposure.dailyRemaining)}</strong>
                {stats.suggestedEuro > 0
                  ? ` · ¼-Kelly sugere ${euro.format(stats.suggestedEuro)} (${(stats.suggestedPct * 100).toFixed(2)}%)`
                  : stats.allProbsKnown
                    ? " · Edge insuficiente para Kelly positivo."
                    : ""}
              </span>
            </div>
          )}

          <div className="toolbar-actions">
            <button
              type="button"
              className="primary-btn"
              disabled={!valid}
              onClick={() => {
                const res = registerSlipSelection(picks, stake, stats, onStateMutated);
                setFeedback({ ok: res.ok, text: res.message });
              }}
            >
              <Wallet size={14} /> Registar na Banca & Histórico
            </button>

            {stats.suggestedEuro > 0 && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setStake(stats.suggestedEuro);
                  setFeedback(null);
                }}
              >
                Aplicar ¼-Kelly ({euro.format(stats.suggestedEuro)})
              </button>
            )}

            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setFeedback(null);
                setPicks([]);
              }}
            >
              <Trash2 size={14} /> Limpar boletim
            </button>
          </div>

          {feedback && (
            <div className={feedback.ok ? "notice-box success" : "notice-box error"} role="status">
              {feedback.text}
            </div>
          )}
        </div>
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          As odds refletem valores publicados pela ESPN no momento da consulta e não garantem disponibilidade nem retorno.
        </span>
      </div>
    </section>
  );
}

export function BetSlipDrawer({
  open,
  onClose,
  picks,
  setPicks,
  stake,
  setStake,
  matches = [],
  setPage,
  onStateMutated,
}: {
  open: boolean;
  onClose: () => void;
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  matches?: MatchView[];
  setPage: (p: Page) => void;
  onStateMutated?: () => void;
}) {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const stats = useSlipKellyStats(picks, matches);
  if (!open) return null;
  const valid = Number.isFinite(stake) && stake > 0;

  return (
    <div className="drawer-overlay" role="dialog" aria-modal="true" aria-label="Boletim">
      <button
        type="button"
        className="drawer-backdrop"
        aria-label="Fechar boletim"
        onClick={onClose}
      />
      <aside className="slip-drawer">
        <div className="slip-drawer-head">
          <div>
            <h3>Boletim</h3>
            <span className="muted-inline">{picks.length} seleções ativas</span>
          </div>
          <button
            type="button"
            className="icon-ghost-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="slip-drawer-body">
          {!picks.length ? (
            <div className="empty-box">
              <Ticket size={24} />
              <p>Clica numa odd 1X2 nos cartões de jogos para construir o boletim.</p>
            </div>
          ) : (
            <div className="slip-list">
              {picks.map((p) => (
                <div className="slip-item" key={p.id}>
                  <div className="slip-item-info">
                    <strong>{p.match}</strong>
                    <span>{p.market}</span>
                  </div>
                  <strong className="mono-num slip-odd">{p.odds.toFixed(2)}</strong>
                  <button
                    type="button"
                    className="icon-ghost-btn"
                    onClick={() => {
                      setFeedback(null);
                      setPicks((current) => current.filter((x) => x.id !== p.id));
                    }}
                    aria-label="Remover seleção"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {picks.length > 0 && (
          <div className="slip-drawer-foot">
            <div className="field-col">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label htmlFor="drawer-stake">Stake (€)</label>
                {stats.suggestedEuro > 0 && (
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 12 }}
                    onClick={() => setStake(stats.suggestedEuro)}
                  >
                    ¼-Kelly: {euro.format(stats.suggestedEuro)}
                  </button>
                )}
              </div>
              <input
                id="drawer-stake"
                type="number"
                min="0.01"
                max="10000"
                step="0.5"
                value={stake}
                onChange={(e) => {
                  setFeedback(null);
                  setStake(Math.max(0, Number(e.target.value)));
                }}
              />
            </div>
            <div className="slip-drawer-totals">
              <div>
                <span>Odd combinada</span>
                <strong className="mono-num">{stats.totalOdds.toFixed(2)}</strong>
              </div>
              <div>
                <span>Retorno potencial</span>
                <strong className="mono-num text-positive">
                  {valid ? `${(stake * stats.totalOdds).toFixed(2)} €` : "—"}
                </strong>
              </div>
            </div>
            {feedback && (
              <div className={feedback.ok ? "notice-box success" : "notice-box error"} role="status">
                {feedback.text}
              </div>
            )}
            <div className="toolbar-actions">
              <button
                type="button"
                className="primary-btn"
                disabled={!valid}
                onClick={() => {
                  const res = registerSlipSelection(picks, stake, stats, onStateMutated);
                  setFeedback({ ok: res.ok, text: res.message });
                }}
              >
                <Wallet size={14} /> Registar na Banca
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setFeedback(null);
                  setPicks([]);
                }}
              >
                Limpar
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setPage("As minhas apostas");
                  onClose();
                }}
              >
                Área de apostas
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
