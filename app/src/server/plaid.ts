/**
 * Plaid adapter: Link token, token exchange, accounts, and cursor-based /transactions/sync.
 *
 * Plaid amounts are positive for money out. This app stores negative for money out.
 * The access token is encrypted at rest and never leaves the server.
 */
import type { Settings } from "./config";
import { decrypt, encrypt } from "./crypto";
import { categoryIdFor, one, scalar, type Db, type Row } from "./db";
import { pruneHistory } from "./history";
import { applyRules } from "./rules";

const HOSTS = { sandbox: "https://sandbox.plaid.com", production: "https://production.plaid.com" };
const MAX_RESTARTS = 3;
export const SYNC_RUNNING = "SYNC_ALREADY_RUNNING";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export class PlaidError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 0,
  ) {
    super(`${code}: ${message}`);
  }
}

export type PlaidClientOptions = { timeoutMs?: number; retries?: number; retryDelayMs?: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class PlaidClient {
  readonly timeoutMs: number;
  readonly retries: number;
  readonly retryDelayMs: number;

  constructor(
    readonly settings: Settings,
    private fetchFn: typeof fetch = fetch,
    opts: PlaidClientOptions = {},
  ) {
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.retries = opts.retries ?? 3;
    this.retryDelayMs = opts.retryDelayMs ?? 500;
  }

  get configured(): boolean {
    return Boolean(this.settings.plaidClientId && this.settings.plaidSecret);
  }

  async post(path: string, body: Json): Promise<Json> {
    if (!this.configured) throw new PlaidError("NOT_CONFIGURED", "set PLAID_CLIENT_ID and PLAID_SECRET");
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.once(path, body);
      } catch (e) {
        const retryable = e instanceof PlaidError && (e.code === "NETWORK_ERROR" || e.status >= 500 || e.status === 429);
        if (!retryable || attempt >= this.retries) throw e;
        await sleep(this.retryDelayMs * 2 ** attempt);
      }
    }
  }

  private async once(path: string, body: Json): Promise<Json> {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        ctrl.abort();
        reject(new PlaidError("TIMEOUT", `Plaid did not answer within ${this.timeoutMs} ms (${path})`));
      }, this.timeoutMs);
    });
    const request = async () => {
      let resp: Response;
      try {
        resp = await this.fetchFn(`${HOSTS[this.settings.plaidEnv]}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ client_id: this.settings.plaidClientId, secret: this.settings.plaidSecret, ...body }),
          signal: ctrl.signal,
        });
      } catch {
        if (ctrl.signal.aborted) return timeout;
        throw new PlaidError("NETWORK_ERROR", `could not reach Plaid (${path})`);
      }
      const text = await resp.text();
      let data: Json = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        if (resp.status < 400) throw new PlaidError("BAD_RESPONSE", `Plaid sent invalid JSON (${path})`);
      }
      if (resp.status >= 400)
        throw new PlaidError(
          String(data.error_code ?? resp.status),
          String(data.error_message ?? "Plaid request failed"),
          resp.status,
        );
      return data;
    };
    try {
      return await Promise.race([request(), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
}

export async function createLinkToken(client: PlaidClient, accessToken?: string): Promise<string> {
  const data = await client.post("/link/token/create", {
    client_name: "Spend Lens",
    language: "en",
    country_codes: ["US", "CA"],
    user: { client_user_id: "owner" },
    ...(accessToken
      ? { access_token: accessToken }
      : { products: ["transactions"], transactions: { days_requested: 730 } }),
  });
  return String(data.link_token);
}

function readToken(enc: string, client: PlaidClient): string {
  try {
    return decrypt(enc, client.settings.appSecretKey);
  } catch {
    throw new PlaidError("TOKEN_UNREADABLE", "the saved bank token cannot be read. Remove this connection and connect the bank again");
  }
}

export async function createUpdateLinkToken(db: Db, client: PlaidClient, itemPk: number): Promise<string | null> {
  const enc = await scalar<string | undefined>(db, "SELECT access_token_enc FROM plaid_items WHERE id = ?", [itemPk]);
  if (enc === undefined) return null;
  return createLinkToken(client, readToken(enc, client));
}

export async function disconnectItem(
  db: Db,
  client: PlaidClient,
  itemPk: number,
  deleteData: boolean,
): Promise<{ plaid_removed: boolean } | null> {
  const enc = await scalar<string | undefined>(db, "SELECT access_token_enc FROM plaid_items WHERE id = ?", [itemPk]);
  if (enc === undefined) return null;
  let plaid_removed = false;
  try {
    await client.post("/item/remove", { access_token: readToken(enc, client) });
    plaid_removed = true;
  } catch {}
  await db.tx(async (t) => {
    if (deleteData) await t.query("DELETE FROM accounts WHERE plaid_item_id = ?", [itemPk]);
    else await t.query("UPDATE accounts SET plaid_item_id = NULL WHERE plaid_item_id = ?", [itemPk]);
    await t.query("DELETE FROM plaid_items WHERE id = ?", [itemPk]);
  });
  return { plaid_removed };
}

export async function syncableItemIds(db: Db): Promise<number[]> {
  const rows = await db.query<{ id: number }>("SELECT id FROM plaid_items WHERE status != 'reconnect' ORDER BY id");
  return rows.map((r) => r.id);
}

export async function markReconnected(db: Db, itemPk: number): Promise<boolean> {
  const rows = await db.query("UPDATE plaid_items SET status = 'ok', error = NULL WHERE id = ? RETURNING id", [itemPk]);
  return rows.length > 0;
}

export async function exchangePublicToken(
  db: Db,
  client: PlaidClient,
  publicToken: string,
  institution: string | null,
): Promise<number> {
  const data = await client.post("/item/public_token/exchange", { public_token: publicToken });
  const tokenEnc = encrypt(data.access_token, client.settings.appSecretKey);
  return Number(
    await scalar(
      db,
      `INSERT INTO plaid_items (item_id, institution, access_token_enc) VALUES (?, ?, ?)
       ON CONFLICT (item_id) DO UPDATE SET access_token_enc = excluded.access_token_enc, status = 'ok', error = NULL
       RETURNING id`,
      [data.item_id, institution, tokenEnc],
    ),
  );
}

async function upsertAccounts(db: Db, itemPk: number, institution: string | null, accounts: Json[]) {
  for (const a of accounts) {
    const bal = a.balances ?? {};
    await db.query(
      `INSERT INTO accounts (name, type, institution, source, source_id, plaid_item_id, currency, balance, balance_at)
       VALUES (?, ?, ?, 'plaid', ?, ?, ?, ?, now())
       ON CONFLICT (source, source_id) DO UPDATE SET
         balance = excluded.balance, balance_at = excluded.balance_at, type = excluded.type,
         plaid_item_id = excluded.plaid_item_id, institution = excluded.institution`,
      [
        a.official_name || a.name || "Account",
        a.subtype || a.type || "other",
        institution,
        a.account_id,
        itemPk,
        String(bal.iso_currency_code || "USD").toUpperCase(),
        bal.current ?? null,
      ],
    );
  }
}

export const sentence = (code: string) => {
  const s = code.replace(/_/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

async function category(db: Db, t: Json): Promise<number | null> {
  const { primary, detailed } = t.personal_finance_category ?? {};
  if (!primary) return null;
  const name = detailed?.startsWith(`${primary}_`) ? detailed.slice(primary.length + 1) : primary;
  return categoryIdFor(db, sentence(name), sentence(primary));
}

async function fetchAll(client: PlaidClient, token: string, cursor: string | null) {
  for (let attempt = 0; attempt < MAX_RESTARTS; attempt++) {
    const added: Json[] = [];
    const modified: Json[] = [];
    const removed: Json[] = [];
    let accounts: Json[] = [];
    let next = cursor;
    try {
      for (;;) {
        const page = await client.post("/transactions/sync", {
          access_token: token,
          count: 500,
          ...(next ? { cursor: next } : {}),
        });
        added.push(...(page.added ?? []));
        modified.push(...(page.modified ?? []));
        removed.push(...(page.removed ?? []));
        accounts = page.accounts ?? accounts;
        next = page.next_cursor;
        if (!page.has_more) return { added, modified, removed, accounts, cursor: next };
      }
    } catch (e) {
      if (!(e instanceof PlaidError && e.code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION")) throw e;
    }
  }
  throw new PlaidError("SYNC_RESTART_LIMIT", "Plaid data kept changing during sync; try again");
}

async function apply(db: Db, data: Awaited<ReturnType<typeof fetchAll>>): Promise<[number, number, number]> {
  let added = 0;
  let modified = 0;
  let removed = 0;
  const newIds: number[] = [];
  for (const t of data.added) {
    const acct = await one<{ id: number; history_cutover: string | null }>(
      db,
      "SELECT id, history_cutover FROM accounts WHERE source = 'plaid' AND source_id = ?",
      [t.account_id],
    );
    if (!acct || (acct.history_cutover && String(t.date) < acct.history_cutover)) continue;
    const account = acct.id;
    const carry: Row | undefined = t.pending_transaction_id
      ? await one(
          db,
          `SELECT category_id, merchant, tags, notes, type, reviewed FROM transactions
           WHERE source = 'plaid' AND source_id = ? AND user_edited`,
          [t.pending_transaction_id],
        )
      : undefined;
    const ins = await db.query<{ id: number }>(
      `INSERT INTO transactions
         (source, source_id, account_id, date, amount, currency, payee_raw, merchant,
          category_id, tags, notes, type, is_pending, reviewed, user_edited, raw)
       VALUES ('plaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (source, source_id) DO NOTHING RETURNING id`,
      [
        t.transaction_id,
        account,
        t.date,
        -Number(t.amount),
        String(t.iso_currency_code || "USD").toUpperCase(),
        t.name ?? null,
        carry ? carry.merchant : t.merchant_name || t.name,
        carry ? carry.category_id : await category(db, t),
        carry?.tags ?? [],
        carry?.notes ?? null,
        carry?.type ?? null,
        Boolean(t.pending),
        Boolean(carry?.reviewed),
        Boolean(carry),
        JSON.stringify(t),
      ],
    );
    newIds.push(...ins.map((r) => Number(r.id)));
    if (ins.length && t.pending_transaction_id) {
      await db.query(
        `INSERT INTO trip_transactions (trip_id, transaction_id, amount)
         SELECT l.trip_id, ?, l.amount FROM trip_transactions l
         JOIN transactions p ON p.id = l.transaction_id AND p.source = 'plaid' AND p.source_id = ?
         ON CONFLICT DO NOTHING`,
        [ins[0].id, t.pending_transaction_id],
      );
      await db.query(
        `UPDATE transactions ch SET parent_id = ?, date = ?, is_pending = ? FROM transactions p
         WHERE ch.parent_id = p.id AND p.source = 'plaid' AND p.source_id = ? AND p.amount = ?`,
        [ins[0].id, t.date, Boolean(t.pending), t.pending_transaction_id, -Number(t.amount)],
      );
    }
    added++;
  }
  await applyRules(db, newIds);
  for (const t of data.modified) {
    await db.query(
      `WITH gone AS (
         DELETE FROM transactions ch USING transactions p
         WHERE ch.parent_id = p.id AND p.source = 'plaid' AND p.source_id = ? AND p.amount <> ? RETURNING p.id)
       UPDATE transactions SET reviewed = FALSE WHERE id IN (SELECT id FROM gone)`,
      [t.transaction_id, -Number(t.amount)],
    );
    await db.query(
      `UPDATE transactions ch SET date = ?, is_pending = ? FROM transactions p
       WHERE ch.parent_id = p.id AND p.source = 'plaid' AND p.source_id = ?`,
      [t.date, Boolean(t.pending), t.transaction_id],
    );
    await db.query(
      `UPDATE transactions SET
         date = ?, amount = ?, payee_raw = ?, is_pending = ?, raw = ?, updated_at = now(),
         merchant = CASE WHEN user_edited THEN merchant ELSE ? END,
         category_id = CASE WHEN user_edited THEN category_id ELSE ?::bigint END
       WHERE source = 'plaid' AND source_id = ?`,
      [
        t.date,
        -Number(t.amount),
        t.name ?? null,
        Boolean(t.pending),
        JSON.stringify(t),
        t.merchant_name || t.name,
        await category(db, t),
        t.transaction_id,
      ],
    );
    modified++;
  }
  for (const r of data.removed) {
    await db.query(
      `DELETE FROM transactions WHERE (source = 'plaid' AND source_id = ?)
         OR parent_id IN (SELECT id FROM transactions WHERE source = 'plaid' AND source_id = ?)`,
      [r.transaction_id, r.transaction_id],
    );
    removed++;
  }
  return [added, modified, removed];
}

export async function syncItem(db: Db, client: PlaidClient, itemPk: number) {
  const item = await one<{ access_token_enc: string; cursor: string | null; institution: string | null }>(
    db,
    `UPDATE plaid_items SET sync_started_at = now()
     WHERE id = ? AND (sync_started_at IS NULL OR sync_started_at < now() - interval '10 minutes')
     RETURNING *`,
    [itemPk],
  );
  if (!item) {
    if (await scalar(db, "SELECT 1 FROM plaid_items WHERE id = ?", [itemPk]))
      throw new PlaidError(SYNC_RUNNING, "a sync is already running for this connection");
    throw new PlaidError("NOT_FOUND", "no such connection");
  }
  try {
    return await runSync(db, client, itemPk, item);
  } finally {
    await db.query("UPDATE plaid_items SET sync_started_at = NULL WHERE id = ?", [itemPk]);
  }
}

async function runSync(
  db: Db,
  client: PlaidClient,
  itemPk: number,
  item: { access_token_enc: string; cursor: string | null; institution: string | null },
) {
  const runId = await scalar(db, "INSERT INTO sync_runs (source, plaid_item_id) VALUES ('plaid', ?) RETURNING id", [
    itemPk,
  ]);
  let counts: [number, number, number];
  try {
    const token = readToken(item.access_token_enc, client);
    const accounts = (await client.post("/accounts/get", { access_token: token })).accounts ?? [];
    const data = await fetchAll(client, token, item.cursor);
    counts = await db.tx(async (t) => {
      await upsertAccounts(t, itemPk, item.institution, data.accounts.length ? data.accounts : accounts);
      const c = await apply(t, data);
      await t.query("UPDATE plaid_items SET cursor = ?, status = 'ok', error = NULL, last_synced_at = now() WHERE id = ?", [data.cursor, itemPk]);
      return c;
    });
  } catch (e) {
    if (e instanceof PlaidError) {
      const status = e.code === "ITEM_LOGIN_REQUIRED" ? "reconnect" : "error";
      await db.query("UPDATE plaid_items SET status = ?, error = ? WHERE id = ?", [status, e.message, itemPk]);
      await db.query("UPDATE sync_runs SET status = 'error', error = ?, finished_at = now() WHERE id = ?", [
        e.message,
        runId,
      ]);
    }
    throw e;
  }
  await db.query(
    "UPDATE sync_runs SET status = 'ok', added = ?, modified = ?, removed = ?, finished_at = now() WHERE id = ?",
    [...counts, runId],
  );
  await pruneHistory(db);
  return { added: counts[0], modified: counts[1], removed: counts[2] };
}
