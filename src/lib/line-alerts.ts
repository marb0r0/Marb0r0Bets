/** Alertas de movimento de linha a partir do contexto ESPN / agentes */

export type LineMovementInput = {
  matchId: string;
  match: string;
  openHomeOdds: number | null;
  closeHomeOdds: number | null;
  openDrawOdds: number | null;
  closeDrawOdds: number | null;
  openAwayOdds: number | null;
  closeAwayOdds: number | null;
  /** Seleção tipster atual, se existir */
  tippedSide?: "1" | "X" | "2" | null;
  tippedOdds?: number | null;
};

export type LineAlert = {
  matchId: string;
  match: string;
  kind: "steam" | "reverse" | "support" | "against";
  side: "1" | "X" | "2";
  message: string;
  openOdds: number;
  closeOdds: number;
  movePct: number;
};

function move(open: number | null, close: number | null): { open: number; close: number; pct: number } | null {
  if (open === null || close === null || !Number.isFinite(open) || !Number.isFinite(close)) return null;
  if (open <= 1 || close <= 1) return null;
  return { open, close, pct: (close - open) / open };
}

/**
 * Detecta movimentos relevantes (≥ 3%).
 * - steam: odd a encurtar (dinheiro a entrar)
 * - support: odd da nossa tip a subir (mercado a dar razão / value aumenta)
 * - against: odd da nossa tip a encurtar forte
 * - reverse: movimento contrário ao lado público típico (simplificado)
 */
export function detectLineAlerts(input: LineMovementInput): LineAlert[] {
  const alerts: LineAlert[] = [];
  const sides: Array<{ side: "1" | "X" | "2"; open: number | null; close: number | null }> = [
    { side: "1", open: input.openHomeOdds, close: input.closeHomeOdds },
    { side: "X", open: input.openDrawOdds, close: input.closeDrawOdds },
    { side: "2", open: input.openAwayOdds, close: input.closeAwayOdds },
  ];

  for (const s of sides) {
    const m = move(s.open, s.close);
    if (!m) continue;
    if (Math.abs(m.pct) < 0.03) continue;

    const shortening = m.pct < 0; // odd a descer = steam no lado
    if (input.tippedSide === s.side) {
      if (shortening) {
        alerts.push({
          matchId: input.matchId,
          match: input.match,
          kind: "against",
          side: s.side,
          message: `Linha a encurtar na tua seleção (${m.open.toFixed(2)} → ${m.close.toFixed(2)}). Possível informação nova ou steam contrário ao value inicial.`,
          openOdds: m.open,
          closeOdds: m.close,
          movePct: m.pct,
        });
      } else {
        alerts.push({
          matchId: input.matchId,
          match: input.match,
          kind: "support",
          side: s.side,
          message: `Odd da tua seleção a subir (${m.open.toFixed(2)} → ${m.close.toFixed(2)}). Mercado a afastar-se — value pode estar a aumentar.`,
          openOdds: m.open,
          closeOdds: m.close,
          movePct: m.pct,
        });
      }
    } else if (shortening) {
      alerts.push({
        matchId: input.matchId,
        match: input.match,
        kind: "steam",
        side: s.side,
        message: `Steam em ${s.side}: ${m.open.toFixed(2)} → ${m.close.toFixed(2)} (${(m.pct * 100).toFixed(1)}%).`,
        openOdds: m.open,
        closeOdds: m.close,
        movePct: m.pct,
      });
    }
  }

  // Reverse simples: home encurta e away alarga (ou vice-versa) com magnitude
  const home = move(input.openHomeOdds, input.closeHomeOdds);
  const away = move(input.openAwayOdds, input.closeAwayOdds);
  if (home && away && home.pct * away.pct < 0 && Math.abs(home.pct) >= 0.03 && Math.abs(away.pct) >= 0.03) {
    alerts.push({
      matchId: input.matchId,
      match: input.match,
      kind: "reverse",
      side: home.pct < 0 ? "1" : "2",
      message: `Possível reverse line movement entre 1 e 2 (casa ${(home.pct * 100).toFixed(1)}%, fora ${(away.pct * 100).toFixed(1)}%).`,
      openOdds: home.open,
      closeOdds: home.close,
      movePct: home.pct,
    });
  }

  return alerts;
}

export function collectLineAlerts(
  items: LineMovementInput[]
): LineAlert[] {
  return items.flatMap(detectLineAlerts);
}
