// Applies db/schema.sql. Runs before every build. Safe to re-run.
import { readFileSync } from "node:fs";

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!url) {
  console.warn("[migrate] No DATABASE_URL set; skipping migration.");
  process.exit(0);
}
let run;
if (/@(localhost|127\.0\.0\.1)[:/]|host=\/tmp/.test(url)) {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url });
  run = (s) => pool.query(s);
  process.on("exit", () => pool.end());
} else {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  run = (s) => sql.query(s);
}
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const statements = schema
  .split(/;\s*$/m)
  .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);
for (const stmt of statements) await run(stmt);
console.log(`[migrate] Applied ${statements.length} statements.`);
process.exit(0);
