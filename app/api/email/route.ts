import { NextResponse } from "next/server";
import { z } from "zod";
import { bearerOk, currentReviewer } from "@/lib/session";
import { todayCT } from "@/lib/concepts";
import { dailyCollection } from "@/lib/collection";
import { renderEmail } from "@/lib/email/render";
import { baseUrl, deliverDigest, emailLog, repliesSection } from "@/lib/digest";
import { emailConfig, recipients } from "@/lib/email/send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/email                 delivery status and recent send log
// GET /api/email?date=…&preview=1  the full collection for that day, rendered
//                                  as the daily email (HTML), without sending
// Signed-in reviewers, or Authorization: Bearer <PUBLISH_TOKEN>.
export async function GET(req: Request) {
  const me = await currentReviewer();
  if (!me && !bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(req.url);
  const date = url.searchParams.get("date") || todayCT();
  if (!DATE.test(date)) return NextResponse.json({ error: "invalid date" }, { status: 400 });
  if (url.searchParams.get("preview")) {
    const col = await dailyCollection(date);
    const r = renderEmail({ kind: col.concepts.length ? "daily" : "empty", date, baseUrl: baseUrl(), concepts: col.concepts, complete: col.complete, totalForDay: col.concepts.length, replies: await repliesSection(date) });
    if (url.searchParams.get("format") === "text") {
      return new NextResponse(`Subject: ${r.subject}\n\n${r.text}`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    }
    return new NextResponse(r.html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  const cfg = emailConfig();
  return NextResponse.json({
    configured: cfg.configured,
    providers: { gmail: cfg.gmail, resend: cfg.resend },
    recipients: recipients(),
    log: await emailLog(url.searchParams.get("date") || undefined),
  });
}

const Body = z.object({
  date: z.string().regex(DATE).optional(),
  // "auto": send only if the normal rules say it's time (both batches in).
  // "deadline": send now even if one batch is missing.
  mode: z.enum(["auto", "deadline"]).default("auto"),
  dry_run: z.boolean().default(false),
});

// POST /api/email  (Authorization: Bearer <PUBLISH_TOKEN>)
// Manually trigger delivery for a day, for example to resend after fixing a
// configuration problem or to send a day that was published late. It still
// never sends the same email twice: a day's email that already went out is
// only followed by an update with concepts that weren't in it.
export async function POST(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let json: unknown = {};
  try {
    const t = await req.text();
    json = t ? JSON.parse(t) : {};
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const p = Body.safeParse(json);
  if (!p.success) return NextResponse.json({ error: "invalid input", issues: p.error.issues.slice(0, 10) }, { status: 400 });
  const date = p.data.date || todayCT();
  if (!p.data.dry_run && !emailConfig().configured) {
    return NextResponse.json({ date, action: "failed", error: "email is not configured" }, { status: 503 });
  }
  const out = await deliverDigest({ date, trigger: "manual", force: p.data.mode === "deadline", dryRun: p.data.dry_run });
  return NextResponse.json(out, { status: out.action === "failed" ? 502 : 200 });
}
