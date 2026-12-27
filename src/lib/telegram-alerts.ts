/**
 * Motor puro de alertas Telegram da Marb0r0Bets (pré-jogo e ao vivo).
 * Zero dependências externas, compatível com Node 22 strip-types e Vercel Serverless.
 * Formata cartões ricos com bloco expansível (MarkdownV2 `**>...||`, Bot API 7.4+),
 * deduplicação determinística e rate limit por chat_id (respeitando ~1 msg/s do Telegram).
 */
import { MODEL_EVIDENCE } from "./model-evidence.ts";

export type TelegramFormResult = "W" | "D" | "L";

export type TelegramTeamSnapshot = {
  name: string;
  rank: number | null;
  points: number | null;
  played: number | null;
  goalsFor: number | null;
  goalsAgainst: number | null;
  /** Últimos 5 resultados ordenados do mais antigo para o mais recente (o mais recente à direita). */
  form: TelegramFormResult[];
  goalsForPerGame?: number | null;
  goalsAgainstPerGame?: number | null;
  shotsOnTargetFor?: number | null;
  shotsOnTargetAgainst?: number | null;
  venueLabel?: "em casa" | "fora" | "época";
  /** Últimos jogos terminados, o mais recente primeiro. */
  lastGames?: Array<{ opponent: string; atHome: boolean; goalsFor: number; goalsAgainst: number; result: TelegramFormResult }>;
};

export type TelegramH2HMatch = {
  dateLabel: string;
  home: string;
  score: string;
  away: string;
};

export type TelegramMatchProbs = {
  homePct: number;
  drawPct: number;
  awayPct: number;
  over15Pct: number;
  over25Pct: number;
  over35Pct: number;
  bttsPct: number;
  homeXg: number;
  awayXg: number;
  leagueAvgGoals?: number | null;
  modalScore?: string | null;
  modalScorePct?: number | null;
};

export type TelegramLiveStatRow = {
  label: string;
  home: string;
  away: string;
};

export type TelegramRichContext = {
  homeTeam?: TelegramTeamSnapshot | null;
  awayTeam?: TelegramTeamSnapshot | null;
  h2h?: TelegramH2HMatch[];
  probs?: TelegramMatchProbs | null;
  book?: string | null;
  thesis?: string | null;
  liveStats?: TelegramLiveStatRow[];
  /** Golos esperados até agora e domínio recente, quando a ESPN publica as jogadas. */
  /** Surpresas no onze oficial, uma frase por equipa. */
  novidades?: string[];
  /** O que cada equipa tem criado e permitido. */
  perfis?: string[];
  pressure?: { xg: { home: number; away: number }; note: string | null } | null;
  minFairOdds?: number | null;
  stakeUnits?: number | null;
};

export type TelegramAlertCandidate = {
  pickId: string;
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  market: string;
  selection: string;
  odds: number;
  probability: number;
  edge: number;
  expectedValue: number;
  historicalMatches: number;
  grade: "A+" | "A" | "B" | "C";
  degraded?: boolean;
  alternativeLine?: string | null;
  book?: string | null;
  context?: TelegramRichContext;
};

export type TelegramSubscriberPrefs = {
  chatId: string;
  active: boolean;
  preMatch: boolean;
  live: boolean;
  minEv: number;
  leagues: string[];
  updatedAt: string;
  /** Só para os cartões ao vivo: desportos que não quer, campeonatos de futebol e resumo do dia. */
  semDesportos?: string[];
  ligas?: "todas" | "grandes" | "portugal";
  resumo?: boolean;
};

export type TelegramAlertFilterOptions = {
  minEdge?: number;
  minEv?: number;
  minHistoricalMatches?: number;
  maxPicks?: number;
  sentKeys?: Set<string> | Record<string, number>;
  allowedLeagues?: string[];
};

export type TelegramLiveEventInput = {
  eventId: string;
  matchId: string;
  match: string;
  league: string;
  minute: number;
  score: string;
  market: string;
  selection: string;
  modelProb: number;
  oldOdds: number;
  newOdds: number;
  minEdge?: number;
  minEv?: number;
  context?: TelegramRichContext;
};

export type LiveMovementEvaluation = {
  shouldAlert: boolean;
  edge: number;
  oldEv: number;
  newEv: number;
  oddsDeltaPct: number;
  reason: string;
};

export type TelegramPreLiveReading = {
  matchId: string;
  league: string;
  match: string;
  kickoff: string;
  pickLabel: string;
  safeLine: string | null;
  odd: number;
  fairProbPct: number;
  modelProbPct: number;
  xgHome: number;
  xgAway: number;
  over25Pct: number;
  bttsPct: number;
  book: string | null;
  historicalMatches: number;
  /** Previsão 1X2 publicada, em percentagem. */
  probabilities?: { home: number; draw: number; away: number };
  agentSnapshot?: Partial<Record<string, number>>;
  context?: TelegramRichContext;
};

export type TelegramLiveReading = {
  matchId: string;
  league: string;
  match: string;
  minute: number;
  score: string;
  detail: string;
  trendLabel: string;
  confidenceLabel: string;
  over25Pct: number;
  bttsPct: number;
  liveOdds: { home: number; draw: number; away: number } | null;
  historicalMatches: number;
  eventBadge?: string;
  nextCallLabel?: string | null;
  nextCallReason?: string | null;
  liveProbPct?: { home: number; draw: number; away: number } | null;
  remainingXg?: { home: number; away: number } | null;
  momentumNote?: string | null;
  varFreezeAlert?: boolean;
  trustGrade?: "Baixa" | "Moderada" | "Elevada";
  context?: TelegramRichContext;
};

const MAX_TELEGRAM_MSG_CHARS = 3950;
const DIVIDER = "───────────────";

/** Escapa todos os caracteres reservados do modo MarkdownV2 oficial do Telegram. */
export function escapeTelegramMarkdownV2(input: string): string {
  return String(input ?? "").replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, "\\$1");
}

export function isValidPublicHttpUrl(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") return null;
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function computeAlertDedupeKey(
  kind: "pre" | "live",
  entityId: string,
  market: string
): string {
  const cleanId = String(entityId ?? "").trim().toLowerCase().slice(0, 80);
  const cleanMarket = String(market ?? "").trim().toLowerCase().slice(0, 60);
  return `${kind}:${cleanId}:${cleanMarket}`;
}

function hasKey(
  sentKeys: Set<string> | Record<string, number> | undefined,
  key: string
): boolean {
  if (!sentKeys) return false;
  if (sentKeys instanceof Set) return sentKeys.has(key);
  return typeof sentKeys[key] === "number" && Number.isFinite(sentKeys[key]);
}

/** Converte lista de resultados W/D/L em círculos coloridos (🟢🟡🔴). */
export function formatFormDots(form: TelegramFormResult[]): string {
  if (!Array.isArray(form) || form.length === 0) return "";
  return form
    .slice(-5)
    .map((res) => (res === "W" ? "🟢" : res === "D" ? "🟡" : "🔴"))
    .join("");
}

/** Barra visual de 5 blocos proporcional ao EV (ex.: +6.3% → ■■□□□). */
export function formatValueBar(expectedValue: number): string {
  const evPct = expectedValue * 100;
  let filled = 1;
  if (evPct >= 14) filled = 5;
  else if (evPct >= 10) filled = 4;
  else if (evPct >= 7) filled = 3;
  else if (evPct >= 4) filled = 2;
  else if (evPct < 1.5) filled = 0;
  return "■".repeat(filled) + "□".repeat(5 - filled);
}

/**
 * Formata um bloco expansível nativo do Telegram (Bot API 7.4+ MarkdownV2).
 * Cada linha já deve vir com a formatação MarkdownV2 pretendida.
 */
export function formatExpandableQuote(lines: string[]): string {
  if (!lines.length) return "";
  const cleaned = [...lines];
  while (cleaned.length > 0 && cleaned[0] === "") cleaned.shift();
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === "") cleaned.pop();
  if (!cleaned.length) return "";
  return cleaned
    .map((line, idx) => {
      const prefix = idx === 0 ? "**>" : ">";
      const suffix = idx === cleaned.length - 1 ? "||" : "";
      return `${prefix}${line}${suffix}`;
    })
    .join("\n");
}

/** Formata data/hora em português europeu e fuso horário de Lisboa (ex.: "Seg 21/12 às 20:15"). */
export function formatKickoffLisbon(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  try {
    const weekday = d
      .toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "short" })
      .replace(/\./g, "");
    const wk = weekday.charAt(0).toUpperCase() + weekday.slice(1);
    const dayMonth = d.toLocaleDateString("pt-PT", {
      timeZone: "Europe/Lisbon",
      day: "2-digit",
      month: "2-digit",
    });
    const time = d.toLocaleTimeString("pt-PT", {
      timeZone: "Europe/Lisbon",
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${wk} ${dayMonth} às ${time}`;
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function buildAnalysisLines(context: TelegramRichContext | undefined): string[] {
  if (!context) return [];
  const e = escapeTelegramMarkdownV2;
  const sections: string[][] = [];

  // 1. Classificação e forma
  const teamLines: string[] = [];
  for (const t of [context.homeTeam, context.awayTeam]) {
    if (!t) continue;
    const parts: string[] = [];
    if (typeof t.rank === "number" && t.rank > 0) parts.push(`*${e(`${t.rank}.º`)}*`);
    if (typeof t.points === "number") parts.push(`*${e(`${t.points} pts`)}*`);
    if (typeof t.goalsFor === "number" && typeof t.goalsAgainst === "number") {
      parts.push(e(`${t.goalsFor}-${t.goalsAgainst}`));
    }
    const dots = formatFormDots(t.form);
    if (dots) parts.push(dots);
    if (parts.length > 0) {
      teamLines.push(`${e(t.name)}: ${parts.join(" · ")}`);
    }
  }
  if (teamLines.length > 0) {
    sections.push([
      `📋 *${e("Classificação e forma")}* _${e("(últimos 5, o mais recente à direita)")}_`,
      ...teamLines,
    ]);
  }

  // Últimos resultados
  const gameLines = [context.homeTeam, context.awayTeam].flatMap((t) => {
    const games = t?.lastGames?.slice(0, 5) ?? [];
    if (!t || !games.length) return [];
    return [
      `*${e(t.name)}*`,
      ...games.map((g) => {
        const dot = g.result === "W" ? "🟢" : g.result === "D" ? "🟡" : "🔴";
        return `${dot} *${e(`${g.goalsFor}-${g.goalsAgainst}`)}* ${e(`${g.opponent} (${g.atHome ? "casa" : "fora"})`)}`;
      }),
    ];
  });
  if (gameLines.length > 0) {
    sections.push([`🗓 *${e("Últimos 5 jogos")}* _${e("(o mais recente primeiro)")}_`, ...gameLines]);
  }

  if (context.perfis?.length) {
    sections.push([`🧭 *${e("O que têm feito em campo")}*`, ...context.perfis.map((line) => e(line))]);
  }

  // 2. Estatísticas ao vivo (quando em jogo)
  if (Array.isArray(context.liveStats) && context.liveStats.length > 0) {
    sections.push([
      `⚡ *${e("Estatísticas ao vivo")}*`,
      ...context.liveStats.slice(0, 6).map(
        (row) => `${e(row.label)}: *${e(row.home)}* ${e("—")} *${e(row.away)}*`
      ),
    ]);
  }

  // 3. Esta época, por jogo
  const seasonLines: string[] = [];
  for (const t of [context.homeTeam, context.awayTeam]) {
    if (!t) continue;
    const hasGoals =
      typeof t.goalsForPerGame === "number" && typeof t.goalsAgainstPerGame === "number";
    const hasSot =
      typeof t.shotsOnTargetFor === "number" && typeof t.shotsOnTargetAgainst === "number";
    if (!hasGoals && !hasSot) continue;
    const venue = t.venueLabel ? ` ${t.venueLabel}` : "";
    const gamesTag = typeof t.played === "number" && t.played > 0 ? ` (${t.played} j)` : "";
    const metrics: string[] = [];
    if (hasGoals) {
      metrics.push(
        `golos ${t.goalsForPerGame!.toFixed(1)} marcados / ${t.goalsAgainstPerGame!.toFixed(1)} sofridos`
      );
    }
    if (hasSot) {
      metrics.push(
        `remates à baliza ${t.shotsOnTargetFor!.toFixed(1)} feitos / ${t.shotsOnTargetAgainst!.toFixed(1)} sofridos`
      );
    }
    seasonLines.push(e(`${t.name}${venue}${gamesTag}: ${metrics.join(" · ")}`));
  }
  if (seasonLines.length > 0) {
    sections.push([`📈 *${e("Esta época, por jogo")}*`, ...seasonLines]);
  }

  // 4. Confronto direto (últimos jogos)
  if (Array.isArray(context.h2h) && context.h2h.length > 0) {
    sections.push([
      `🔄 *${e("Confronto direto")}* _${e("(últimos jogos)")}_`,
      ...context.h2h.slice(0, 4).map(
        (g) => `${e(g.dateLabel)} ${e(g.home)} *${e(g.score)}* ${e(g.away)}`
      ),
    ]);
  }

  // 5. Probabilidades do modelo
  if (context.probs) {
    const p = context.probs;
    const live = Boolean(context.liveStats?.length);
    const probLines = [
      `🎯 *${e(live ? "O que se esperava antes do jogo" : "Probabilidades")}*`,
      `1 *${e(`${Math.round(p.homePct)}%`)}* · X *${e(`${Math.round(p.drawPct)}%`)}* · 2 *${e(`${Math.round(p.awayPct)}%`)}*`,
      `${e("Mais de")} 1\\.5 *${e(`${Math.round(p.over15Pct)}%`)}* · 2\\.5 *${e(`${Math.round(p.over25Pct)}%`)}* · 3\\.5 *${e(`${Math.round(p.over35Pct)}%`)}*`,
      `${e("Ambas marcam")} *${e(`${Math.round(p.bttsPct)}%`)}*`,
    ];
    const xgLine = `${e("Golos esperados")} *${e(p.homeXg.toFixed(2))} — ${e(p.awayXg.toFixed(2))}*`;
    const modalPart =
      p.modalScore && typeof p.modalScorePct === "number"
        ? ` · ${e("resultado mais provável")} *${e(p.modalScore)}* \\(${e(`${Math.round(p.modalScorePct)}%`)}\\)`
        : "";
    probLines.push(`${xgLine}${modalPart}`);
    sections.push(probLines);
  }

  const flat: string[] = [];
  sections.forEach((sec, idx) => {
    if (idx > 0) flat.push("");
    flat.push(...sec);
  });
  return flat;
}

function buildDynamicThesisPt(params: {
  isValue: boolean;
  odds: number;
  modelProbPct: number;
  impliedProbPct: number;
  evPct?: number;
  context?: TelegramRichContext;
}): string {
  if (params.context?.thesis) return params.context.thesis;
  const sentences: string[] = [];
  const p = params.context?.probs;
  if (p) {
    const totalXg = p.homeXg + p.awayXg;
    if (typeof p.leagueAvgGoals === "number" && p.leagueAvgGoals > 0) {
      const cmp =
        totalXg < p.leagueAvgGoals - 0.15
          ? `abaixo da média da liga (${p.leagueAvgGoals.toFixed(1)})`
          : totalXg > p.leagueAvgGoals + 0.15
            ? `acima da média da liga (${p.leagueAvgGoals.toFixed(1)})`
            : `em linha com a média da liga (${p.leagueAvgGoals.toFixed(1)})`;
      sentences.push(`Esperam-se ${totalXg.toFixed(1)} golos, ${cmp}.`);
    } else {
      sentences.push(`Projeção total do modelo: ${totalXg.toFixed(1)} golos esperados.`);
    }
  }
  const h = params.context?.homeTeam;
  const a = params.context?.awayTeam;
  if (
    h &&
    a &&
    typeof h.shotsOnTargetAgainst === "number" &&
    typeof a.shotsOnTargetFor === "number"
  ) {
    sentences.push(
      `O ${h.name} sofre ${h.shotsOnTargetAgainst.toFixed(1)} remates à baliza por jogo e o ${a.name} cria ${a.shotsOnTargetFor.toFixed(1)}.`
    );
  } else if (
    h &&
    a &&
    typeof h.goalsForPerGame === "number" &&
    typeof a.goalsForPerGame === "number"
  ) {
    sentences.push(
      `${h.name} marca ${h.goalsForPerGame.toFixed(1)}/j (sofre ${(h.goalsAgainstPerGame ?? 0).toFixed(1)}) e ${a.name} marca ${a.goalsForPerGame.toFixed(1)}/j (sofre ${(a.goalsAgainstPerGame ?? 0).toFixed(1)}).`
    );
  }
  if (params.isValue && typeof params.evPct === "number") {
    sentences.push(
      `O modelo dá ${Math.round(params.modelProbPct)}% a esta aposta e a odd ${params.odds.toFixed(2)} implica só ${Math.round(params.impliedProbPct)}%, daí o valor de +${params.evPct.toFixed(1)}%.`
    );
  } else {
    sentences.push(
      `A odd ${params.odds.toFixed(2)} implica ${Math.round(params.impliedProbPct)}% sem margem; leitura informativa para acompanhar antes do pontapé de saída.`
    );
  }
  return sentences.join(" ");
}

function clampTelegramLength(text: string): string {
  if (text.length <= MAX_TELEGRAM_MSG_CHARS) return text;
  const cut = text.slice(0, MAX_TELEGRAM_MSG_CHARS - 12);
  // Ensure expandable quote stays closed if truncated inside one
  const hasOpenQuote = cut.includes("**>") && !cut.trimEnd().endsWith("||");
  return hasOpenQuote ? `${cut.replace(/[\s>\\]+$/, "")}\\.\\.\\.||` : `${cut.replace(/\\$/, "")}`;
}

function computeQuarterKellyUnits(probability: number, odds: number): number | null {
  // Sem vantagem comprovada fora da amostra não se sugere quantia (ver model-evidence.ts)
  if (!MODEL_EVIDENCE.validated) return null;
  if (!Number.isFinite(probability) || !Number.isFinite(odds) || odds <= 1) return null;
  const b = odds - 1;
  const q = 1 - probability;
  const fullKelly = (b * probability - q) / b;
  if (fullKelly <= 0) return null;
  // ¼-Kelly scaled to 100u bankroll, capped responsibly at 3.0u
  const units = Math.min(3, Math.max(0.25, fullKelly * 0.25 * 100));
  return Number(units.toFixed(2));
}

function formatSelectionHeading(selection: string, market: string): string {
  const cleanSel = String(selection ?? "").trim();
  const cleanMkt = String(market ?? "").trim();
  const selLower = cleanSel.toLowerCase();
  const mktLower = cleanMkt.toLowerCase();
  if (!cleanMkt || selLower.includes(mktLower)) {
    return cleanSel.toUpperCase();
  }
  if (
    (/^(over|under)\s+\d/i.test(cleanMkt) && /(mais de|menos de)\s+\d/i.test(cleanSel)) ||
    (/^btts/i.test(cleanMkt) && /ambas/i.test(cleanSel))
  ) {
    return cleanSel.toUpperCase();
  }
  if (cleanMkt === "1" || cleanMkt === "X" || cleanMkt === "2") {
    return `${cleanSel.toUpperCase()} (${cleanMkt})`;
  }
  return `${cleanSel.toUpperCase()} · ${cleanMkt.toUpperCase()}`;
}

/**
 * Aplica os quality gates, deduplica, ordena por EV decrescente e limita o digest.
 * Regra de ouro: zero spam e zero picks frágeis.
 */
export function filterAlertCandidates(
  candidates: TelegramAlertCandidate[],
  options: TelegramAlertFilterOptions = {}
): TelegramAlertCandidate[] {
  const minEdge = options.minEdge ?? 0.03;
  const minEv = options.minEv ?? 0.02;
  const minMatches = options.minHistoricalMatches ?? 30;
  const maxPicks = Math.max(1, Math.min(10, Math.floor(options.maxPicks ?? 5)));
  const leagueFilter =
    options.allowedLeagues && options.allowedLeagues.length > 0
      ? new Set(options.allowedLeagues.map((l) => l.trim().toLowerCase()))
      : null;

  const seenInBatch = new Set<string>();
  const valid = candidates.filter((c) => {
    if (!c || c.degraded) return false;
    if (c.grade === "C") return false;
    if (!Number.isFinite(c.odds) || c.odds <= 1.05 || c.odds > 15) return false;
    if (!Number.isFinite(c.probability) || c.probability <= 0 || c.probability >= 1) return false;
    if (!Number.isFinite(c.edge) || c.edge < minEdge) return false;
    if (!Number.isFinite(c.expectedValue) || c.expectedValue < minEv) return false;
    if (!Number.isFinite(c.historicalMatches) || c.historicalMatches < minMatches) return false;
    if (leagueFilter && !leagueFilter.has(c.league.trim().toLowerCase())) return false;
    const key = computeAlertDedupeKey("pre", c.matchId || c.pickId, c.market);
    if (hasKey(options.sentKeys, key) || seenInBatch.has(key)) return false;
    seenInBatch.add(key);
    return true;
  });

  valid.sort((a, b) => b.expectedValue - a.expectedValue || b.edge - a.edge);
  return valid.slice(0, maxPicks);
}

/**
 * Reavalia um movimento de odd ao vivo antes de disparar alerta:
 * só alerta se o EV e edge continuarem acima dos quality gates APÓS o movimento.
 */
export function evaluateLiveOddsMovement(input: TelegramLiveEventInput): LiveMovementEvaluation {
  const minEdge = input.minEdge ?? 0.03;
  const minEv = input.minEv ?? 0.02;
  if (
    !Number.isFinite(input.modelProb) ||
    input.modelProb <= 0 ||
    input.modelProb >= 1 ||
    !Number.isFinite(input.oldOdds) ||
    input.oldOdds <= 1 ||
    !Number.isFinite(input.newOdds) ||
    input.newOdds <= 1
  ) {
    return {
      shouldAlert: false,
      edge: 0,
      oldEv: 0,
      newEv: 0,
      oddsDeltaPct: 0,
      reason: "Dados inválidos no evento ao vivo.",
    };
  }

  const oldEv = Number((input.modelProb * input.oldOdds - 1).toFixed(4));
  const newEv = Number((input.modelProb * input.newOdds - 1).toFixed(4));
  const fairImplied = 1 / input.newOdds;
  const edge = Number((input.modelProb - fairImplied).toFixed(4));
  const oddsDeltaPct = Number((((input.newOdds - input.oldOdds) / input.oldOdds) * 100).toFixed(1));

  if (newEv < minEv || edge < minEdge) {
    return {
      shouldAlert: false,
      edge,
      oldEv,
      newEv,
      oddsDeltaPct,
      reason: `Após o movimento, EV (${(newEv * 100).toFixed(1)}%) ou edge (${(edge * 100).toFixed(1)} pp) ficou abaixo do gate.`,
    };
  }

  return {
    shouldAlert: true,
    edge,
    oldEv,
    newEv,
    oddsDeltaPct,
    reason: `Edge mantido (+${(edge * 100).toFixed(1)} pp · EV +${(newEv * 100).toFixed(1)}%).`,
  };
}

function gradeLabelPt(grade: TelegramAlertCandidate["grade"]): string {
  if (grade === "A+" || grade === "A") return "ALTA";
  if (grade === "B") return "MÉDIA";
  return "BAIXA";
}

function numBadge(index: number): string {
  const badges = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
  return badges[index] ?? `${index + 1}.`;
}

/**
 * Formata um cartão individual premium de pick de VALOR pré-jogo
 * com bloco expansível nativo `🔎 Análise completa (toca para abrir)`.
 */
export function formatSinglePickCard(
  pick: TelegramAlertCandidate,
  options: { appUrl?: string | null } = {}
): string {
  const e = escapeTelegramMarkdownV2;
  const impliedPct = (1 / pick.odds) * 100;
  const modelPct = pick.probability * 100;
  const evPct = pick.expectedValue * 100;
  const minOdd =
    typeof pick.context?.minFairOdds === "number" && pick.context.minFairOdds > 1
      ? pick.context.minFairOdds
      : Math.ceil((1.015 / Math.max(0.01, pick.probability)) * 100) / 100;
  const stakeUnits =
    typeof pick.context?.stakeUnits === "number" && pick.context.stakeUnits > 0
      ? pick.context.stakeUnits
      : computeQuarterKellyUnits(pick.probability, pick.odds);
  const book = pick.book ?? pick.context?.book ?? "Mercado";
  const kickoffLabel = formatKickoffLisbon(pick.kickoff);

  const lines: string[] = [
    `⚽ *${e(pick.match)}*`,
    `🏆 ${e(pick.league)} · 🕐 ${e(kickoffLabel)}`,
    e(DIVIDER),
    `🎯 *${e(formatSelectionHeading(pick.selection, pick.market))}*`,
    `💰 Odd *${e(pick.odds.toFixed(2))}* · ${e(book)} · ${e("Mín.")} *${e(minOdd.toFixed(2))}*`,
  ];

  if (stakeUnits !== null) {
    lines.push(`💵 *${e(stakeUnits.toFixed(2).replace(".", ","))} u* _${e("(¼-Kelly)")}_ · Valor *${e(`+${evPct.toFixed(1)}%`)}* ${formatValueBar(pick.expectedValue)}`);
  } else {
    lines.push(`📊 Valor *${e(`+${evPct.toFixed(1)}%`)}* ${formatValueBar(pick.expectedValue)}`);
  }

  lines.push(`   ${e(`modelo ${Math.round(modelPct)}% vs implícita ${Math.round(impliedPct)}%`)}`);

  if (pick.alternativeLine) {
    lines.push(`🛡 ${e(pick.alternativeLine)}`);
  }

  const analysisLines = buildAnalysisLines(pick.context);
  if (analysisLines.length > 0) {
    lines.push(
      "",
      `🔎 *${e("Análise completa")}* _${e("(toca para abrir)")}_`,
      formatExpandableQuote(analysisLines)
    );
  }

  const safeUrl = isValidPublicHttpUrl(options.appUrl);
  const footerParts = [`MARB0R0BETS · ${gradeLabelPt(pick.grade)}`];
  if (safeUrl) footerParts.push(safeUrl);
  lines.push("", `_${e(footerParts.join(" · "))}_`);

  return clampTelegramLength(lines.join("\n"));
}

/**
 * Formata um cartão individual de prognóstico pré-live (Tier 2 — leitura de mercado + modelo).
 * Mantém a mesma qualidade visual, mas rotulado de forma 100% honesta (sem fingir EV/stake).
 */
export function formatPreLiveReadingCard(
  reading: TelegramPreLiveReading,
  options: { appUrl?: string | null } = {}
): string {
  const e = escapeTelegramMarkdownV2;
  const book = reading.book ?? reading.context?.book ?? "Mercado";
  const kickoffLabel = formatKickoffLisbon(reading.kickoff);
  const fairOddRef = reading.fairProbPct > 1 ? 100 / reading.fairProbPct : reading.odd;

  const lines: string[] = [
    `⚽ *${e(reading.match)}*`,
    `🏆 ${e(reading.league)} · 🕐 ${e(kickoffLabel)}`,
    e(DIVIDER),
    `🎯 *${e(reading.pickLabel.toUpperCase())}* · *${e(`${Math.round(reading.fairProbPct)}%`)}*`,
    `💰 Odd *${e(reading.odd.toFixed(2))}* · ${e(book)} · ${e("só compensa acima de")} *${e(fairOddRef.toFixed(2))}*`,
  ];

  if (reading.safeLine) {
    lines.push(`🛡 ${e(`Mais segura: ${reading.safeLine}`)}`);
  }
  const p = reading.probabilities;
  if (p) {
    lines.push(`📊 1 *${e(`${Math.round(p.home)}%`)}* · X *${e(`${Math.round(p.draw)}%`)}* · 2 *${e(`${Math.round(p.away)}%`)}*`);
  }
  lines.push(
    `📈 ${e("Golos esperados")} *${e(reading.xgHome.toFixed(1))}—${e(reading.xgAway.toFixed(1))}* · ${e("+2.5")} *${e(`${Math.round(reading.over25Pct)}%`)}* · ${e("ambas marcam")} *${e(`${Math.round(reading.bttsPct)}%`)}*`
  );
  if (reading.historicalMatches > 0) {
    lines.push(`🤖 ${e(`Só o nosso modelo dava ${Math.round(reading.modelProbPct)}%${Math.abs(reading.modelProbPct - reading.fairProbPct) >= 12 ? ": discorda do mercado, joga com cautela" : ""}`)}`);
  }

  for (const line of reading.context?.novidades ?? []) lines.push(`🔁 ${e(line)}`);

  const analysisLines = buildAnalysisLines(reading.context);
  if (analysisLines.length > 0) {
    lines.push(
      "",
      `🔎 *${e("Análise completa")}* _${e("(toca para abrir)")}_`,
      formatExpandableQuote(analysisLines)
    );
  }

  const safeUrl = isValidPublicHttpUrl(options.appUrl);
  const footer = ["PROGNÓSTICO PRÉ-LIVE", "sem stake sugerido"];
  if (safeUrl) footer.push(safeUrl);
  lines.push("", `_${e(footer.join(" · "))}_`);

  return clampTelegramLength(lines.join("\n"));
}

/** Formata o digest pré-jogo em MarkdownV2 seguro para o Telegram. */
export function formatPreMatchDigest(
  picks: TelegramAlertCandidate[],
  options: { nowIso?: string; appUrl?: string | null } = {}
): string {
  if (picks.length === 1) {
    return formatSinglePickCard(picks[0], { appUrl: options.appUrl });
  }
  const e = escapeTelegramMarkdownV2;
  const dateLabel = options.nowIso
    ? new Date(options.nowIso).toLocaleString("pt-PT", {
        timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : new Date().toLocaleString("pt-PT", {
        timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

  const lines: string[] = [
    `*${e("MARB0R0BETS · PRÉ-JOGO")}*`,
    `_${e(dateLabel)}_`,
    e(DIVIDER),
    "",
  ];

  picks.forEach((p, idx) => {
    const evStr = `${p.expectedValue >= 0 ? "+" : ""}${(p.expectedValue * 100).toFixed(1)}%`;
    const edgeStr = `${p.edge >= 0 ? "+" : ""}${(p.edge * 100).toFixed(1)}pp`;
    lines.push(`${numBadge(idx)} *${e(p.match)}* · ${e(p.league)}`);
    lines.push(`   🎯 *${e(formatSelectionHeading(p.selection, p.market))}*`);
    lines.push(
      `   💰 Odd *${e(p.odds.toFixed(2))}* · 📊 Valor *${e(evStr)}* ${formatValueBar(p.expectedValue)} · Edge ${e(edgeStr)}`
    );
    lines.push(
      `   ${e(`Confiança: ${gradeLabelPt(p.grade)}`)}${p.alternativeLine ? ` · ${e(`Alt: ${p.alternativeLine}`)}` : ""}`
    );
    lines.push("");
  });

  const avgEv =
    picks.length > 0
      ? picks.reduce((sum, p) => sum + p.expectedValue, 0) / picks.length
      : 0;
  lines.push(
    `${e(`${picks.length} ${picks.length === 1 ? "pick" : "picks"} · EV médio +${(avgEv * 100).toFixed(1)}%`)}`
  );
  const safeUrl = isValidPublicHttpUrl(options.appUrl);
  if (safeUrl) {
    lines.push(`Abrir app: ${e(safeUrl)}`);
  }
  lines.push(`_${e("Verificar odd antes de apostar. Para silenciar: /stop")}_`);
  return clampTelegramLength(lines.join("\n"));
}

/** Formata um alerta de valor ao vivo em MarkdownV2 seguro para o Telegram. */
export function formatLiveEdgeAlert(
  event: TelegramLiveEventInput,
  evalResult: LiveMovementEvaluation,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const moveWord = event.newOdds >= event.oldOdds ? "subiu" : "desceu";
  const minOdd = Math.ceil((1.015 / Math.max(0.01, event.modelProb)) * 100) / 100;
  const stakeUnits = computeQuarterKellyUnits(event.modelProb, event.newOdds);
  const lines = [
    `🔴 *${e(`AO VIVO · ${event.minute}'`)}* — *${e(event.score)}*`,
    `⚽ *${e(event.match)}*`,
    `🏆 ${e(event.league)}`,
    e(DIVIDER),
    "",
    `🎯 *${e(formatSelectionHeading(event.selection, event.market))}*`,
    `💰 Odd *${e(event.newOdds.toFixed(2))}* _${e(`(${moveWord} ${event.oldOdds.toFixed(2)} → ${event.newOdds.toFixed(2)})`)}_`,
    `🛑 ${e("Só aposta se a odd estiver")} *≥ ${e(minOdd.toFixed(2))}*`,
  ];
  if (stakeUnits !== null) {
    lines.push(`💵 Stake: *${e(stakeUnits.toFixed(2).replace(".", ","))} u* _${e("(¼-Kelly)")}_`);
  }
  lines.push(
    `📊 ${e("Diferença para o modelo")} *${e(`+${(evalResult.newEv * 100).toFixed(1)}%`)}* _${e("(sinal por validar, sem stake)")}_`,
    `   ${e(`modelo ${Math.round(event.modelProb * 100)}% vs casa de apostas ${Math.round(100 / event.newOdds)}% (edge +${(evalResult.edge * 100).toFixed(1)} pp)`)}`
  );

  const analysisLines = buildAnalysisLines(event.context);
  if (analysisLines.length > 0) {
    lines.push(
      "",
      `🔎 *${e("Análise completa")}* _${e("(toca para abrir)")}_`,
      formatExpandableQuote(analysisLines)
    );
  }

  lines.push("", `_${e("Janela curta — confirmar estado do jogo e odd atual antes de apostar.")}_`);
  const safeUrl = isValidPublicHttpUrl(appUrl);
  if (safeUrl) {
    lines.push(`_${e(`MARB0R0BETS · ${safeUrl}`)}_`);
  }
  return clampTelegramLength(lines.join("\n"));
}

/** Formata prognósticos pré-live (lista compacta usada quando enviado em lote). */
export function formatPreLiveRadarDigest(
  readings: TelegramPreLiveReading[],
  options: { nowIso?: string; appUrl?: string | null } = {}
): string {
  if (readings.length === 1) {
    return formatPreLiveReadingCard(readings[0], { appUrl: options.appUrl });
  }
  const e = escapeTelegramMarkdownV2;
  const dateLabel = options.nowIso
    ? new Date(options.nowIso).toLocaleString("pt-PT", {
        timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : new Date().toLocaleString("pt-PT", {
        timeZone: "Europe/Lisbon",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });

  const lines: string[] = [
    `*${e("MARB0R0BETS · PROGNÓSTICOS PRÉ-LIVE")}*`,
    `_${e(dateLabel)} · ${e("leitura de mercado + modelo")}_`,
    e(DIVIDER),
    "",
  ];

  readings.forEach((r, idx) => {
    const kickoffLabel = formatKickoffLisbon(r.kickoff);
    const totalXg = r.xgHome + r.xgAway;
    lines.push(`${numBadge(idx)} *${e(r.match)}*`);
    lines.push(`   🏆 ${e(r.league)} · 🕐 ${e(kickoffLabel)}`);
    lines.push(
      `   🎯 *${e(r.pickLabel)}* @ *${e(r.odd.toFixed(2))}* \\(${e(`mercado justo ${Math.round(r.fairProbPct)}%`)}\\)`
    );
    if (r.safeLine) lines.push(`   🛡 ${e(r.safeLine)}`);
    lines.push(
      `   📈 ${e(`xG ${totalXg.toFixed(2)} · Over 2.5 ${Math.round(r.over25Pct)}% · BTTS ${Math.round(r.bttsPct)}%`)}`
    );
    lines.push(
      `   _${e(`Casa: ${r.book ?? "Mercado"} · Amostra: ${r.historicalMatches} jogos`)}_`
    );
    lines.push("");
  });

  const safeUrl = isValidPublicHttpUrl(options.appUrl);
  if (safeUrl) lines.push(`Abrir app: ${e(safeUrl)}`);
  lines.push(
    `_${e("Leitura informativa de pré-live (ainda sem edge estatístico confirmado). Pede /picks ou /live a qualquer momento.")}_`
  );
  return clampTelegramLength(lines.join("\n"));
}

/** Formata o cabeçalho do cartaz diário enviado às 00:01 (Europe/Lisbon). */
export function formatDailySlateHeader(params: {
  dateLabel: string;
  totalMatches: number;
  valueCount: number;
  appUrl?: string | null;
}): string {
  const e = escapeTelegramMarkdownV2;
  const safeUrl = isValidPublicHttpUrl(params.appUrl);
  const lines = [
    `📅 *${e(`MARB0R0BETS · CARTAZ DO DIA · ${params.dateLabel}`)}*`,
    e(DIVIDER),
    `⚽ ${e(`Hoje encontrei ${params.totalMatches} ${params.totalMatches === 1 ? "jogo" : "jogos"} com odds reais nas ligas monitorizadas.`)}`,
    params.valueCount > 0
      ? `📊 ${e(`${params.valueCount} com valor confirmado + leituras pré-live dos restantes.`)}`
      : `📊 ${e("A enviar um cartão individual por cada jogo (ao vivo acompanho pontapé de saída, golos, expulsões e GREEN/RED).")}`,
  ];
  if (safeUrl) lines.push(`_${e(safeUrl)}_`);
  return clampTelegramLength(lines.join("\n"));
}

/** Formata leitura/prognóstico ao vivo com marcador, minuto, evento e prognóstico do que pode acontecer a seguir. */
export function formatLiveReadingAlert(
  reading: TelegramLiveReading,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const heading = reading.eventBadge
    ? `${reading.eventBadge}${reading.minute > 0 ? ` · ${reading.minute}'` : ""}`
    : `AO VIVO${reading.minute > 0 ? ` · ${reading.minute}'` : ""}`;
  const icon = reading.eventBadge?.includes("EXPULS")
    ? "🚨"
    : reading.eventBadge?.includes("GOLO")
      ? "⚽"
      : "🔴";
  const lines = [
    `${icon} *${e(heading)}* — *${e(reading.score)}*`,
    `⚽ *${e(reading.match)}*`,
    `🏆 ${e(reading.league)}`,
    e(DIVIDER),
    "",
  ];

  if (reading.nextCallLabel) {
    lines.push(`🎯 *${e(`Prognóstico: ${reading.nextCallLabel.toUpperCase()}`)}*`);
    if (reading.nextCallReason) {
      lines.push(`💡 ${e(reading.nextCallReason)}`);
    }
    lines.push("");
  }

  if (reading.varFreezeAlert) {
    lines.push(`⚠️ *${e("Pausa/revisão VAR ativa — aguardar confirmação antes de entrar.")}*`, "");
  }

  lines.push(
    `📊 ${e(reading.trendLabel)} _${e(`(${reading.confidenceLabel}${reading.trustGrade ? ` · confiança ${reading.trustGrade}` : ""})`)}_`,
    ...(reading.liveProbPct
      ? [
          `🧮 ${e("Resultado final:")} 1 *${e(`${Math.round(reading.liveProbPct.home)}%`)}* · X *${e(`${Math.round(reading.liveProbPct.draw)}%`)}* · 2 *${e(`${Math.round(reading.liveProbPct.away)}%`)}*`,
        ]
      : []),
    ...(reading.remainingXg
      ? [
          `⚡ ${e(`Golos que ainda se esperam: ${reading.remainingXg.home.toFixed(1)} — ${reading.remainingXg.away.toFixed(1)}`)}`,
        ]
      : []),
    ...(reading.context?.pressure
      ? [`🥅 ${e(`Golos esperados até agora: ${reading.context.pressure.xg.home.toFixed(1)} — ${reading.context.pressure.xg.away.toFixed(1)}`)}`]
      : []),
    `📈 ${e("Golos:")} ${e("mais de")} 2\\.5 *${e(`${Math.round(reading.over25Pct)}%`)}* · ${e("Ambas marcam")} *${e(`${Math.round(reading.bttsPct)}%`)}*`,
    ...(reading.momentumNote ? [`🔥 ${e(reading.momentumNote)}`] : []),
    ...(reading.liveOdds
      ? [`💰 Odds agora: 1 *${e(reading.liveOdds.home.toFixed(2))}* · X *${e(reading.liveOdds.draw.toFixed(2))}* · 2 *${e(reading.liveOdds.away.toFixed(2))}*`]
      : [])
  );

  const analysisLines = buildAnalysisLines(reading.context);
  if (analysisLines.length > 0) {
    lines.push(
      "",
      `🔎 *${e("Análise completa")}* _${e("(toca para abrir)")}_`,
      formatExpandableQuote(analysisLines)
    );
  }

  const footer = [`MARB0R0BETS · Amostra: ${reading.historicalMatches} jogos`, "Confirmar estado e odd antes de apostar."];
  const safeUrl = isValidPublicHttpUrl(appUrl);
  if (safeUrl) footer.push(safeUrl);
  lines.push("", `_${e(footer.join(" · "))}_`);
  return clampTelegramLength(lines.join("\n"));
}

/**
 * Rate limiter por chat_id usando janela deslizante de 1 hora (default: 10 msg/h)
 * e espaçamento mínimo de 1,1 s entre mensagens ao mesmo chat.
 */
export function canSendToChat(
  historyMap: Record<string, number[]>,
  chatId: string,
  nowMs = Date.now(),
  options: { maxPerHour?: number; minIntervalMs?: number } = {}
): { allowed: boolean; reason: string | null } {
  const maxPerHour = options.maxPerHour ?? 10;
  const minIntervalMs = options.minIntervalMs ?? 1100;
  const windowStart = nowMs - 60 * 60 * 1000;
  const timestamps = (historyMap[chatId] ?? []).filter((t) => Number.isFinite(t) && t > windowStart);
  if (timestamps.length >= maxPerHour) {
    return { allowed: false, reason: `Limite horário atingido (${maxPerHour} msg/h).` };
  }
  const latest = timestamps.length > 0 ? Math.max(...timestamps) : 0;
  if (latest > 0 && nowMs - latest < minIntervalMs) {
    return { allowed: false, reason: "Intervalo mínimo entre mensagens ao mesmo chat não atingido." };
  }
  return { allowed: true, reason: null };
}

export function recordChatSend(
  historyMap: Record<string, number[]>,
  chatId: string,
  nowMs = Date.now()
): void {
  const windowStart = nowMs - 60 * 60 * 1000;
  const list = (historyMap[chatId] ?? []).filter((t) => Number.isFinite(t) && t > windowStart);
  list.push(nowMs);
  historyMap[chatId] = list;
}

/** Interpreta comandos de subscritor recebidos no webhook do bot Telegram. */
export function parseBotCommand(text: string): {
  command: "start" | "stop" | "status" | "ajuda" | "ev" | "picks" | "live" | "stats" | "hoje" | "resumo" | "estudo" | "grupo" | "auditoria" | "jogo" | "registo" | "epoca" | "modalidades" | "contagem" | "duelo" | "alertas" | null;
  value?: number;
  text?: string;
} {
  const clean = String(text ?? "").trim();
  if (!clean.startsWith("/")) return { command: null };
  const [rawCmd, rawArg] = clean.split(/\s+/);
  const cmd = rawCmd.split("@")[0].toLowerCase();
  if (cmd === "/start") return { command: "start" };
  if (cmd === "/stop") return { command: "stop" };
  if (cmd === "/status") return { command: "status" };
  if (cmd === "/ajuda" || cmd === "/help") return { command: "ajuda" };
  if (cmd === "/picks" || cmd === "/tips" || cmd === "/pre" || cmd === "/prelive" || cmd === "/prognosticos") {
    return { command: "picks" };
  }
  if (cmd === "/hoje" || cmd === "/lista" || cmd === "/cartaz" || cmd === "/slate") {
    return { command: "hoje" };
  }
  if (cmd === "/resumo" || cmd === "/fecho" || cmd === "/summary") {
    return { command: "resumo" };
  }
  if (cmd === "/estudo" || cmd === "/historico" || cmd === "/study") {
    return { command: "estudo" };
  }
  if (cmd === "/grupo" || cmd === "/regras" || cmd === "/welcome" || cmd === "/pin") {
    return { command: "grupo" };
  }
  if (cmd === "/auditoria" || cmd === "/matriz" || cmd === "/audit" || cmd === "/agentes") {
    return { command: "auditoria" };
  }
  if (cmd === "/jogo" || cmd === "/equipa") return { command: "jogo", text: clean.split(/\s+/).slice(1).join(" ").slice(0, 60) };
  if (cmd === "/epoca" || cmd === "/campeao") return { command: "epoca", text: clean.split(/\s+/).slice(1).join(" ").slice(0, 60) };
  if (cmd === "/modalidades" || cmd === "/basquete" || cmd === "/desportos") return { command: "modalidades", text: clean.split(/\s+/).slice(1).join(" ").slice(0, 40) };
  if (cmd === "/contagem" || cmd === "/contador" || cmd === "/placar") return { command: "contagem" };
  if (cmd === "/duelo" || cmd === "/vs") return { command: "duelo", text: clean.split(/\s+/).slice(1).join(" ").slice(0, 120) };
  if (cmd === "/registo" || cmd === "/prova" || cmd === "/acertos") return { command: "registo" };
  if (cmd === "/alertas" || cmd === "/preferencias") return { command: "alertas" };
  if (cmd === "/live" || cmd === "/aovivo") return { command: "live" };
  if (cmd === "/stats" || cmd === "/aprender" || cmd === "/resultados" || cmd === "/aprendizagem") {
    return { command: "stats" };
  }
  if (cmd === "/ev") {
    const parsed = Number(String(rawArg ?? "").replace(",", "."));
    // Sem número, Number("") dava 0 e o bot passava a enviar tudo.
    if (rawArg && Number.isFinite(parsed) && parsed >= 0 && parsed <= 30) {
      return { command: "ev", value: parsed / 100 };
    }
    return { command: "ev" };
  }
  return { command: null };
}

export type TelegramPickOutcome = "GREEN" | "RED" | "VOID";

export type TelegramTrackedPick = {
  id: string;
  chatId: string;
  messageId: number | null;
  matchId: string;
  leagueId: string;
  league: string;
  home: string;
  away: string;
  market: string;
  selection: string;
  odds: number;
  /** Probabilidade estimada pelo modelo no momento do envio (0..1) para cálculo de Brier e viés. */
  probability?: number | null;
  stakeUnits: number | null;
  placedAt: string;
  placedPhase: "pre" | "in";
  placedMinute: number | null;
  placedScore: string | null;
  settledAt: string | null;
  outcome: TelegramPickOutcome | null;
  innovationScore?: number | null;
  /** Snapshot real das probabilidades por família de agente no momento do envio. */
  agentSnapshot?: Partial<Record<string, number>>;
  /** Probabilidade justa de mercado (Shin) no momento do envio. */
  fairOddsProb?: number | null;
  /** ID do registo imutável SHA-256 em `predictionAudit`. */
  auditId?: string | null;
};

/**
 * Avalia de forma estritamente determinística o resultado de um prognóstico:
 * - Em jogos ao vivo (`in`), só fecha mercados matematicamente decididos (ex.: Over já batido).
 * - Em jogos terminados (`post`), liquida 1X2, dupla hipótese, DNB, Over/Under e Ambas Marcam.
 */
export function evaluateTrackedPickOutcome(
  pick: Pick<TelegramTrackedPick, "market">,
  homeScore: number,
  awayScore: number,
  phase: "in" | "post"
): TelegramPickOutcome | null {
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore) || homeScore < 0 || awayScore < 0) {
    return null;
  }
  const market = String(pick.market ?? "").trim().toLowerCase();
  const total = homeScore + awayScore;

  const overMatch = market.match(/^(?:over|mais\s+de)\s*(\d+(?:[.,]\d+)?)/i);
  if (overMatch) {
    const line = Number(overMatch[1].replace(",", "."));
    if (!Number.isFinite(line)) return null;
    if (total > line) return "GREEN";
    if (phase === "post") return total === line ? "VOID" : "RED";
    return null;
  }

  const underMatch = market.match(/^(?:under|menos\s+de)\s*(\d+(?:[.,]\d+)?)/i);
  if (underMatch) {
    const line = Number(underMatch[1].replace(",", "."));
    if (!Number.isFinite(line)) return null;
    if (total > line) return "RED";
    if (phase === "post") return total === line ? "VOID" : "GREEN";
    return null;
  }

  if (market === "btts" || market === "btts yes" || market === "ambas marcam" || market === "ambas sim") {
    if (homeScore > 0 && awayScore > 0) return "GREEN";
    return phase === "post" ? "RED" : null;
  }
  if (market === "btts no" || market === "ambas nao" || market === "ambas não") {
    if (homeScore > 0 && awayScore > 0) return "RED";
    return phase === "post" ? "GREEN" : null;
  }

  if (phase !== "post") return null;

  if (market === "1") return homeScore > awayScore ? "GREEN" : "RED";
  if (market === "x") return homeScore === awayScore ? "GREEN" : "RED";
  if (market === "2") return awayScore > homeScore ? "GREEN" : "RED";
  if (market === "1x") return homeScore >= awayScore ? "GREEN" : "RED";
  if (market === "x2") return awayScore >= homeScore ? "GREEN" : "RED";
  if (market === "12") return homeScore !== awayScore ? "GREEN" : "RED";
  if (market === "dnb home" || market === "dnb 1") {
    return homeScore > awayScore ? "GREEN" : homeScore === awayScore ? "VOID" : "RED";
  }
  if (market === "dnb away" || market === "dnb 2") {
    return awayScore > homeScore ? "GREEN" : homeScore === awayScore ? "VOID" : "RED";
  }

  return null;
}

/**
 * Formata a mensagem curta de liquidação GREEN / RED / VOID (ideal como reply à tip original).
 */
export function formatPickResultAlert(
  pick: Pick<
    TelegramTrackedPick,
    "home" | "away" | "selection" | "odds" | "stakeUnits" | "placedPhase" | "placedMinute" | "placedScore"
  >,
  outcome: TelegramPickOutcome,
  result: { homeScore: number; awayScore: number; minute?: number | null; finished?: boolean }
): string {
  const e = escapeTelegramMarkdownV2;
  const badge =
    outcome === "GREEN" ? "🟢 *GREEN*" : outcome === "RED" ? "🔴 *RED*" : "⚪ *VOID*";
  const scoreNow = `${result.homeScore}-${result.awayScore}`;
  const clockTag = result.finished
    ? "FT"
    : typeof result.minute === "number" && result.minute > 0
      ? `${result.minute}'`
      : "ao vivo";
  const originTag =
    pick.placedPhase === "in"
      ? `tip aos ${pick.placedMinute ?? "?"}'${pick.placedScore ? `, com ${pick.placedScore}` : ""}`
      : "pré-live";

  const oddSuffix = pick.odds > 1.01 ? ` @ *${e(pick.odds.toFixed(2))}*` : "";
  const lines: string[] = [
    `${badge} · *${e(pick.selection)}*${oddSuffix}`,
    `⚽ ${e(pick.home)} *${e(scoreNow)}* ${e(pick.away)} _${e(`(${clockTag}) (${originTag})`)}_`,
  ];

  if (typeof pick.stakeUnits === "number" && pick.stakeUnits > 0) {
    if (outcome === "GREEN") {
      const profit = pick.stakeUnits * (pick.odds - 1);
      lines.push(`💵 *${e(`+${profit.toFixed(2).replace(".", ",")} u`)}* _${e("(¼-Kelly)")}_`);
    } else if (outcome === "RED") {
      lines.push(`💵 *${e(`-${pick.stakeUnits.toFixed(2).replace(".", ",")} u`)}* _${e("(¼-Kelly)")}_`);
    } else {
      lines.push(`💵 *${e("0,00 u")}* _${e("(devolvido)")}_`);
    }
  } else {
    lines.push(`_${e("Leitura informativa (sem stake sugerido)")}_`);
  }

  return clampTelegramLength(lines.join("\n"));
}

/**
 * Garante que um jogo NUNCA recebe novo prognóstico enquanto ainda existe
 * outro prognóstico em aberto (sem GREEN/RED/VOID) para o mesmo chat/jogo.
 */
export function hasActiveTrackedPickForMatch(
  trackedPicks: Array<Pick<TelegramTrackedPick, "matchId" | "chatId" | "placedPhase" | "settledAt">>,
  matchId: string,
  chatId: string,
  phase?: "pre" | "in"
): boolean {
  if (!Array.isArray(trackedPicks) || !matchId || !chatId) return false;
  return trackedPicks.some(
    (p) =>
      p.matchId === matchId &&
      p.chatId === chatId &&
      !p.settledAt &&
      (!phase || p.placedPhase === phase)
  );
}

export type TelegramMarketStats = {
  wins: number;
  losses: number;
  voids: number;
  stakedCount: number;
  profitUnits: number;
  /** Ajuste conservador aprendido: positivo = exige maior rigor, negativo = prioridade ligeira. */
  thresholdShift: number;
  /** Média móvel exponencial da taxa de acerto (0..1). */
  emaHitRate: number;
  /** Métricas de calibração probabilística (Brier score e viés previsto − real). */
  brierSum?: number;
  predProbSum?: number;
  predCount?: number;
  avgBrier?: number | null;
  calibrationBias?: number;
  updatedAt: string;
};

export type TelegramLearningState = {
  totalGreen: number;
  totalRed: number;
  totalVoid: number;
  byMarketBucket: Record<string, TelegramMarketStats>;
  byLeague: Record<string, TelegramMarketStats>;
  byPhase: Record<"pre" | "in", TelegramMarketStats>;
  recentOutcomes: Array<{
    bucket: string;
    league: string;
    phase: "pre" | "in";
    outcome: TelegramPickOutcome;
    at: string;
  }>;
  lastReportAtCount: number;
};

const EMPTY_BUCKET_STATS = (nowIso: string): TelegramMarketStats => ({
  wins: 0,
  losses: 0,
  voids: 0,
  stakedCount: 0,
  profitUnits: 0,
  thresholdShift: 0,
  emaHitRate: 0.55,
  brierSum: 0,
  predProbSum: 0,
  predCount: 0,
  avgBrier: null,
  calibrationBias: 0,
  updatedAt: nowIso,
});

export function createEmptyLearningState(nowIso = new Date().toISOString()): TelegramLearningState {
  return {
    totalGreen: 0,
    totalRed: 0,
    totalVoid: 0,
    byMarketBucket: {},
    byLeague: {},
    byPhase: {
      pre: EMPTY_BUCKET_STATS(nowIso),
      in: EMPTY_BUCKET_STATS(nowIso),
    },
    recentOutcomes: [],
    lastReportAtCount: 0,
  };
}

export function normalizeLearningState(raw: Partial<TelegramLearningState> | null | undefined): TelegramLearningState {
  const nowIso = new Date().toISOString();
  const base = createEmptyLearningState(nowIso);
  if (!raw || typeof raw !== "object") return base;
  return {
    totalGreen: Number.isFinite(raw.totalGreen) ? Math.max(0, Number(raw.totalGreen)) : 0,
    totalRed: Number.isFinite(raw.totalRed) ? Math.max(0, Number(raw.totalRed)) : 0,
    totalVoid: Number.isFinite(raw.totalVoid) ? Math.max(0, Number(raw.totalVoid)) : 0,
    byMarketBucket: raw.byMarketBucket && typeof raw.byMarketBucket === "object" ? raw.byMarketBucket : {},
    byLeague: raw.byLeague && typeof raw.byLeague === "object" ? raw.byLeague : {},
    byPhase: {
      pre: raw.byPhase?.pre && typeof raw.byPhase.pre === "object" ? raw.byPhase.pre : EMPTY_BUCKET_STATS(nowIso),
      in: raw.byPhase?.in && typeof raw.byPhase.in === "object" ? raw.byPhase.in : EMPTY_BUCKET_STATS(nowIso),
    },
    recentOutcomes: Array.isArray(raw.recentOutcomes) ? raw.recentOutcomes.slice(-100) : [],
    lastReportAtCount: Number.isFinite(raw.lastReportAtCount) ? Math.max(0, Number(raw.lastReportAtCount)) : 0,
  };
}

export function normalizeMarketBucket(market: string): string {
  const m = String(market ?? "").trim().toLowerCase();
  if (/^(over|mais\s+de)\b/.test(m)) return "OVER";
  if (/^(under|menos\s+de)\b/.test(m)) return "UNDER";
  if (/^(btts|ambas)\b/.test(m)) return "BTTS";
  if (m === "1" || m === "x" || m === "2") return "1X2";
  if (m === "1x" || m === "x2" || m === "12") return "DC";
  if (m.startsWith("dnb")) return "DNB";
  return "OTHER";
}

function updateBucketStats(
  bucket: TelegramMarketStats,
  outcome: TelegramPickOutcome,
  odds: number,
  stakeUnits: number | null,
  predictedProb: number | null | undefined,
  nowIso: string
): TelegramMarketStats {
  const next: TelegramMarketStats = {
    ...bucket,
    brierSum: bucket.brierSum ?? 0,
    predProbSum: bucket.predProbSum ?? 0,
    predCount: bucket.predCount ?? 0,
    avgBrier: bucket.avgBrier ?? null,
    calibrationBias: bucket.calibrationBias ?? 0,
    updatedAt: nowIso,
  };
  if (outcome === "VOID") {
    next.voids += 1;
    return next;
  }
  const hit = outcome === "GREEN" ? 1 : 0;
  if (hit === 1) next.wins += 1;
  else next.losses += 1;

  if (typeof stakeUnits === "number" && stakeUnits > 0 && Number.isFinite(odds) && odds > 1.01) {
    next.stakedCount += 1;
    next.profitUnits = Number(
      (next.profitUnits + (hit === 1 ? stakeUnits * (odds - 1) : -stakeUnits)).toFixed(3)
    );
  }

  // Calibração probabilística (Brier score & viés sobreconfiança = previsto - real)
  if (
    typeof predictedProb === "number" &&
    Number.isFinite(predictedProb) &&
    predictedProb > 0 &&
    predictedProb < 1
  ) {
    const p = Math.max(0.01, Math.min(0.99, predictedProb));
    next.predCount = (next.predCount ?? 0) + 1;
    next.predProbSum = Number(((next.predProbSum ?? 0) + p).toFixed(4));
    next.brierSum = Number(((next.brierSum ?? 0) + (p - hit) ** 2).toFixed(4));
    next.avgBrier = Number((next.brierSum / next.predCount).toFixed(4));
    // Smooth shrinkage toward 0 bias with prior weight 8 pseudo-games
    const rawGap = next.predProbSum / next.predCount - (next.wins / Math.max(1, next.wins + next.losses));
    const biasWeight = next.predCount / (next.predCount + 8);
    next.calibrationBias = Number(
      Math.max(-0.12, Math.min(0.15, rawGap * biasWeight)).toFixed(4)
    );
  }

  const alpha = 0.25;
  next.emaHitRate = Number((alpha * hit + (1 - alpha) * next.emaHitRate).toFixed(4));

  // Regularized hit-rate (shrink toward 0.55 prior with weight 4 pseudo-games)
  const decided = next.wins + next.losses;
  const shrunkRate = (next.wins + 4 * 0.55) / (decided + 4);
  if (decided >= 4) {
    // Combine hit-rate deviation with ROI signal when staked bets exist
    let rawShift = (0.55 - shrunkRate) * 0.45;
    if (next.stakedCount >= 5) {
      const avgRoiPerStake = next.profitUnits / next.stakedCount;
      rawShift += Math.max(-0.04, Math.min(0.08, -avgRoiPerStake * 0.25));
    }
    if ((next.predCount ?? 0) >= 6 && (next.calibrationBias ?? 0) > 0.04) {
      rawShift += Math.min(0.05, (next.calibrationBias ?? 0) * 0.5);
    }
    next.thresholdShift = Number(Math.max(-0.05, Math.min(0.20, rawShift)).toFixed(4));
  }
  return next;
}

/**
 * Regista um resultado liquidado (GREEN/RED/VOID) no motor de aprendizagem contínua.
 * Ajusta automaticamente o rigor, Brier score, viés de calibração e prioridade por mercado, liga e fase.
 */
export function recordLearningOutcome(
  state: TelegramLearningState,
  pick: Pick<TelegramTrackedPick, "market" | "league" | "placedPhase" | "odds" | "stakeUnits"> & {
    probability?: number | null;
  },
  outcome: TelegramPickOutcome,
  nowIso = new Date().toISOString()
): TelegramLearningState {
  const bucketKey = normalizeMarketBucket(pick.market);
  const leagueKey = String(pick.league ?? "Outra").trim() || "Outra";
  const phaseKey = pick.placedPhase === "in" ? "in" : "pre";

  if (outcome === "GREEN") state.totalGreen += 1;
  else if (outcome === "RED") state.totalRed += 1;
  else state.totalVoid += 1;

  state.byMarketBucket[bucketKey] = updateBucketStats(
    state.byMarketBucket[bucketKey] ?? EMPTY_BUCKET_STATS(nowIso),
    outcome,
    pick.odds,
    pick.stakeUnits,
    pick.probability,
    nowIso
  );
  state.byLeague[leagueKey] = updateBucketStats(
    state.byLeague[leagueKey] ?? EMPTY_BUCKET_STATS(nowIso),
    outcome,
    pick.odds,
    pick.stakeUnits,
    pick.probability,
    nowIso
  );
  state.byPhase[phaseKey] = updateBucketStats(
    state.byPhase[phaseKey] ?? EMPTY_BUCKET_STATS(nowIso),
    outcome,
    pick.odds,
    pick.stakeUnits,
    pick.probability,
    nowIso
  );

  state.recentOutcomes.push({ bucket: bucketKey, league: leagueKey, phase: phaseKey, outcome, at: nowIso });
  if (state.recentOutcomes.length > 100) {
    state.recentOutcomes = state.recentOutcomes.slice(-100);
  }
  return state;
}

/**
 * Devolve o viés de sobreconfiança estimado (positivo = modelo superestima acerto)
 * para subtrair automaticamente de previsões futuras na mesma liga/mercado/fase.
 */
export function getCalibratedProbabilityBias(
  state: TelegramLearningState | undefined,
  league: string,
  market: string,
  phase: "pre" | "in"
): number {
  if (!state) return 0;
  const bucketKey = normalizeMarketBucket(market);
  const bBias = state.byMarketBucket[bucketKey]?.calibrationBias ?? 0;
  const lBias = state.byLeague[league]?.calibrationBias ?? 0;
  const pBias = state.byPhase[phase]?.calibrationBias ?? 0;
  return Number(Math.max(-0.08, Math.min(0.12, bBias * 0.55 + lBias * 0.25 + pBias * 0.2)).toFixed(4));
}

/**
 * Devolve o ajuste de score aprendido para priorizar mercados/ligas com melhor histórico real
 * e travar automaticamente mercados que estejam a gerar demasiados RED.
 */
export function getLearningScoreAdjustment(
  state: TelegramLearningState | undefined,
  league: string,
  market: string,
  phase: "pre" | "in"
): { adjustment: number; avoid: boolean; reason: string | null } {
  if (!state) return { adjustment: 0, avoid: false, reason: null };
  const bucketKey = normalizeMarketBucket(market);
  const b = state.byMarketBucket[bucketKey];
  const l = state.byLeague[league];
  const p = state.byPhase[phase];

  const bShift = b?.thresholdShift ?? 0;
  const lShift = l?.thresholdShift ?? 0;
  const pShift = p?.thresholdShift ?? 0;
  // Positive thresholdShift means worse performance -> subtract from selection score
  const adjustment = Number((-(bShift * 0.65 + lShift * 0.25 + pShift * 0.1)).toFixed(4));

  const bDecided = b ? b.wins + b.losses : 0;
  if (b && bDecided >= 6 && b.emaHitRate < 0.38) {
    return {
      adjustment,
      avoid: true,
      reason: `Mercado ${bucketKey} temporariamente restringido (${b.wins}G/${b.losses}R, EMA ${Math.round(b.emaHitRate * 100)}%).`,
    };
  }
  const lDecided = l ? l.wins + l.losses : 0;
  if (l && lDecided >= 8 && l.emaHitRate < 0.32 && (l.stakedCount < 5 || l.profitUnits < 0)) {
    return {
      adjustment,
      avoid: true,
      reason: `Liga ${league} temporariamente restringida (${l.wins}G/${l.losses}R, EMA ${Math.round(l.emaHitRate * 100)}%).`,
    };
  }
  return { adjustment, avoid: false, reason: null };
}

/**
 * Devolve um reforço adicional de edge mínimo exigido para ligas/mercados
 * que tenham apresentado taxa de acerto ou calibração abaixo da meta (0..+0.05).
 */
export function getLearnedMinEdgeBoost(
  state: TelegramLearningState | undefined,
  league: string,
  market: string
): number {
  if (!state) return 0;
  const bucketKey = normalizeMarketBucket(market);
  const bShift = Math.max(0, state.byMarketBucket[bucketKey]?.thresholdShift ?? 0);
  const lShift = Math.max(0, state.byLeague[league]?.thresholdShift ?? 0);
  const biasBoost = Math.max(0, state.byMarketBucket[bucketKey]?.calibrationBias ?? 0) * 0.35;
  return Number(Math.min(0.05, (bShift * 0.7 + lShift * 0.3) * 0.25 + biasBoost).toFixed(4));
}

function pctStr(wins: number, losses: number): string {
  const tot = wins + losses;
  return tot > 0 ? `${Math.round((wins / tot) * 100)}%` : "—";
}

/** Formata o relatório transparente de desempenho e aprendizagem contínua (`/stats` / `/aprender`). */
export function formatLearningSummary(
  state: TelegramLearningState,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const decided = state.totalGreen + state.totalRed;
  const overallPct = pctStr(state.totalGreen, state.totalRed);
  const pre = state.byPhase.pre;
  const live = state.byPhase.in;
  const totalProfit = Number((pre.profitUnits + live.profitUnits).toFixed(2));
  const totalStaked = pre.stakedCount + live.stakedCount;
  const totalPredCount = (pre.predCount ?? 0) + (live.predCount ?? 0);
  const weightedBrier =
    totalPredCount > 0
      ? ((pre.brierSum ?? 0) + (live.brierSum ?? 0)) / totalPredCount
      : null;

  const lines: string[] = [
    `🧠 *${e("MARB0R0BETS · APRENDIZAGEM CONTÍNUA")}*`,
    e(DIVIDER),
    `📊 *${e("Resumo global")}*: 🟢 *${e(String(state.totalGreen))}* · 🔴 *${e(String(state.totalRed))}* · ⚪ *${e(String(state.totalVoid))}* \\(${e(`acerto ${overallPct} em ${decided} decididos`)}\\)`,
    `⏱ ${e("Pré-live:")} *${e(`${pre.wins}G/${pre.losses}R`)}* \\(${e(pctStr(pre.wins, pre.losses))}\\) · ${e("Ao vivo:")} *${e(`${live.wins}G/${live.losses}R`)}* \\(${e(pctStr(live.wins, live.losses))}\\)`,
  ];

  if (totalStaked > 0) {
    const sign = totalProfit >= 0 ? "+" : "";
    lines.push(
      `💵 ${e("Saldo com stake sugerido:")} *${e(`${sign}${totalProfit.toFixed(2).replace(".", ",")} u`)}* \\(${e(`${totalStaked} tips`)}\\)`
    );
  }
  if (weightedBrier !== null && totalPredCount >= 4) {
    const quality = weightedBrier <= 0.2 ? "excelente" : weightedBrier <= 0.24 ? "boa" : "a ajustar";
    lines.push(
      `🎯 ${e("Calibração (Brier):")} *${e(weightedBrier.toFixed(3))}* _${e(`(${quality} · quanto menor, melhor)`)}_`
    );
  }

  const marketEntries = Object.entries(state.byMarketBucket)
    .filter(([, s]) => s.wins + s.losses > 0)
    .sort((a, b) => b[1].emaHitRate - a[1].emaHitRate);

  if (marketEntries.length > 0) {
    lines.push("", `🎯 *${e("Por mercado")}*`);
    for (const [key, s] of marketEntries.slice(0, 6)) {
      const status =
        s.wins + s.losses >= 6 && s.emaHitRate < 0.38
          ? "⛔ travado"
          : s.thresholdShift > 0.03
            ? "⚠️ mais rigor"
            : s.thresholdShift < -0.01
              ? "⭐ prioridade"
              : "neutro";
      const biasNote =
        (s.predCount ?? 0) >= 6 && Math.abs(s.calibrationBias ?? 0) >= 0.03
          ? ` · viés ${(s.calibrationBias ?? 0) > 0 ? "+" : ""}${Math.round((s.calibrationBias ?? 0) * 100)}pp`
          : "";
      lines.push(
        `   ${e(key)}: *${e(`${s.wins}G/${s.losses}R`)}* \\(${e(pctStr(s.wins, s.losses))}${e(biasNote)}\\) · _${e(status)}_`
      );
    }
  } else {
    lines.push(
      "",
      `_${e("Ainda sem resultados liquidados suficientes. Assim que os primeiros jogos fecharem GREEN/RED, o motor ajusta pesos, Brier e rigor automaticamente.")}_`
    );
  }

  const leagueEntries = Object.entries(state.byLeague)
    .filter(([, s]) => s.wins + s.losses >= 4)
    .sort((a, b) => b[1].emaHitRate - a[1].emaHitRate);
  if (leagueEntries.length > 0) {
    lines.push("", `🏆 *${e("Ligas em destaque")}*`);
    const topLeague = leagueEntries[0];
    lines.push(
      `   ⭐ ${e(topLeague[0])}: *${e(`${topLeague[1].wins}G/${topLeague[1].losses}R`)}* \\(${e(pctStr(topLeague[1].wins, topLeague[1].losses))}\\)`
    );
    if (leagueEntries.length > 1) {
      const worstLeague = leagueEntries[leagueEntries.length - 1];
      if (worstLeague[0] !== topLeague[0] && worstLeague[1].emaHitRate < 0.45) {
        lines.push(
          `   ⚠️ ${e(worstLeague[0])}: *${e(`${worstLeague[1].wins}G/${worstLeague[1].losses}R`)}* \\(${e(pctStr(worstLeague[1].wins, worstLeague[1].losses))}\\)`
        );
      }
    }
  }

  const safeUrl = isValidPublicHttpUrl(appUrl);
  lines.push(
    "",
    `_${e("Nota honesta: nenhum modelo garante 100% GREEN, mas o motor ajusta prioridades e calibra a sobreconfiança automaticamente com base nos teus resultados reais.")}_`
  );
  if (safeUrl) lines.push(`_${e(safeUrl)}_`);
  return clampTelegramLength(lines.join("\n"));
}

/**
 * Gera o cartão completo das 00:01 com a LISTA TOTAL de jogos monitorizados do dia.
 * Divide automaticamente em múltiplas mensagens (<3900 caracteres) para nunca cortar nenhum jogo.
 */
export function formatFullDailySlateMessages(params: {
  dateLabel: string;
  readings: TelegramPreLiveReading[];
  valueMatchIds?: Set<string> | string[];
  studyMatchesCount?: number;
  appUrl?: string | null;
  /** Linhas já formatadas com as escolhas do dia; sem elas aparecem os favoritos. */
  picks?: string[];
}): string[] {
  const e = escapeTelegramMarkdownV2;
  const valueSet =
    params.valueMatchIds instanceof Set
      ? params.valueMatchIds
      : new Set(params.valueMatchIds ?? []);
  const items = params.readings;
  const valueCount = items.filter((r) => valueSet.has(r.matchId)).length;

  const headerLines = [
    `🗓️ *${e(`CARTAZ COMPLETO DO DIA · ${params.dateLabel}`)}* _${e("(00:01)")}_`,
    `━━━━━━━━━━━━━━━━━━`,
    `📋 Total de jogos na lista: *${e(String(items.length))}*${valueCount > 0 ? ` · 💎 ${e(`${valueCount} a rever por preço`)}` : ""}` +
      (params.studyMatchesCount ? ` · Histórico: *${e(`${params.studyMatchesCount}j`)}*` : ""),
    `⭐ ${e("65% ou mais")} · 🔵 ${e("50 a 64%")} · ⚪ ${e("jogo equilibrado")}`,
  ];
  const favourites = items.filter((r) => r.fairProbPct >= 65).sort((a, b) => b.fairProbPct - a.fairProbPct).slice(0, 5);
  if (params.picks?.length) headerLines.push(...params.picks);
  else if (favourites.length > 0) {
    headerLines.push(
      "",
      `🏅 *${e("Mais prováveis do dia")}*`,
      ...favourites.map((r) => `   ${e(`${Math.round(r.fairProbPct)}%`)} · *${e(r.pickLabel)}* @ ${e(r.odd.toFixed(2))}`)
    );
  }

  if (items.length === 0) {
    headerLines.push(`_${e("Sem jogos pré-live com odds disponíveis neste momento. O scanner volta a verificar a cada 5 minutos.")}_`);
    return [clampTelegramLength(headerLines.join("\n"))];
  }

  const timeFmt = new Intl.DateTimeFormat("pt-PT", {
    timeZone: "Europe/Lisbon",
    hour: "2-digit",
    minute: "2-digit",
  });

  const entryBlocks = items.map((r, idx) => {
    const t = Number.isFinite(Date.parse(r.kickoff)) ? timeFmt.format(new Date(r.kickoff)) : "--:--";
    const isValue = valueSet.has(r.matchId);
    const badge = isValue ? "💎" : r.fairProbPct >= 65 ? "⭐" : r.fairProbPct >= 50 ? "🔵" : "⚪";
    const safeTag = r.safeLine ? `\n   🛡 _${e(r.safeLine)}_` : "";
    return `${badge} *${e(`${idx + 1}.`)}* ${e(t)} · *${e(r.match)}* _${e(`(${r.league})`)}_\n   🎯 ${e(r.pickLabel)} @ *${e(r.odd.toFixed(2))}* · *${e(`${Math.round(r.fairProbPct)}%`)}*${safeTag}`;
  });

  const messages: string[] = [];
  let current = headerLines.join("\n");
  for (const block of entryBlocks) {
    const candidate = `${current}\n\n${block}`;
    if (candidate.length > 3800 && current.length > 0) {
      messages.push(current);
      current = `🗓️ *${e(`CARTAZ ${params.dateLabel} (continuação)`)}*\n━━━━━━━━━━━━━━━━━━\n\n${block}`;
    } else {
      current = candidate;
    }
  }

  const safeUrl = isValidPublicHttpUrl(params.appUrl);
  const footerLines = [
    "",
    `━━━━━━━━━━━━━━━━━━`,
    `_${e("A percentagem vem do preço do mercado sem margem. Acertar muito não chega para ganhar: compara sempre com a odd da tua casa.")}_`,
    ...(safeUrl ? [`🔗 ${e(safeUrl)}`] : []),
  ].join("\n");

  if (current.length + footerLines.length > 3950) {
    messages.push(current);
    messages.push(footerLines.trim());
  } else {
    messages.push(`${current}\n${footerLines}`);
  }
  return messages.map((m) => clampTelegramLength(m));
}

/**
 * Gera o cartão das 23:59 com o RESUMO COMPLETO DO DIA (todas as entradas, resultados e estudo autónomo).
 */
export function formatDailySummaryAlert(params: {
  dateLabel: string;
  picks: TelegramTrackedPick[];
  study?: {
    totalMatches: number;
    dataQualityScore: number;
    lastBackfillAdded: number;
    leaguesReadyCount: number;
    driftNote: string;
    rollingBrier: number | null;
  } | null;
  appUrl?: string | null;
  /** Contagem da app, já formatada. */
  counts?: string[];
}): string[] {
  const e = escapeTelegramMarkdownV2;
  const picks = params.picks;
  let green = 0;
  let red = 0;
  let voidCount = 0;
  let pending = 0;
  let stakedCount = 0;
  let profitUnits = 0;
  let stakedUnits = 0;
  let expectedSum = 0;
  let expectedCount = 0;
  const byMarket = new Map<string, { g: number; r: number; u: number }>();

  for (const p of picks) {
    if (typeof p.probability === "number" && (p.outcome === "GREEN" || p.outcome === "RED")) {
      expectedSum += p.probability;
      expectedCount += 1;
    }
    const mKey = normalizeMarketBucket(p.market);
    const mAgg = byMarket.get(mKey) ?? { g: 0, r: 0, u: 0 };

    if (!p.settledAt || !p.outcome) {
      pending += 1;
    } else if (p.outcome === "GREEN") {
      green += 1;
      mAgg.g += 1;
      if (typeof p.stakeUnits === "number" && p.stakeUnits > 0 && p.odds > 1.01) {
        const gain = p.stakeUnits * (p.odds - 1);
        profitUnits += gain;
        stakedUnits += p.stakeUnits;
        stakedCount += 1;
        mAgg.u += gain;
      }
    } else if (p.outcome === "RED") {
      red += 1;
      mAgg.r += 1;
      if (typeof p.stakeUnits === "number" && p.stakeUnits > 0) {
        profitUnits -= p.stakeUnits;
        stakedUnits += p.stakeUnits;
        stakedCount += 1;
        mAgg.u -= p.stakeUnits;
      }
    } else {
      voidCount += 1;
    }
    byMarket.set(mKey, mAgg);
  }

  const decided = green + red;
  const hitRate = decided > 0 ? `${Math.round((green / decided) * 100)}%` : "—";
  const roi = stakedUnits > 0 ? `${profitUnits >= 0 ? "+" : ""}${((profitUnits / stakedUnits) * 100).toFixed(1)}%` : "—";
  const unitStr = stakedCount > 0 ? `${profitUnits >= 0 ? "+" : ""}${profitUnits.toFixed(2).replace(".", ",")} u` : "informativo";

  const headerLines = [
    `🌙 *${e(`RESUMO DO DIA · ${params.dateLabel}`)}* _${e("(23:59)")}_`,
    `━━━━━━━━━━━━━━━━━━`,
    `📊 Total de entradas: *${e(String(picks.length))}*`,
    `🟢 GREEN: *${e(String(green))}* · 🔴 RED: *${e(String(red))}* · ⚪ VOID: *${e(String(voidCount))}* · ⏳ Aberto: *${e(String(pending))}*`,
    `🎯 Taxa de acerto: *${e(hitRate)}* · Resultado: *${e(unitStr)}*${stakedUnits > 0 ? ` \\(ROI *${e(roi)}*\\)` : ""}`,
  ];
  if (expectedCount >= 5) {
    headerLines.push(`⚖️ ${e("O bot previa acertar")} *${e(`${Math.round((expectedSum / expectedCount) * 100)}%`)}* ${e(`em ${expectedCount} entradas liquidadas`)}`);
  }

  const marketRows = [...byMarket.entries()].filter(([, m]) => m.g + m.r > 0);
  if (marketRows.length > 0) {
    marketRows.sort((a, b) => b[1].g / (b[1].g + b[1].r) - a[1].g / (a[1].g + a[1].r));
    headerLines.push(
      `📌 Melhor mercado: *${e(marketRows[0][0])}* \\(${e(`${marketRows[0][1].g}G/${marketRows[0][1].r}R`)}\\)`
    );
    if (marketRows.length > 1) {
      const worst = marketRows[marketRows.length - 1];
      if (worst[0] !== marketRows[0][0]) {
        headerLines.push(
          `⚠️ Mais difícil: *${e(worst[0])}* \\(${e(`${worst[1].g}G/${worst[1].r}R`)}\\)`
        );
      }
    }
  }

  const entryBlocks = picks.map((p) => {
    const icon = p.outcome === "GREEN" ? "🟢" : p.outcome === "RED" ? "🔴" : p.outcome === "VOID" ? "⚪" : "⏳";
    const phase = p.placedPhase === "in" ? `LIVE ${p.placedMinute ?? "?"}'` : "PRÉ";
    const oddPart = p.odds > 1.01 ? ` @ ${p.odds.toFixed(2)}` : "";
    let uPart = "";
    if (typeof p.stakeUnits === "number" && p.stakeUnits > 0 && p.outcome) {
      if (p.outcome === "GREEN") uPart = ` · +${(p.stakeUnits * (p.odds - 1)).toFixed(2)}u`;
      else if (p.outcome === "RED") uPart = ` · -${p.stakeUnits.toFixed(2)}u`;
      else uPart = " · 0u";
    }
    return `${icon} *${e(phase)}* · ${e(`${p.home} vs ${p.away}`)}\n   ${e(`${p.selection}${oddPart}${uPart}`)}`;
  });

  const studyLines: string[] = [];
  if (params.study) {
    studyLines.push(
      "",
      `🧠 *${e("Estudo autónomo de hoje")}*`,
      `📚 Base histórica: *${e(`${params.study.totalMatches} jogos`)}* \\(Qualidade *${e(`${params.study.dataQualityScore}/100`)}* · ${e(`${params.study.leaguesReadyCount} ligas prontas`)}\\)`,
      `🔄 Novos jogos recolhidos: *${e(`+${params.study.lastBackfillAdded}`)}*` +
        (params.study.rollingBrier !== null ? ` · Brier *${e(params.study.rollingBrier.toFixed(3))}*` : ""),
      `🧭 ${e(params.study.driftNote)}`
    );
  }

  const safeUrl = isValidPublicHttpUrl(params.appUrl);
  const footerLines = [
    ...(params.counts?.length ? ["", `🧮 *${e("Contagem da app")}*`, ...params.counts] : []),
    ...studyLines,
    "",
    `_${e("Às 00:01 recebes a lista do novo dia. Um dia bom ou mau não prova nada: olha para o acerto ao longo de muitos jogos.")}_`,
    ...(safeUrl ? [`🔗 ${e(safeUrl)}`] : []),
  ].join("\n");

  if (picks.length === 0) {
    headerLines.push("", `_${e("Não houve entradas registadas hoje.")}_`, footerLines);
    return [clampTelegramLength(headerLines.join("\n"))];
  }

  const messages: string[] = [];
  let current = `${headerLines.join("\n")}\n\n📝 *${e("Lista de apostas do dia:")}*`;
  for (const block of entryBlocks) {
    const candidate = `${current}\n${block}`;
    if (candidate.length > 3800) {
      messages.push(current);
      current = `🌙 *${e(`RESUMO ${params.dateLabel} (continuação)`)}*\n━━━━━━━━━━━━━━━━━━\n${block}`;
    } else {
      current = candidate;
    }
  }
  if (current.length + footerLines.length > 3950) {
    messages.push(current);
    messages.push(footerLines.trim());
  } else {
    messages.push(`${current}\n${footerLines}`);
  }
  return messages.map((m) => clampTelegramLength(m));
}

/** Mensagem oficial fixável para profissionalizar o grupo Telegram (`/grupo`). */
export function formatGroupWelcomeCard(appUrl?: string | null): string {
  const e = escapeTelegramMarkdownV2;
  const safeUrl = isValidPublicHttpUrl(appUrl);
  const lines = [
    `📌 *${e("MARB0R0BETS · GUIA DO CANAL")}*`,
    e(DIVIDER),
    `🗓️ *${e("00:01")}* — ${e("Lista completa dos jogos monitorizados do dia")}`,
    `🔴 *${e("Ao vivo")}* — ${e("Os mesmos cartões da página Ao vivo, com o resultado quando a aposta fecha")}`,
    `🟢 *${e("Fecho")}* — ${e("Liquidação automática GREEN / RED / VOID")}`,
    `🌙 *${e("23:59")}* — ${e("Resumo diário: o que acertou, o que falhou e o acerto que o bot previa")}`,
    "",
    `🛡 *${e("Disciplina obrigatória:")}*`,
    `• ${e("Só apostes se a tua casa pagar mais do que a odd mínima indicada")}`,
    `• ${e("O bot não sugere quantias: ainda não há vantagem comprovada")}`,
    `• ${e("Cada jogo traz também a linha mais segura, com a odd justa")}`,
    `• ${e("Nenhum sistema garante 65% ou 100% todos os dias — foca no longo prazo")}`,
    "",
    `⌨️ ${e("Comandos: /hoje · /picks · /live · /resumo · /stats · /estudo · /auditoria")}`,
    ...(safeUrl ? ["", `🔗 ${e(safeUrl)}`] : []),
  ];
  return clampTelegramLength(lines.join("\n"));
}

/** Relatório compacto da matriz de 1.024 regras e pesos Online Hedge dos 7 agentes (`/auditoria`). */
const CODE_NAMES: Record<string, string> = {
  forca_xg: "força (golos esperados)", ao_vivo: "ao vivo", dixon_coles: "modelo de golos", meta_aprendizagem: "aprendizagem",
  quarentena_curta: "ligas com poucos jogos", tier_A_domestica: "ligas principais", tier_B_domestica: "ligas secundárias", tier_C_emergente: "ligas emergentes",
};
/** Nomes internos em português corrente. */
const readable = (text: string) => Object.entries(CODE_NAMES).reduce((out, [code, name]) => out.split(code).join(name), text).replace(/_/g, " ");

export function formatAudit1024Report(params: {
  totalChecks: number;
  passCount: number;
  tuneCount: number;
  addCount: number;
  removeCount: number;
  healthScore: number;
  topRemovals: string[];
  topAdditions: string[];
  topTunes: string[];
  agentWeights?: Array<{ family: string; weight: number; emaBrier: number; errorStreak?: number }>;
  auditIntegrity?: {
    integrityScore: number;
    totalRecords: number;
    settledRecords: number;
    abstainedRecords: number;
    withAgentSnapshotPct: number;
    tamperedRecords: number;
  };
  quantLabSummary?: {
    winnerModel: string | null;
    temperature: number;
    walkForwardEvaluated: number;
    logLoss?: number | null;
  };
  errorLearningSummary?: {
    totalErrorsAnalyzed: number;
    abstentionThreshold: number;
    latestLessons: Array<{ match: string; rootCause: string; worstFamilies: string[] }>;
  };
  appUrl?: string | null;
}): string {
  const e = escapeTelegramMarkdownV2;
  const lines: string[] = [
    `🧪 *${e(`AUDITORIA · ${params.totalChecks} REGRAS`)}*`,
    e(DIVIDER),
    `🏅 Saúde global: *${e(`${params.healthScore}/100`)}*`,
    `✅ ${e(`EM ORDEM: ${params.passCount}`)} · ⚙️ ${e(`AJUSTAR: ${params.tuneCount}`)} · ➕ ${e(`REFORÇAR: ${params.addCount}`)} · ⛔ ${e(`RETIRAR: ${params.removeCount}`)}`,
  ];

  if (params.auditIntegrity) {
    const ai = params.auditIntegrity;
    lines.push(
      `🔐 Integridade SHA\\-256: *${e(`${ai.integrityScore}/100`)}* · ${e(`${ai.totalRecords} reg. (${ai.settledRecords} liq. · ${ai.abstainedRecords} abst.)`)}`
    );
  }
  const ql = params.quantLabSummary;
  if (ql?.winnerModel) {
    lines.push(
      `📐 Lab Quant: *${e(ql.winnerModel)}* · T *${e(ql.temperature.toFixed(2))}* · ${e(`${ql.walkForwardEvaluated}j WF`)}` +
        (typeof ql.logLoss === "number" ? ` · LL ${e(ql.logLoss.toFixed(3))}` : "")
    );
  }

  if (params.agentWeights?.length) {
    lines.push("", `🤖 *${e("Pesos vivos dos 7 agentes (Hedge):")}*`);
    for (const a of params.agentWeights) {
      const errTag = (a.errorStreak ?? 0) >= 2 ? ` · ⚠️${a.errorStreak}R` : "";
      lines.push(`   ${e(readable(a.family))}: *${e(`${Math.round(a.weight * 100)}%`)}* \\(Brier ${e(a.emaBrier.toFixed(3))}${e(errTag)}\\)`);
    }
  }

  if (params.errorLearningSummary) {
    const el = params.errorLearningSummary;
    lines.push(
      "",
      `🧠 *${e(`Aprendizagem por erro: ${el.totalErrorsAnalyzed} pós-mortes`)}* · Abstinência: *${e(`${Math.round(el.abstentionThreshold * 100)}%`)}*`
    );
    for (const l of el.latestLessons.slice(-2).reverse()) {
      lines.push(`   • ${e(`${l.match}: ${l.rootCause} (${l.worstFamilies.map(readable).join(", ")})`)}`);
    }
  }

  if (params.topRemovals.length > 0) {
    lines.push("", `⛔ *${e("A retirar / pausar:")}*`);
    for (const r of params.topRemovals.slice(0, 3)) lines.push(`   • ${e(readable(r))}`);
  }
  if (params.topTunes.length > 0) {
    lines.push("", `⚙️ *${e("A ajustar:")}*`);
    for (const t of params.topTunes.slice(0, 3)) lines.push(`   • ${e(readable(t))}`);
  }
  if (params.topAdditions.length > 0) {
    lines.push("", `➕ *${e("A reforçar:")}*`);
    for (const a of params.topAdditions.slice(0, 3)) lines.push(`   • ${e(readable(a))}`);
  }

  const safeUrl = isValidPublicHttpUrl(params.appUrl);
  if (safeUrl) lines.push("", `🔗 ${e(safeUrl)}`);
  return clampTelegramLength(lines.join("\n"));
}




