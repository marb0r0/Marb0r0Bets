import { dispatchEspnProxy } from "../espn-proxy.ts";
import {
  applySecurityHeaders,
  sendMethodNotAllowed,
  type ApiRequest,
  type ApiResponse,
} from "../http-utils.ts";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  applySecurityHeaders(res);
  if (req.method !== "GET") return sendMethodNotAllowed(res, "GET");

  const urlObj = new URL(req.url || "/", "https://marb0ro-bets.vercel.app");
  const query: Record<string, string | string[]> = Object.fromEntries(urlObj.searchParams.entries());
  if (req.query && typeof req.query === "object") {
    for (const [k, v] of Object.entries(req.query)) {
      if (v !== undefined) query[k] = v;
    }
  }

  const rawRoute = Array.isArray(query.route)
    ? query.route.join("/")
    : typeof query.route === "string" && query.route.trim()
      ? query.route
      : urlObj.pathname.replace(/^\/api\/espn\/?/, "");

  const handled = await dispatchEspnProxy(rawRoute, query, res, fetch, {
    edgeCache: true,
  });
  if (!handled) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ error: "espn_route_not_found" });
  }
}
