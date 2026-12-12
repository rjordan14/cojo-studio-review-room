import { NextResponse } from "next/server";
import { z } from "zod";
import { bearerOk } from "@/lib/session";
import { AUTHORS, allReplies, saveReply, waitingNotes, SETTLE_MINUTES, type ReplyResult } from "@/lib/replies";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/replies  (Authorization: Bearer <PUBLISH_TOKEN> or <FEEDBACK_TOKEN>)
//   ?author=claude|chatgpt   only notes on that AI's concepts
//   ?limit=N                 at most N waiting notes (default 200)
//   ?view=all&since=ISO      every reply posted (or edited) since then
// By default returns the written notes still waiting for a reply from the
// concept's author, oldest first, with everything needed to answer them.
export async function GET(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN") && !bearerOk(req, "FEEDBACK_TOKEN")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const u = new URL(req.url);
  const author = u.searchParams.get("author") || undefined;
  if (author && !(AUTHORS as readonly string[]).includes(author)) return NextResponse.json({ error: "unknown author" }, { status: 400 });
  if (u.searchParams.get("view") === "all") {
    const since = u.searchParams.get("since");
    const replies = await allReplies(since && !isNaN(Date.parse(since)) ? since : null);
    return NextResponse.json({ generated_at: new Date().toISOString(), count: replies.length, replies });
  }
  const limit = Number(u.searchParams.get("limit")) || 200;
  const waiting = await waitingNotes({ author, limit });
  return NextResponse.json({
    generated_at: new Date().toISOString(),
    note: `Written notes waiting for a reply from the concept's author, oldest first. Notes edited in the last ${SETTLE_MINUTES} minutes are left out while the reviewer may still be typing. Copy "comment" exactly into the reply's "comment_seen".`,
    count: waiting.length,
    waiting,
  });
}

const ReplyIn = z.object({
  id: z.string().min(3).max(160).regex(/^[A-Za-z0-9._-]+$/),
  concept_id: z.string().min(3).max(120),
  reviewer: z.string().min(2).max(200),
  author: z.enum(AUTHORS),
  body_md: z.string().trim().min(1).max(20000),
  comment_seen: z.string().max(20000),
});
const Body = z.object({ publisher: z.string().min(1).max(80), replies: z.array(ReplyIn).min(1).max(100) });

// POST /api/replies  (Authorization: Bearer <PUBLISH_TOKEN>)
// Adds or updates replies, keyed on id. Re-sending the same reply changes
// nothing. Each AI may only answer notes on its own concepts.
export async function POST(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input", issues: parsed.error.issues.slice(0, 10) }, { status: 400 });
  const results: ReplyResult[] = [];
  for (const r of parsed.data.replies) results.push(await saveReply(r, parsed.data.publisher));
  const count = (s: string) => results.filter((r) => r.status === s).length;
  return NextResponse.json({
    ok: count("rejected") === 0,
    inserted: count("inserted"),
    updated: count("updated"),
    unchanged: count("unchanged"),
    rejected: count("rejected"),
    results,
  });
}
