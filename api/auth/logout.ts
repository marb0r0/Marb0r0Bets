// @ts-nocheck
import { clearSessionCookie, requireSameOrigin, SESSION_COOKIE } from "../../server/auth.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "method_not_allowed" }); }
  if (!requireSameOrigin(req, res)) return;
  res.setHeader("Set-Cookie", SESSION_COOKIE + "=; " + clearSessionCookie());
  return res.status(200).json({ authenticated: false });
}
