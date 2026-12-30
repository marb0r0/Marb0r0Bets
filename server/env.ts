import { API_SPORTS_LIGADA } from "../src/lib/fontes.ts";
// Server environment validation (fail-closed in production, never leaks secret values).

export interface ServerEnvValidationReport {
  environment: "production" | "preview" | "development";
  productionReady: boolean;
  missingRequired: string[];
  weakRequired: string[];
  configured: {
    database: boolean;
    accessPassword: boolean;
    sessionSecret: boolean;
    geminiApi: boolean;
    sportsApi: boolean;
    ggscoreApi: boolean;
    telegramBot: boolean;
    cronSecret: boolean;
  };
}

export function resolveRuntimeEnvironment(
  env: NodeJS.ProcessEnv = process.env
): ServerEnvValidationReport["environment"] {
  if (env.VERCEL_ENV === "production") return "production";
  if (env.VERCEL_ENV === "preview") return "preview";
  if (env.NODE_ENV === "production") return "production";
  return "development";
}

export function validateServerEnv(
  env: NodeJS.ProcessEnv = process.env
): ServerEnvValidationReport {
  const environment = resolveRuntimeEnvironment(env);
  const databaseUrl = (env.DATABASE_URL ?? "").trim();
  const accessPasswordHash = (env.APP_ACCESS_PASSWORD_HASH ?? "").trim();
  const accessPassword = env.APP_ACCESS_PASSWORD ?? "";
  const sessionSecret = env.APP_SESSION_SECRET ?? "";
  const hasValidHash = accessPasswordHash.startsWith("scrypt:") && accessPasswordHash.split(":").length === 3;
  const hasValidLegacyPass = accessPassword.length >= 16;

  const missingRequired: string[] = [];
  const weakRequired: string[] = [];

  if (!databaseUrl) missingRequired.push("DATABASE_URL");
  else if (!/^postgres(ql)?:\/\//i.test(databaseUrl)) weakRequired.push("DATABASE_URL");

  if (!accessPasswordHash && !accessPassword) missingRequired.push("APP_ACCESS_PASSWORD");
  else if (!hasValidHash && !hasValidLegacyPass) weakRequired.push("APP_ACCESS_PASSWORD");

  if (!sessionSecret) missingRequired.push("APP_SESSION_SECRET");
  else if (sessionSecret.length < 32) weakRequired.push("APP_SESSION_SECRET");

  const productionReady = missingRequired.length === 0 && weakRequired.length === 0;

  return {
    environment,
    productionReady,
    missingRequired,
    weakRequired,
    configured: {
      database: Boolean(databaseUrl) && !weakRequired.includes("DATABASE_URL"),
      accessPassword: hasValidHash || hasValidLegacyPass,
      sessionSecret: sessionSecret.length >= 32,
      geminiApi: Boolean((env.GEMINI_API_KEY ?? "").trim()),
      sportsApi: Boolean((env.SPORTS_API_KEY ?? "").trim()),
      ggscoreApi: Boolean((env.GGSCORE_API_KEY ?? "").trim()),
      telegramBot: Boolean((env.TELEGRAM_BOT_TOKEN ?? "").trim() && (env.TELEGRAM_CHAT_ID ?? "").trim()),
      cronSecret: Boolean((env.CRON_SECRET ?? "").trim()),
    },
  };
}

/**
 * Throws a safe diagnostic error (without exposing secret values) when running
 * in strict production mode with missing or weak required env vars.
 */
export function assertProductionEnv(env: NodeJS.ProcessEnv = process.env): ServerEnvValidationReport {
  const report = validateServerEnv(env);
  if (report.environment === "production" && !report.productionReady) {
    const problems = [
      ...(report.missingRequired.length ? [`missing=${report.missingRequired.join(",")}`] : []),
      ...(report.weakRequired.length ? [`weak=${report.weakRequired.join(",")}`] : []),
    ].join(" ");
    throw new Error(`Invalid production environment configuration (${problems})`);
  }
  return report;
}

/** A mesma conta gratuita da API-Sports serve o futebol, o andebol e o voleibol. Com a fonte desligada é como se não houvesse chave: ninguém lhe faz pedidos. */
export const apiFootballKey = (ligada = API_SPORTS_LIGADA): string => (ligada ? (process.env.API_FOOTBALL_KEY ?? process.env.APISPORTS_KEY ?? "").trim() : "");
