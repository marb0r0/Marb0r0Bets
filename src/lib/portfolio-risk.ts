/**
 * Limites de portefólio e exposição correlacionada (P2.4).
 *
 * Complementa getExposureStatus (teto diário/semanal global) com:
 * - teto por competição
 * - teto por janela de kickoff (mesma hora local)
 * - redução de stake quando já há várias tips abertas no mesmo cluster
 */

import type { TipsterConfig } from "./tipster-engine.ts";
import { TIPSTER_STRICT } from "./tipster-engine.ts";

export type OpenRiskBet = {
  id: string;
  matchId: string;
  league?: string;
  stake: number;
  /** ISO kickoff */
  kickoff?: string;
  status?: string;
};

export type PortfolioRiskConfig = {
  /** Máx. % banca aberta na mesma liga (default 3%). */
  maxLeagueExposurePct: number;
  /** Máx. % banca em jogos com kickoff na mesma hora UTC (default 2.5%). */
  maxHourWindowExposurePct: number;
  /** Nº máximo de tips abertas na mesma liga (default 3). */
  maxOpenPerLeague: number;
  /** Fator de redução por cada tip extra no mesmo cluster (default 0.7). */
  correlationDecay: number;
};

export const DEFAULT_PORTFOLIO_RISK: PortfolioRiskConfig = {
  maxLeagueExposurePct: 0.03,
  maxHourWindowExposurePct: 0.025,
  maxOpenPerLeague: 3,
  correlationDecay: 0.7,
};

function hourBucket(iso?: string): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}-${d.getUTCHours()}`;
}

export type PortfolioGate = {
  allowed: boolean;
  /** Stake % sugerida após correlação (≤ input). */
  adjustedStakePct: number;
  reasons: string[];
  cautions: string[];
  leagueOpenStake: number;
  hourOpenStake: number;
  openInLeague: number;
};

/**
 * Avalia se uma nova tip pode ser colocada face ao portefólio aberto.
 */
export function evaluatePortfolioRisk(input: {
  bankroll: number;
  desiredStakePct: number;
  league?: string;
  kickoff?: string;
  openBets: OpenRiskBet[];
  tipster?: TipsterConfig;
  risk?: Partial<PortfolioRiskConfig>;
}): PortfolioGate {
  const cfg: PortfolioRiskConfig = { ...DEFAULT_PORTFOLIO_RISK, ...input.risk };
  const tipster = input.tipster ?? TIPSTER_STRICT;
  const reasons: string[] = [];
  const cautions: string[] = [];
  let stakePct = Math.max(0, Math.min(tipster.maxStakePct, input.desiredStakePct));

  if (!Number.isFinite(input.bankroll) || input.bankroll <= 0) {
    return {
      allowed: false,
      adjustedStakePct: 0,
      reasons,
      cautions: ["Banca inválida"],
      leagueOpenStake: 0,
      hourOpenStake: 0,
      openInLeague: 0,
    };
  }
  if (stakePct <= 0) {
    return {
      allowed: false,
      adjustedStakePct: 0,
      reasons,
      cautions: ["Stake desejada nula"],
      leagueOpenStake: 0,
      hourOpenStake: 0,
      openInLeague: 0,
    };
  }

  const open = input.openBets.filter((b) => (b.status ?? "open") === "open");
  const league = (input.league ?? "").trim();
  const bucket = hourBucket(input.kickoff);

  const sameLeague = league
    ? open.filter((b) => (b.league ?? "").trim() === league)
    : [];
  const leagueOpenStake = sameLeague.reduce((s, b) => s + (Number(b.stake) || 0), 0);
  const openInLeague = sameLeague.length;

  const sameHour = bucket
    ? open.filter((b) => hourBucket(b.kickoff) === bucket)
    : [];
  const hourOpenStake = sameHour.reduce((s, b) => s + (Number(b.stake) || 0), 0);

  const desiredStake = input.bankroll * stakePct;
  const leagueCap = input.bankroll * cfg.maxLeagueExposurePct;
  const hourCap = input.bankroll * cfg.maxHourWindowExposurePct;

  if (league && openInLeague >= cfg.maxOpenPerLeague) {
    return {
      allowed: false,
      adjustedStakePct: 0,
      reasons,
      cautions: [
        `Já existem ${openInLeague} tips abertas em ${league} (máx. ${cfg.maxOpenPerLeague}).`,
      ],
      leagueOpenStake,
      hourOpenStake,
      openInLeague,
    };
  }

  if (league && leagueOpenStake + desiredStake > leagueCap + 1e-9) {
    const room = Math.max(0, leagueCap - leagueOpenStake);
    if (room < input.bankroll * 0.002) {
      return {
        allowed: false,
        adjustedStakePct: 0,
        reasons,
        cautions: [
          `Exposição à liga ${league} esgotada (${leagueOpenStake.toFixed(2)}€ / ${(cfg.maxLeagueExposurePct * 100).toFixed(1)}%).`,
        ],
        leagueOpenStake,
        hourOpenStake,
        openInLeague,
      };
    }
    stakePct = room / input.bankroll;
    cautions.push(`Stake reduzida ao teto de liga (${(cfg.maxLeagueExposurePct * 100).toFixed(1)}%).`);
  }

  if (bucket && hourOpenStake + input.bankroll * stakePct > hourCap + 1e-9) {
    const room = Math.max(0, hourCap - hourOpenStake);
    if (room < input.bankroll * 0.002) {
      return {
        allowed: false,
        adjustedStakePct: 0,
        reasons,
        cautions: [
          `Exposição na mesma hora de kickoff esgotada (${hourOpenStake.toFixed(2)}€).`,
        ],
        leagueOpenStake,
        hourOpenStake,
        openInLeague,
      };
    }
    stakePct = Math.min(stakePct, room / input.bankroll);
    cautions.push("Stake reduzida ao teto de janela horária.");
  }

  // Correlação: cada tip extra no mesmo cluster reduz a stake
  const clusterCount = Math.max(openInLeague, sameHour.length);
  if (clusterCount >= 1) {
    const factor = Math.pow(cfg.correlationDecay, clusterCount);
    const before = stakePct;
    stakePct = stakePct * factor;
    if (stakePct < before - 1e-9) {
      cautions.push(
        `Correlação de portefólio: stake × ${factor.toFixed(2)} (${clusterCount} abertas no cluster).`
      );
    }
  }

  if (stakePct < 0.002) {
    return {
      allowed: false,
      adjustedStakePct: 0,
      reasons,
      cautions: [...cautions, "Stake residual demasiado baixa após limites de portefólio."],
      leagueOpenStake,
      hourOpenStake,
      openInLeague,
    };
  }

  reasons.push("Dentro dos limites de portefólio (liga / hora / correlação).");
  return {
    allowed: true,
    adjustedStakePct: Math.min(tipster.maxStakePct, stakePct),
    reasons,
    cautions,
    leagueOpenStake,
    hourOpenStake,
    openInLeague,
  };
}
