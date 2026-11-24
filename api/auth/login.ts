// @ts-nocheck
import { createSessionToken, isAuthConfigured, passwordMatches, requireSameOrigin, SESSION_COOKIE, sessionCookieOptions } from "../../server/auth.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!isAuthConfigured() || !process.env.DATABASE_URL) return res.status(503).json({ error: "auth_not_configured" });
  if (!requireSameOrigin(req, res)) return;
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!passwordMatches(password)) return res.status(401).json({ error: "invalid_credentials" });
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + createSessionToken() + "; " + sessionCookieOptions());
  return res.status(200).json({ authenticated: true });
}
