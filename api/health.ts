// @ts-nocheck
import { isAuthConfigured } from "../server/auth.ts";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "method_not_allowed" });
  }
  return res.status(200).json({
    ok: true,
    mode: "production",
    runtime: "vercel",
    authConfigured: isAuthConfigured(),
    databaseConfigured: Boolean(process.env.DATABASE_URL),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
}
