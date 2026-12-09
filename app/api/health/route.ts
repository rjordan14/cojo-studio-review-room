import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { emailConfig } from "@/lib/email/send";

export const dynamic = "force-dynamic";

// Public health check. Reveals no concept data: only whether the database
// answers and whether each integration is configured.
export async function GET() {
  let database = "unconfigured";
  try {
    if (process.env.DATABASE_URL || process.env.POSTGRES_URL) {
      await q("SELECT 1");
      database = "ok";
    }
  } catch {
    database = "error";
  }
  return NextResponse.json({
    ok: database === "ok",
    database,
    google_sign_in: !!(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET),
    auth_secret: !!process.env.AUTH_SECRET,
    publishing: (process.env.PUBLISH_TOKEN || "").length >= 32,
    feedback_api: (process.env.FEEDBACK_TOKEN || "").length >= 32,
    test_login: (process.env.E2E_TEST_SECRET || "").length >= 24,
    email: emailConfig().configured,
    email_schedule: (process.env.CRON_SECRET || "").length >= 32,
  });
}
