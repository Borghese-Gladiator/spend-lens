import { scalar, type Db } from "./db";

export async function tooMany(db: Db, key: string, max: number, windowMs: number, now = Date.now()): Promise<boolean> {
  const at = new Date(now).toISOString();
  await db.query("DELETE FROM rate_limits WHERE reset_at <= ?::timestamptz", [at]);
  const n = await scalar(
    db,
    `INSERT INTO rate_limits (key, n, reset_at) VALUES (?, 1, ?::timestamptz)
     ON CONFLICT (key) DO UPDATE SET
       n = CASE WHEN rate_limits.reset_at <= ?::timestamptz THEN 1 ELSE rate_limits.n + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ?::timestamptz THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
     RETURNING n`,
    [key, new Date(now + windowMs).toISOString(), at, at],
  );
  return Number(n) > max;
}
