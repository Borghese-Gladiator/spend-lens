import { createHmac } from "node:crypto";

export interface Settings {
  databaseUrl: string;
  databaseUrlPooled: string;
  pgliteDir: string;
  currency: string;
  appSecretKey: string;
  cronSecret: string;
  sessionSecret: string;
  plaidClientId: string;
  plaidSecret: string;
  plaidEnv: "sandbox" | "production";
  anthropicApiKey: string;
  model: string;
}

const derive = (root: string | undefined, label: string) =>
  root ? createHmac("sha256", root).update(label).digest("hex") : "";

export function loadSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  return {
    databaseUrl: env.DATABASE_URL ?? "",
    databaseUrlPooled: env.DATABASE_URL_POOLED ?? "",
    pgliteDir: env.PGLITE_DIR ?? ".data/pglite",
    currency: env.CURRENCY ?? "USD",
    appSecretKey: env.APP_SECRET_KEY || derive(env.ROOT_SECRET, "app-secret-key"),
    cronSecret: env.CRON_SECRET || derive(env.ROOT_SECRET, "cron-secret"),
    sessionSecret: env.SESSION_SECRET || derive(env.ROOT_SECRET, "session-secret"),
    plaidClientId: env.PLAID_CLIENT_ID ?? "",
    plaidSecret: env.PLAID_SECRET ?? "",
    plaidEnv: env.PLAID_ENV === "production" ? "production" : "sandbox",
    anthropicApiKey: env.ANTHROPIC_API_KEY ?? "",
    model: env.MODEL ?? "claude-opus-5-5",
  };
}
