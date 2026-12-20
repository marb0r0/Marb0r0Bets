/**
 * Motor puro de alertas Telegram da Marb0r0Bets (pré-jogo e ao vivo).
 * Zero dependências externas, compatível com Node 22 strip-types e Vercel Serverless.
 * Reutiliza os quality gates (edge >= 3 pp, EV >= 2%, amostra >= 30 jogos),
 * deduplicação determinística e rate limit por chat_id (respeitando ~1 msg/s do Telegram).
 */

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
};

export type TelegramSubscriberPrefs = {
  chatId: string;
  active: boolean;
  preMatch: boolean;
  live: boolean;
  minEv: number;
  leagues: string[];
  updatedAt: string;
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
};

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

/** Formata o digest pré-jogo em MarkdownV2 seguro para o Telegram. */
export function formatPreMatchDigest(
  picks: TelegramAlertCandidate[],
  options: { nowIso?: string; appUrl?: string | null } = {}
): string {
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
    "",
  ];

  picks.forEach((p, idx) => {
    const evStr = `${p.expectedValue >= 0 ? "+" : ""}${(p.expectedValue * 100).toFixed(1)}%`;
    const edgeStr = `${p.edge >= 0 ? "+" : ""}${(p.edge * 100).toFixed(1)}pp`;
    lines.push(`${numBadge(idx)} ${e(`[${p.league}] ${p.match}`)}`);
    lines.push(`   Mercado: *${e(`${p.selection} (${p.market})`)}*`);
    lines.push(`   Odd: *${e(p.odds.toFixed(2))}* · EV: ${e(evStr)} · Edge: ${e(edgeStr)}`);
    lines.push(`   Confiança: ${e(gradeLabelPt(p.grade))}${p.alternativeLine ? ` · Alt: ${e(p.alternativeLine)}` : ""}`);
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
  lines.push(`_${e("Verificar odd antes de apostar. Gestão disciplinada ¼-Kelly. Para silenciar: /stop")}_`);
  return lines.join("\n");
}

/** Formata um alerta ao vivo em MarkdownV2 seguro para o Telegram. */
export function formatLiveEdgeAlert(
  event: TelegramLiveEventInput,
  evalResult: LiveMovementEvaluation,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const moveWord = event.newOdds >= event.oldOdds ? "subiu" : "desceu";
  const lines = [
    `*${e(`AO VIVO · ${event.minute}'`)}*`,
    "",
    `${e(`[${event.league}] ${event.match}`)} — *${e(event.score)}*`,
    `Mercado: *${e(`${event.selection} (${event.market})`)}* · Odd *${e(event.newOdds.toFixed(2))}*`,
    `EV: *${e(`+${(evalResult.newEv * 100).toFixed(1)}%`)}* \\(era ${e(`${evalResult.oldEv >= 0 ? "+" : ""}${(evalResult.oldEv * 100).toFixed(1)}%`)}\\)`,
    `Edge: *${e(`+${(evalResult.edge * 100).toFixed(1)}pp`)}* · odd ${e(`${moveWord} ${event.oldOdds.toFixed(2)} → ${event.newOdds.toFixed(2)}`)}`,
    "",
    `_${e("Janela curta — confirmar estado do jogo e odd atual antes de apostar.")}_`,
  ];
  const safeUrl = isValidPublicHttpUrl(appUrl);
  if (safeUrl) {
    lines.push(`Abrir app: ${e(safeUrl)}`);
  }
  return lines.join("\n");
}

/** Formata prognósticos pré-live baseados em odds reais de mercado + modelo (claramente rotulados). */
export function formatPreLiveRadarDigest(
  readings: TelegramPreLiveReading[],
  options: { nowIso?: string; appUrl?: string | null } = {}
): string {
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
    "",
  ];

  readings.forEach((r, idx) => {
    const kickoffLabel = r.kickoff
      ? new Date(r.kickoff).toLocaleString("pt-PT", {
          timeZone: "Europe/Lisbon",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";
    const totalXg = r.xgHome + r.xgAway;
    lines.push(`${numBadge(idx)} ${e(`[${r.league}] ${r.match}`)} · ${e(kickoffLabel)}`);
    lines.push(`   Tendência: *${e(r.pickLabel)}* @ *${e(r.odd.toFixed(2))}* \\(mercado justo ${e(r.fairProbPct.toFixed(0))}%\\)`);
    if (r.safeLine) lines.push(`   Proteção: ${e(r.safeLine)}`);
    lines.push(`   Golos: xG ${e(totalXg.toFixed(2))} · Over 2\\.5 ${e(r.over25Pct.toFixed(0))}% · BTTS ${e(r.bttsPct.toFixed(0))}%`);
    lines.push(
      `   _${e(`Fonte: ${r.book ?? "Mercado"} · Amostra histórica: ${r.historicalMatches} jogos`)}_`
    );
    lines.push("");
  });

  const safeUrl = isValidPublicHttpUrl(options.appUrl);
  if (safeUrl) lines.push(`Abrir app: ${e(safeUrl)}`);
  lines.push(
    `_${e("Leitura informativa de pré-live (ainda sem edge estatístico confirmado). Pede /picks ou /live a qualquer momento.")}_`
  );
  return lines.join("\n");
}

/** Formata leitura/prognóstico ao vivo com marcador, minuto, tendência e odds live quando disponíveis. */
export function formatLiveReadingAlert(
  reading: TelegramLiveReading,
  appUrl?: string | null
): string {
  const e = escapeTelegramMarkdownV2;
  const lines = [
    `*${e(`AO VIVO · PROGNÓSTICO ${reading.minute > 0 ? `${reading.minute}'` : ""}`.trim())}*`,
    `${e(`[${reading.league}] ${reading.match}`)} — *${e(reading.score)}*`,
    `Leitura: *${e(reading.trendLabel)}* \\(${e(reading.confidenceLabel)}\\)`,
    `Tendência de golos: Over 2\\.5 ${e(reading.over25Pct.toFixed(0))}% · BTTS ${e(reading.bttsPct.toFixed(0))}%`,
    reading.liveOdds
      ? `Odds live: 1 *${e(reading.liveOdds.home.toFixed(2))}* · X *${e(reading.liveOdds.draw.toFixed(2))}* · 2 *${e(reading.liveOdds.away.toFixed(2))}*`
      : `Odds live: _${e("indisponíveis neste feed (análise baseada no estado do jogo)")}_`,
    `_${e(`Base histórica: ${reading.historicalMatches} jogos · Confirmar estado e odd antes de apostar.`)}_`,
  ];
  const safeUrl = isValidPublicHttpUrl(appUrl);
  if (safeUrl) lines.push(`Abrir app: ${e(safeUrl)}`);
  return lines.join("\n");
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
  command: "start" | "stop" | "status" | "ajuda" | "ev" | "picks" | "live" | null;
  value?: number;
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
  if (cmd === "/live" || cmd === "/aovivo") return { command: "live" };
  if (cmd === "/ev") {
    const parsed = Number(String(rawArg ?? "").replace(",", "."));
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 30) {
      return { command: "ev", value: parsed / 100 };
    }
    return { command: "ev" };
  }
  return { command: null };
}
