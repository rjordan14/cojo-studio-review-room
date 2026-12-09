import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { bearerOk, currentReviewer } from "@/lib/session";
import { marketItems, MARKET_KIND_KEYS } from "@/lib/research";

export const dynamic = "force-dynamic";

const ItemIn = z.object({
  url: z.string().url().regex(/^https:\/\//, "https links only").max(1000),
  source: z.string().min(1).max(80),
  title: z.string().min(1).max(400),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  // A short description in the publisher's own words, never copied article text.
  summary: z.string().max(600).default(""),
  buyer: z.string().max(120).default(""),
  kind: z.string().refine((k) => MARKET_KIND_KEYS.includes(k)).default("other"),
  unscripted: z.boolean().default(false),
});
const Body = z.object({ publisher: z.string().min(1).max(80), items: z.array(ItemIn).min(1).max(200) });

// POST /api/market  (Authorization: Bearer <PUBLISH_TOKEN>)
// Adds market news items (recent sales, orders and set-ups): headline, link
// and a one or two sentence summary. Keyed on the article URL, so the same
// story is never listed twice.
export async function POST(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input", issues: parsed.error.issues.slice(0, 10) }, { status: 400 });
  let inserted = 0, updated = 0;
  for (const i of parsed.data.items) {
    const r = await q<{ ins: boolean }>(
      `INSERT INTO market_items (url, source, title, published_on, summary, buyer, kind, unscripted, added_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (url) DO UPDATE SET title = EXCLUDED.title, summary = EXCLUDED.summary, buyer = EXCLUDED.buyer,
         kind = EXCLUDED.kind, unscripted = EXCLUDED.unscripted, updated_at = now()
       RETURNING (xmax = 0) AS ins`,
      [i.url, i.source, i.title, i.date, i.summary, i.buyer, i.kind, i.unscripted, parsed.data.publisher],
    );
    if (r[0]?.ins) inserted++;
    else updated++;
  }
  return NextResponse.json({ ok: true, inserted, updated });
}

// GET /api/market  (signed in, or Authorization: Bearer <FEEDBACK_TOKEN>)
// For the AI partners' originality checks. Optional ?days=, ?unscripted=1, ?q=.
export async function GET(req: Request) {
  if (!(await currentReviewer()) && !bearerOk(req, "FEEDBACK_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  const items = await marketItems({
    q: u.searchParams.get("q") || "",
    unscripted: u.searchParams.get("unscripted") === "1",
    days: Number(u.searchParams.get("days") || 0) || undefined,
    kind: u.searchParams.get("kind") || undefined,
  });
  return NextResponse.json({ items });
}
