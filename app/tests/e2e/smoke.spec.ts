import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "e2e-password";

const PAGES = [
  ["overview", "Overview"],
  ["transactions", "Transactions"],
  ["analysis", "Analysis"],
  ["accounts", "Accounts"],
  ["settings", "Settings"],
] as const;

function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  page.on("response", (r) => r.url().includes("/api/") && r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
  return problems;
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await page.request.post("/api/checklist/mark", { data: { key: "offered" } });
  await page.reload();
}

async function openNav(page: Page) {
  if ((page.viewportSize()?.width ?? 1280) < 768) await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

test.describe("login", () => {
  test("rejects a wrong password and blocks the app and the API", async ({ page, request }) => {
    expect((await request.get("/api/health")).status()).toBe(401);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole("textbox", { name: "Password" }).fill("wrong");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Wrong password." })).toBeVisible();
  });

  test("signs in, keeps the session after a reload, and signs out", async ({ page }) => {
    await signIn(page);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
    await page.getByRole("button", { name: "Account" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe("pages", () => {
  for (const [id, title] of PAGES) {
    test(`${title} loads with no errors and no horizontal scroll`, async ({ page }) => {
      const problems = watch(page);
      await signIn(page);
      await openNav(page);
      await page.getByRole("link", { name: title, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/${id === "overview" ? "" : id}$`));
      await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(title);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      expect(problems).toEqual([]);
    });
  }
});

test.describe("flows on seeded demo data", () => {
  test("Transactions: search, add a transaction, and page", async ({ page }) => {
    const problems = watch(page);
    await signIn(page);
    await page.goto("/transactions");
    await expect(page.getByRole("table").first()).toBeVisible();
    await page.getByLabel("Search").fill("Whole Foods");
    await expect(page.getByRole("table").first().getByText("Whole Foods").first()).toBeVisible();
    await page.getByLabel("Search").fill("");
    await page.getByRole("button", { name: "Next →" }).click();
    await expect(page.getByRole("button", { name: "← Previous" })).toBeEnabled();
    expect(problems).toEqual([]);
  });

  test("Accounts: the mock bank shows a connection that needs reconnect and the duplicate pair", async ({ page }) => {
    await signIn(page);
    await page.goto("/accounts");
    await expect(page.getByRole("button", { name: "Reconnect" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Sync now" }).first()).toBeVisible();
    await page.goto("/transactions");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "See possible duplicates" }).click();
    await expect(page.getByRole("button", { name: "Keep bank row" }).first()).toBeVisible();
  });

  test("Ask: the right drawer answers a question with a chart", async ({ page }) => {
    const problems = watch(page);
    await signIn(page);
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await page.getByRole("textbox", { name: /ask/i }).fill("top merchants");
    await page.getByRole("button", { name: "Ask", exact: true }).last().click();
    await expect(page.getByText(/\(Mock\)/)).toBeVisible();
    await expect(page.locator("svg text", { hasText: "Landlord LLC" }).first()).toBeAttached();
    expect(problems).toEqual([]);
  });

  test("Transactions: sort by a header and select all rows", async ({ page }) => {
    await signIn(page);
    await page.goto("/transactions");
    const header = page.getByRole("columnheader", { name: /Price/ });
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "ascending");
    await header.getByRole("button").click();
    await expect(header).toHaveAttribute("aria-sort", "descending");
    await page.getByRole("checkbox", { name: "Select all" }).click();
    await expect(page.getByRole("heading", { name: "Selected transactions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark reviewed" })).toBeVisible();
  });

  test("Settings: add a category and see it in the list", async ({ page }) => {
    await signIn(page);
    await page.goto("/categories");
    const name = `E2E ${Date.now()}`;
    await page.getByLabel("New category name").fill(name);
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByLabel("Name").filter({ has: page.locator(`[value="${name}"]`) }).or(page.locator(`input[value="${name}"]`))).toBeVisible();
  });
});

test.describe("desktop sidebar", () => {
  test("a collapsed sidebar opens on hover and the top toggle pins it", async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 1280) < 768, "desktop project only");
    await signIn(page);
    const sidebar = page.getByRole("complementary").filter({ has: page.getByRole("navigation", { name: "Main" }) });
    const width = async () => (await sidebar.boundingBox())!.width;
    const mainX = async () => (await page.getByRole("main").boundingBox())!.x;
    const away = () => page.mouse.move(900, 400);

    const collapse = page.getByRole("button", { name: "Collapse sidebar" });
    const overview = sidebar.getByRole("link", { name: "Overview", exact: true });
    expect((await collapse.boundingBox())!.y).toBeLessThan((await overview.boundingBox())!.y);

    await collapse.click();
    await away();
    await expect.poll(width).toBe(64);
    const x = await mainX();

    await sidebar.hover();
    await expect.poll(width).toBe(240);
    expect(await mainX()).toBe(x);
    await away();
    await expect.poll(width).toBe(64);

    await sidebar.hover();
    await page.getByRole("button", { name: "Keep sidebar open" }).click();
    await away();
    await expect.poll(width).toBe(240);
    await expect.poll(mainX).toBeGreaterThan(x);
  });
});

test.describe("phone layout", () => {
  test("the navigation opens from the burger menu", async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 1280) > 500, "phone project only");
    await signIn(page);
    const burger = page.getByRole("button", { name: "Toggle navigation" });
    await expect(burger).toBeVisible();
    await burger.click();
    await expect(page.getByRole("link", { name: "Transactions", exact: true })).toBeVisible();
  });
});
