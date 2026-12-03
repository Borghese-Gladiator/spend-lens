/** One-time rename of Title Case categories and groups to sentence case. Usage: npx tsx scripts/sentence-case-categories.ts */
import { pathToFileURL } from "node:url";

import { loadSettings } from "../src/server/config";
import { one, openDb, type Db } from "../src/server/db";
import { sentence } from "../src/server/plaid";

const TITLE_CASE = /^[A-Z][a-z]*( [A-Z][a-z]*)+$/;

export async function sentenceCaseCategories(db: Db): Promise<number> {
  return db.tx(async (t) => {
    let changed = 0;
    const cats = await t.query<{ id: number; name: string; group_name: string | null }>(
      "SELECT id, name, group_name FROM categories ORDER BY id",
    );
    for (const c of cats) {
      if (c.group_name && TITLE_CASE.test(c.group_name) && sentence(c.group_name) !== c.group_name) {
        await t.query("UPDATE categories SET group_name = ? WHERE id = ?", [sentence(c.group_name), c.id]);
        changed++;
      }
      if (!TITLE_CASE.test(c.name) || sentence(c.name) === c.name) continue;
      const target = await one<{ id: number }>(t, "SELECT id FROM categories WHERE name = ?", [sentence(c.name)]);
      if (target) {
        await t.query("UPDATE transactions SET category_id = ? WHERE category_id = ?", [target.id, c.id]);
        await t.query("UPDATE rules SET set_category_id = ? WHERE set_category_id = ?", [target.id, c.id]);
        await t.query("DELETE FROM categories WHERE id = ?", [c.id]);
      } else {
        await t.query("UPDATE categories SET name = ? WHERE id = ?", [sentence(c.name), c.id]);
      }
      changed++;
    }
    return changed;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = await openDb(loadSettings());
  console.log(`changed ${await sentenceCaseCategories(db)} categories or groups`);
  await db.close();
}
