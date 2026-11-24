// @ts-nocheck
import { hasValidSession, isAuthConfigured } from "../../server/auth.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!isAuthConfigured() || !process.env.DATABASE_URL) return res.status(503).json({ authenticated: false, error: "auth_not_configured" });
  return res.status(200).json({ authenticated: hasValidSession(req) });
}
