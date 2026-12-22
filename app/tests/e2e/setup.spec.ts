import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD || "e2e-password";
const READS = new Set(["/api/login", "/api/analytics/query", "/api/analytics/drilldown", "/api/analytics/savings", "/api/transactions/search"]);

interface Meta {
  plaid_configured: boolean;
  ask_configured: boolean;
  plaid_items: { id: number; institution: string; status: string }[];
}

let meta: Meta;

test.beforeEach(async ({ page }) => {
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET" || READS.has(new URL(req.url()).pathname)) return route.continue();
    return route.abort();
  });
  await page.addLocatorHandler(page.getByRole("dialog", { name: "Take a tour of Spend Lens?" }), () => page.keyboard.press("Escape"));
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
  meta = await (await page.request.get("/api/meta")).json();
});

function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("response", (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
  return problems;
}

async function heading(page: Page, path: string, title: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("Overview shows spending data", async ({ page }) => {
  const problems = watch(page);
  const health = await (await page.request.get("/api/health")).json();
  expect(Number(health.transactions)).toBeGreaterThan(0);
  await heading(page, "/", "Overview");
  await expect(page.getByText("Total spend")).toBeVisible();
  await expect(page.getByText("Spending by category")).toBeVisible();
  expect(problems).toEqual([]);
});

test("an account has a Plaid connection", async ({ page }) => {
  test.skip(!meta.plaid_configured, "the app has no Plaid keys");
  const ok = meta.plaid_items.find((i) => i.status === "ok");
  expect(ok, "a Plaid connection with status ok").toBeTruthy();
  await heading(page, "/accounts", "Accounts");
  await expect(page.getByRole("region", { name: ok!.institution }).getByText("Connected", { exact: true })).toBeVisible();
});

test("the sync status shows", async ({ page }) => {
  const problems = watch(page);
  expect((await page.request.get("/api/sync-runs")).ok()).toBe(true);
  await heading(page, "/accounts", "Accounts");
  if (meta.plaid_items.length > 0) await expect(page.getByText(/^Last sync:/).first()).toBeVisible();
  await expect(page.getByText("Sync and import history")).toBeVisible();
  expect(problems).toEqual([]);
});

test("Ask opens with a question box", async ({ page }) => {
  test.skip(!meta.ask_configured, "the app has no Anthropic key");
  await page.goto("/");
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(page.getByRole("textbox", { name: /ask/i })).toBeVisible();
});

test("Trips loads", async ({ page }) => {
  const problems = watch(page);
  await heading(page, "/trips", "Trips");
  expect((await page.request.get("/api/trips")).ok()).toBe(true);
  expect(problems).toEqual([]);
});

test("Rules lists the rules", async ({ page }) => {
  const problems = watch(page);
  await heading(page, "/rules", "Rules");
  await expect(page.getByRole("table", { name: "Rules list" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the offline page and the service worker are served", async ({ page }) => {
  expect((await page.request.get("/sw.js")).ok()).toBe(true);
  await page.goto("/offline.html");
  await expect(page.getByRole("heading", { name: "You are offline" })).toBeVisible();
});
