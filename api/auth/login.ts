// @ts-nocheck
import { createSessionToken, passwordMatches, requireSameOrigin, SESSION_COOKIE, sessionCookieOptions } from "../_lib/auth.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!process.env.APP_ACCESS_PASSWORD || !process.env.APP_SESSION_SECRET) return res.status(503).json({ error: "auth_not_configured" });
  if (!requireSameOrigin(req, res)) return;
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!passwordMatches(password)) return res.status(401).json({ error: "invalid_credentials" });
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=" + createSessionToken() + "; " + sessionCookieOptions());
  return res.status(200).json({ authenticated: true });
}
