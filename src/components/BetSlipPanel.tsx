import { ArrowRight, ShieldCheck, Ticket, Trash2, X } from "lucide-react";
import type { Page, SlipPick } from "../types";

type SlipProps = {
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  onExploreMatches: () => void;
};

export function BetSlipPanel({
  picks,
  setPicks,
  stake,
  setStake,
  onExploreMatches,
}: SlipProps) {
  const totalOdds = picks.reduce((v, p) => v * p.odds, 1);
  const valid = Number.isFinite(stake) && stake > 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Simulação educativa · Sem dinheiro real</span>
          <h2>Boletim virtual</h2>
          <p>
            Seleciona odds 1X2 nos cartões de jogos para testar combinadas e calcular retorno potencial.
          </p>
        </div>
        <span className="status-text">{picks.length} seleções</span>
      </div>

      {!picks.length ? (
        <div className="empty-box">
          <Ticket size={28} />
          <h4>O boletim virtual está vazio</h4>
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
                  onClick={() =>
                    setPicks((current) => current.filter((x) => x.id !== p.id))
                  }
                  aria-label="Remover seleção"
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="slip-calc-grid">
            <div className="field-col">
              <label htmlFor="slip-stake">Stake virtual (€)</label>
              <input
                id="slip-stake"
                type="number"
                min="0.01"
                max="10000"
                step="0.5"
                value={stake}
                onChange={(e) => setStake(Math.max(0, Number(e.target.value)))}
              />
            </div>
            <div className="mini-stat">
              <span>Odd combinada</span>
              <strong className="mono-num">{totalOdds.toFixed(2)}</strong>
            </div>
            <div className="mini-stat">
              <span>Retorno potencial</span>
              <strong className="mono-num">
                {valid ? `${(stake * totalOdds).toFixed(2)} €` : "—"}
              </strong>
            </div>
            <div className="mini-stat">
              <span>Lucro potencial</span>
              <strong className="mono-num text-positive">
                {valid ? `${(stake * (totalOdds - 1)).toFixed(2)} €` : "—"}
              </strong>
            </div>
          </div>

          <div className="toolbar-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setPicks([])}
            >
              <Trash2 size={14} /> Limpar boletim
            </button>
            <span className="muted-inline">Simulação local · não é uma aposta real</span>
          </div>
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
  setPage,
}: {
  open: boolean;
  onClose: () => void;
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  setPage: (p: Page) => void;
}) {
  if (!open) return null;
  const totalOdds = picks.reduce((v, p) => v * p.odds, 1);
  const valid = Number.isFinite(stake) && stake > 0;

  return (
    <div className="drawer-overlay" role="dialog" aria-modal="true" aria-label="Boletim virtual">
      <button
        type="button"
        className="drawer-backdrop"
        aria-label="Fechar boletim"
        onClick={onClose}
      />
      <aside className="slip-drawer">
        <div className="slip-drawer-head">
          <div>
            <h3>Boletim virtual</h3>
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
                    onClick={() =>
                      setPicks((current) => current.filter((x) => x.id !== p.id))
                    }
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
              <label htmlFor="drawer-stake">Stake virtual (€)</label>
              <input
                id="drawer-stake"
                type="number"
                min="0.01"
                max="10000"
                step="0.5"
                value={stake}
                onChange={(e) => setStake(Math.max(0, Number(e.target.value)))}
              />
            </div>
            <div className="slip-drawer-totals">
              <div>
                <span>Odd combinada</span>
                <strong className="mono-num">{totalOdds.toFixed(2)}</strong>
              </div>
              <div>
                <span>Retorno potencial</span>
                <strong className="mono-num text-positive">
                  {valid ? `${(stake * totalOdds).toFixed(2)} €` : "—"}
                </strong>
              </div>
            </div>
            <div className="toolbar-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setPicks([])}
              >
                Limpar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  setPage("As minhas apostas");
                  onClose();
                }}
              >
                Abrir área de apostas
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
