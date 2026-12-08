import "server-only";
import { neon } from "@neondatabase/serverless";

type Runner = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;
let runner: Runner | null = null;

function dbUrl(): string {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return url;
}

// Neon's HTTP driver in production. A plain TCP Postgres connection is used
// only for local development and tests (DATABASE_URL pointing at localhost).
async function getRunner(): Promise<Runner> {
  if (runner) return runner;
  const url = dbUrl();
  if (/@(localhost|127\.0\.0\.1)[:/]|host=\/tmp/.test(url)) {
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url, max: 5 });
    runner = async (text, params) => (await pool.query(text, params as unknown[])).rows;
  } else {
    const sql = neon(url);
    runner = async (text, params) => (await sql.query(text, params)) as Record<string, unknown>[];
  }
  return runner;
}

// Parameterised query helper: q("select ... where x = $1", [x])
export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await (await getRunner())(text, params)) as T[];
}
