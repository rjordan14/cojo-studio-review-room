import { NextResponse } from "next/server";
import { z } from "zod";
import { currentReviewer } from "@/lib/session";
import { saveFollowUp } from "@/lib/replies";

export const dynamic = "force-dynamic";

const Body = z.object({
  conceptId: z.string().regex(/^CJ-\d{6}-[0-9A-F]{4}$/), // public ID
  body: z.string().trim().min(1).max(8000),
});

// POST /api/thread: the signed-in reviewer answers an AI reply in their own
// thread on a concept. The reviewer always comes from the session, so no one
// can write into another person's thread.
export async function POST(req: Request) {
  const me = await currentReviewer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const r = await saveFollowUp(parsed.data.conceptId, me.email, parsed.data.body);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ ok: true, message: r.message });
}
