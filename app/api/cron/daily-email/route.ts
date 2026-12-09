import { NextResponse } from "next/server";
import { bearerOk } from "@/lib/session";
import { todayCT } from "@/lib/concepts";
import { autoEmailEnabled, deliverDigest } from "@/lib/digest";
import { emailConfig } from "@/lib/email/send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/cron/daily-email  (called by Vercel Cron; see vercel.json)
// Vercel sends "Authorization: Bearer <CRON_SECRET>". This is the daily
// deadline: if today's email hasn't gone out yet, it sends whatever has been
// published (or a notice that nothing was). Later runs retry a failed send
// and send concepts that arrived after the morning email. Safe to run any
// number of times.
export async function GET(req: Request) {
  if (!bearerOk(req, "CRON_SECRET")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const date = todayCT();
  if (!autoEmailEnabled()) return NextResponse.json({ date, action: "disabled", reason: "EMAIL_AUTO is off" });
  if (!emailConfig().configured) {
    // Fail loudly so the problem shows in Vercel's cron logs.
    return NextResponse.json({ date, action: "failed", error: "email is not configured" }, { status: 500 });
  }
  const out = await deliverDigest({ date, trigger: "cron" });
  return NextResponse.json(out, { status: out.action === "failed" ? 500 : 200 });
}
