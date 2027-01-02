import { waitUntil } from "@vercel/functions";
import { refreshControls } from "../server/acessos.ts";
import adminHandler from "../server/handlers/admin.ts";
import aiAnalyzeHandler from "../server/handlers/ai-analyze.ts";
import aoVivoHandler from "../server/handlers/ao-vivo.ts";
import authHandler from "../server/handlers/auth.ts";
import avisosHandler from "../server/handlers/avisos.ts";
import bankrollHandler from "../server/handlers/bankroll.ts";
import closingLinesHandler from "../server/handlers/closing-lines.ts";
import oddsHandler from "../server/handlers/odds.ts";
import dadosHandler from "../server/handlers/dados.ts";
import resultadosHandler from "../server/handlers/resultados.ts";
import conversaHandler from "../server/handlers/conversa.ts";
import copiaHandler from "../server/handlers/copia.ts";
import cs2Handler from "../server/handlers/cs2.ts";
import casasHandler from "../server/handlers/casas.ts";
import equipaHandler from "../server/handlers/equipa.ts";
import duvidasHandler from "../server/handlers/duvidas.ts";
import espnHandler from "../server/handlers/espn.ts";
import footballBoardHandler from "../server/handlers/football-board.ts";
import healthHandler from "../server/handlers/health.ts";
import modalidadesHandler from "../server/handlers/modalidades.ts";
import multiSportLiveHandler from "../server/handlers/multi-sport-live.ts";
import multiSportHandler from "../server/handlers/multi-sport.ts";
import stateHandler from "../server/handlers/state.ts";
import telegramHandler from "../server/handlers/telegram.ts";
import { clockNeeded, startClock } from "../server/relogio.ts";
import {
  applySecurityHeaders,
  type ApiHandler,
  type ApiRequest,
  type ApiResponse,
  type QueryValue,
} from "../server/http-utils.ts";

function readQueryValue(value: QueryValue): string {
  if (Array.isArray(value)) return value.join("/");
  return typeof value === "string" ? value : "";
}

function buildMergedQuery(req: ApiRequest): Record<string, string | string[]> {
  const merged: Record<string, string | string[]> = {};
  try {
    const urlObj = new URL(req.url || "/", "https://marb0ro-bets.vercel.app");
    urlObj.searchParams.forEach((value, key) => {
      if (key === "__route") return;
      const prev = merged[key];
      if (prev === undefined) {
        merged[key] = value;
      } else if (Array.isArray(prev)) {
        prev.push(value);
      } else {
        merged[key] = [prev, value];
      }
    });
  } catch {
    // Ignore malformed URLs and rely on req.query.
  }

  if (req.query && typeof req.query === "object") {
    for (const [key, value] of Object.entries(req.query)) {
      if (key === "__route" || value === undefined) continue;
      merged[key] = value;
    }
  }
  return merged;
}

function resolveRoute(req: ApiRequest): string {
  let raw = readQueryValue(req.query?.__route).trim();
  if (!raw) {
    try {
      const urlObj = new URL(req.url || "/", "https://marb0ro-bets.vercel.app");
      raw = urlObj.searchParams.get("__route") || urlObj.pathname;
    } catch {
      raw = "";
    }
  }
  try {
    raw = decodeURIComponent(raw);
  } catch {
    // Keep raw string if percent-decoding fails.
  }
  return raw
    .replace(/^\/+/, "")
    .replace(/^api\/+/, "")
    .replace(/\/+$/, "");
}

function wrapRequest(req: ApiRequest, query: Record<string, string | string[]>): ApiRequest {
  return new Proxy(req, {
    get(target, prop, receiver) {
      if (prop === "query") return query;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

function resolveDispatch(route: string, query: Record<string, string | string[]>): ApiHandler | null {
  if (!route || route === "router" || route.includes("..")) return null;

  if (route === "health") return healthHandler;
  if (route === "admin") return adminHandler;
  if (route === "duvidas") return duvidasHandler;
  if (route === "state") return stateHandler;
  if (route === "closing-lines") return closingLinesHandler;
  if (route === "closing-lines/track") {
    query.action = "track";
    return closingLinesHandler;
  }
  if (route === "football-board") return footballBoardHandler;
  if (route === "ao-vivo") return aoVivoHandler;
  if (route === "conversa") return conversaHandler;
  if (route === "resultados") return resultadosHandler;
  if (route.startsWith("avisos/")) {
    query.action = route.slice("avisos/".length);
    return avisosHandler;
  }
  if (route === "espn") return espnHandler;
  if (route.startsWith("espn/")) {
    const subRoute = route.slice("espn/".length);
    if (!subRoute) return null;
    query.route = subRoute;
    return espnHandler;
  }
  if (route === "odds") return oddsHandler;
  if (route.startsWith("dados/")) {
    query.action = route.slice("dados/".length);
    return dadosHandler;
  }
  if (route === "casas") return casasHandler;
  if (route === "equipa") return equipaHandler;
  if (route === "copia") return copiaHandler;
  if (route === "cs2") return cs2Handler;
  if (route === "modalidades") return modalidadesHandler;
  if (route === "multi-sport") return multiSportHandler;
  if (route === "multi-sport-live") return multiSportLiveHandler;
  if (route === "ai/analyze") return aiAnalyzeHandler;
  if (route.startsWith("auth/")) {
    const action = route.slice("auth/".length);
    if (!action || action.includes("/")) return null;
    query.action = action;
    return authHandler;
  }
  if (route.startsWith("bankroll/")) {
    const action = route.slice("bankroll/".length);
    if (!action || action.includes("/")) return null;
    query.action = action;
    return bankrollHandler;
  }
  if (route === "telegram" || route.startsWith("telegram/")) {
    const action = route === "telegram" ? "status" : route.slice("telegram/".length);
    if (action.includes("/")) return null;
    query.action = action || "status";
    return telegramHandler;
  }
  return null;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  const route = resolveRoute(req);
  const query = buildMergedQuery(req);
  const target = resolveDispatch(route, query);
  if (!target) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ error: "api_route_not_found" });
  }
  // Se o relógio do ao vivo parou, qualquer visita volta a pô-lo a andar.
  const host = readQueryValue(req.headers?.["x-forwarded-host"] ?? req.headers?.host);
  if (clockNeeded(host)) waitUntil(startClock().catch(() => undefined));
  try {
    // Quem traz sessão é confirmado com os controlos do administrador: uma sessão terminada deixa de valer.
    if (readQueryValue(req.headers?.cookie).includes("mb_session=")) await refreshControls();
    return await target(wrapRequest(req, query), res);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "api_router_unhandled_error",
        route,
        method: req.method ?? "UNKNOWN",
        message: error instanceof Error ? error.message : String(error),
      })
    );
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "internal_server_error" });
  }
}
