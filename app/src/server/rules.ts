/**
 * Rules run on new CSV and Plaid rows. Conditions: payee or merchant text (case-insensitive),
 * account, and an amount range on the absolute amount. Rows with user_edited are never changed.
 * Rules run in id order, so a later rule wins over an earlier one.
 */
import { z } from "zod";

import { categoryIdFor, one, type Db, type Row } from "./db";
import { tracked } from "./history";

export const RuleIn = z.object({
  text_contains: z.string().trim().min(1).nullish(),
  account_id: z.number().int().nullish(),
  amount_min: z.number().nullish(),
  amount_max: z.number().nullish(),
  set_category_id: z.number().int().nullish(),
  set_merchant: z.string().trim().min(1).nullish(),
  set_tags: z.array(z.string().trim().min(1)).default([]),
  set_reviewed: z.boolean().default(false),
  set_type: z.enum(["income", "expense", "transfer", "adjustment"]).nullish(),
  text_match: z.enum(["contains", "equals"]).default("contains"),
});

const MATCH = `NOT t.user_edited
  AND NOT EXISTS (SELECT 1 FROM transactions ch WHERE ch.parent_id = t.id)
  AND (r.text_contains IS NULL OR
        CASE WHEN r.text_match = 'equals'
          THEN lower(COALESCE(t.merchant, t.payee_raw, '')) = lower(r.text_contains)
            OR lower(COALESCE(t.payee_raw, '')) = lower(r.text_contains)
          ELSE strpos(lower(COALESCE(t.payee_raw, '') || ' ' || COALESCE(t.merchant, '')), lower(r.text_contains)) > 0
        END)
  AND (r.account_id IS NULL OR t.account_id = r.account_id)
  AND (r.amount_min IS NULL OR abs(t.amount) >= r.amount_min)
  AND (r.amount_max IS NULL OR abs(t.amount) <= r.amount_max)`;

export const RULE_NAME = `CASE WHEN r.id IS NULL THEN 'Deleted rule'
  ELSE COALESCE('"' || r.text_contains || '"', r.set_merchant, (SELECT name FROM categories WHERE id = r.set_category_id), 'Any transaction') || ' rule' END`;

const SET = `category_id = COALESCE(r.set_category_id, t.category_id),
  merchant = COALESCE(r.set_merchant, t.merchant),
  type = COALESCE(r.set_type, t.type),
  tags = CASE WHEN cardinality(r.set_tags) > 0
         THEN ARRAY(SELECT DISTINCT x FROM unnest(t.tags || r.set_tags) x ORDER BY x) ELSE t.tags END,
  reviewed = t.reviewed OR r.set_reviewed,
  updated_at = now()`;

const ruleParams = (r: z.output<typeof RuleIn>) => [
  r.text_contains ?? null,
  r.account_id ?? null,
  r.amount_min ?? null,
  r.amount_max ?? null,
  r.set_category_id ?? null,
  r.set_merchant ?? null,
  r.set_tags,
  r.set_reviewed,
  r.set_type ?? null,
  r.text_match,
];

export async function createRule(db: Db, rule: z.input<typeof RuleIn>): Promise<number> {
  const rows = await db.query<{ id: number }>(
    `INSERT INTO rules (text_contains, account_id, amount_min, amount_max, set_category_id, set_merchant, set_tags, set_reviewed, set_type, text_match)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    ruleParams(RuleIn.parse(rule)),
  );
  return Number(rows[0].id);
}

export async function updateRule(db: Db, ruleId: number, rule: z.input<typeof RuleIn>): Promise<boolean> {
  const rows = await db.query(
    `UPDATE rules SET text_contains = ?, account_id = ?, amount_min = ?, amount_max = ?, set_category_id = ?,
       set_merchant = ?, set_tags = ?, set_reviewed = ?, set_type = ?, text_match = ? WHERE id = ? RETURNING id`,
    [...ruleParams(RuleIn.parse(rule)), ruleId],
  );
  return rows.length > 0;
}

export async function applyRules(db: Db, ids: number[]): Promise<void> {
  if (!ids.length) return;
  const rules = await db.query<{ id: number }>("SELECT id FROM rules ORDER BY id");
  for (const { id } of rules)
    await tracked(db, ids, "rule", id, () =>
      db.query(`UPDATE transactions t SET ${SET} FROM rules r WHERE r.id = ? AND t.id = ANY(?::bigint[]) AND ${MATCH}`, [id, ids]),
    );
}

export const DEFAULT_RULES: [texts: string[], merchant: string, category: string, group: string][] = [
  [["amazon", "amzn"], "Amazon", "Shopping", "Lifestyle"],
  [["costco"], "Costco", "Groceries", "Food"],
  [["costco gas"], "Costco Gas", "Gas", "Transport"],
  [["cumberland farms"], "Cumberland Farms", "Gas", "Transport"],
  [["guanachapis"], "Guanachapis Express", "Restaurants", "Food"],
  [["kimball farm"], "Kimball Farm", "Entertainment", "Lifestyle"],
  [["lalos mexican", "lalo's mexican"], "Lalo's Mexican Restaurant", "Restaurants", "Food"],
  [["lululemon"], "Lululemon", "Shopping", "Lifestyle"],
  [["mbta"], "MBTA", "Public Transit", "Transport"],
  [["nori sushi"], "Nori Sushi", "Restaurants", "Food"],
  [["roxie's", "roxies"], "Roxie's Meat Market of Quincy", "Groceries", "Food"],
  [["sher-a-punjab", "sher a punjab"], "Sher-A-Punjab", "Restaurants", "Food"],
  [["terra brasilis"], "Terra Brasilis", "Restaurants", "Food"],
  [["wattspremie", "watts premi"], "Watts Premier", "Home", "Home"],
  [["wealth seafood"], "Wealth Seafood Restaurant", "Restaurants", "Food"],
];

export async function seedDefaultRules(db: Db): Promise<void> {
  const seeded = new Set(
    (await db.query<{ key: string }>("SELECT key FROM app_settings WHERE starts_with(key, 'default_rule:')")).map((r) => r.key),
  );
  for (const [texts, merchant, category, group] of DEFAULT_RULES)
    for (const text of texts.filter((x) => !seeded.has(`default_rule:${x}`))) {
      const ruleId = await db.tx(async (t) => {
        const fresh = await t.query(
          "INSERT INTO app_settings (key, value) VALUES (?, 'true') ON CONFLICT DO NOTHING RETURNING key",
          [`default_rule:${text}`],
        );
        if (!fresh.length) return null;
        const set_category_id = await categoryIdFor(t, category, group);
        return createRule(t, { text_contains: text, set_merchant: merchant, set_category_id });
      });
      if (ruleId) await applyRule(db, ruleId);
    }
}

export async function applyAllRules(db: Db) {
  const rules = await db.query<{ id: number }>("SELECT id FROM rules ORDER BY id");
  let changed = 0;
  for (const { id } of rules) changed += (await applyRule(db, Number(id))).changed;
  return { rules: rules.length, changed };
}

export const previewRule =(db: Db, ruleId: number): Promise<Row[]> =>
  db.query(
    `SELECT t.id, t.date, t.amount, COALESCE(t.merchant, t.payee_raw) AS payee, c.name AS category
     FROM transactions t JOIN rules r ON r.id = ? LEFT JOIN categories c ON c.id = t.category_id
     WHERE ${MATCH} ORDER BY t.date DESC, t.id`,
    [ruleId],
  );

export const applyRule = (db: Db, ruleId: number) =>
  db.tx(async (t) => {
    const old = await t.query(
      `SELECT t.id, t.category_id, t.merchant, t.tags, t.reviewed, t.type
       FROM transactions t JOIN rules r ON r.id = ? WHERE ${MATCH} ORDER BY t.id FOR UPDATE OF t`,
      [ruleId],
    );
    const exec = await one<{ id: number }>(
      t,
      "INSERT INTO rule_executions (rule_id, old_values) VALUES (?, ?) RETURNING id",
      [ruleId, JSON.stringify(old)],
    );
    const oldIds = old.map((o) => Number(o.id));
    await tracked(t, oldIds, "rule", ruleId, () =>
      t.query(`UPDATE transactions t SET ${SET} FROM rules r WHERE r.id = ? AND t.id = ANY(?::bigint[])`, [ruleId, oldIds]),
    );
    return { execution_id: Number(exec!.id), changed: old.length };
  });

export const undoExecution = (db: Db, execId: number) =>
  db.tx(async (t) => {
    const exec = await one<{ undone_at: string | null }>(t, "SELECT undone_at FROM rule_executions WHERE id = ? FOR UPDATE", [execId]);
    if (!exec) return null;
    if (exec.undone_at) return { restored: 0 };
    const ids = (await t.query<{ id: number }>(
      "SELECT o.id FROM rule_executions e, jsonb_to_recordset(e.old_values) AS o(id BIGINT) WHERE e.id = ?",
      [execId],
    )).map((r) => Number(r.id));
    const rows = await tracked(t, ids, "undo", null, () =>
      t.query(
        `UPDATE transactions t SET category_id = o.category_id, merchant = o.merchant, tags = o.tags,
           reviewed = o.reviewed, type = o.type,
           notes = CASE WHEN x.v -> 'notes' IS NULL THEN t.notes ELSE o.notes END,
           user_edited = COALESCE(o.user_edited, t.user_edited), updated_at = now()
         FROM rule_executions e, jsonb_array_elements(e.old_values) AS x(v),
              jsonb_to_record(x.v) AS o(id BIGINT, category_id BIGINT, merchant TEXT, tags TEXT[], notes TEXT, reviewed BOOLEAN, type TEXT, user_edited BOOLEAN)
         WHERE e.id = ? AND t.id = o.id RETURNING t.id`,
        [execId],
      ),
    );
    await t.query("UPDATE rule_executions SET undone_at = now() WHERE id = ?", [execId]);
    return { restored: rows.length };
  });

export const executionRows = (db: Db, execId: number) =>
  db.query(
    `SELECT t.id, t.date, COALESCE(t.merchant, t.payee_raw) AS payee,
       x.v - 'id' AS old_values,
       jsonb_build_object('category_id', t.category_id, 'merchant', t.merchant, 'tags', t.tags, 'notes', t.notes,
         'type', t.type, 'reviewed', t.reviewed) AS new_values,
       oc.name AS old_category, nc.name AS new_category
     FROM rule_executions e CROSS JOIN LATERAL jsonb_array_elements(e.old_values) AS x(v)
     JOIN transactions t ON t.id = (x.v ->> 'id')::bigint
     LEFT JOIN categories oc ON oc.id = (x.v ->> 'category_id')::bigint
     LEFT JOIN categories nc ON nc.id = t.category_id
     WHERE e.id = ? ORDER BY t.date DESC, t.id`,
    [execId],
  );

export async function listMerchants(db: Db): Promise<{ merchant: string; count: number; first: string; last: string }[]> {
  const rows = await db.query<{ merchant: string; n: string; first: string; last: string }>(
    `SELECT merchant, COUNT(*) AS n, MIN(date)::text AS first, MAX(date)::text AS last
     FROM reportable GROUP BY merchant ORDER BY n DESC, merchant`,
  );
  return rows.map((r) => ({ merchant: r.merchant, count: Number(r.n), first: r.first, last: r.last }));
}

export const MerchantRenameIn = z.object({
  from: z.array(z.string().trim().min(1)).min(1).max(200),
  to: z.string().trim().min(1).max(200),
});

export async function renameMerchants(db: Db, from: string[], to: string) {
  const names = [...new Set(from)].filter((n) => n !== to);
  const executions: number[] = [];
  let changed = 0;
  for (const name of names) {
    const ruleId = await createRule(db, { text_contains: name, text_match: "equals", set_merchant: to });
    const out = await applyRule(db, ruleId);
    executions.push(out.execution_id);
    changed += out.changed;
  }
  return { rules: names.length, changed, execution_ids: executions };
}
