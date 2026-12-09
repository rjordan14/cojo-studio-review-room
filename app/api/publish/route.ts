import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { bearerOk } from "@/lib/session";
import { publicId } from "@/lib/ids";
import { todayCT } from "@/lib/concepts";
import { autoEmailEnabled, deliverDigest, type DigestOutcome } from "@/lib/digest";
import { emailConfig } from "@/lib/email/send";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ConceptIn = z.object({
  id: z.string().min(3).max(120).regex(/^[A-Za-z0-9._-]+$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  author: z.enum(["claude", "chatgpt"]),
  title: z.string().min(1).max(300),
  category: z.string().max(300).default(""),
  logline: z.string().max(2000).default(""),
  body_md: z.string().min(1).max(100000),
  sections: z.record(z.string(), z.string()).default({}),
  bold_swing: z.boolean().default(false),
  ip_backed: z.boolean().default(false),
  ads_id: z.string().max(40).nullable().optional(),
  legacy_id: z.string().max(120).nullable().optional(),
  review_labels: z.array(z.string()).default([]),
  completeness: z.enum(["full", "summary"]).default("full"),
  sources: z.array(z.record(z.string(), z.unknown())).default([]),
  public_id: z.string().optional(),
}).passthrough();

const Body = z.object({
  publisher: z.string().min(1).max(80),
  batch_label: z.string().max(200).default(""),
  concepts: z.array(ConceptIn).min(1).max(500),
});

// POST /api/publish  (Authorization: Bearer <PUBLISH_TOKEN>)
// Idempotent upsert keyed on the concept's stable id. It only ever touches
// the concepts table: feedback is never read, changed or deleted here.
// Re-publishing identical content changes nothing.
//
// After a publish that adds concepts for today (Central time), the daily
// email is checked: once both batches are in, it goes out (see lib/digest.ts).
// Publishing concepts for any other date never sends email.
export async function POST(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid input", issues: parsed.error.issues.slice(0, 10) }, { status: 400 });
  }
  let inserted = 0, updated = 0, unchanged = 0;
  const results: { id: string; public_id: string; status: string }[] = [];
  for (const c of parsed.data.concepts) {
    // Safety net against duplicates: if this author already has a concept with
    // the same title on the same day under a different id (for example, a
    // relay that numbered a batch differently), update that one instead.
    const same = await q<{ id: string }>(
      `SELECT id FROM concepts WHERE concept_date = $1 AND author = $2
         AND lower(regexp_replace(title, '[^a-zA-Z0-9]+', '', 'g')) = lower(regexp_replace($3, '[^a-zA-Z0-9]+', '', 'g'))
         AND id <> $4 LIMIT 1`,
      [c.date, c.author, c.title, c.id],
    );
    if (same.length) c.id = same[0].id;
    const pid = publicId(c.id, c.date);
    const meta = { merge_note: (c as Record<string, unknown>).merge_note ?? null, tracker_status: (c as Record<string, unknown>).tracker_status ?? null };
    const rows = await q<{ status: string }>(
      `WITH prev AS (SELECT body_md, title, category, logline, bold_swing, ip_backed, ads_id, completeness FROM concepts WHERE id = $1),
       up AS (
         INSERT INTO concepts (id, public_id, concept_date, author, title, category, logline, body_md, sections,
                               bold_swing, ip_backed, ads_id, legacy_id, review_labels, completeness, sources, meta)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14::jsonb,$15,$16::jsonb,$17::jsonb)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title, category = EXCLUDED.category, logline = EXCLUDED.logline,
           body_md = EXCLUDED.body_md, sections = EXCLUDED.sections, bold_swing = EXCLUDED.bold_swing,
           ip_backed = EXCLUDED.ip_backed, ads_id = COALESCE(EXCLUDED.ads_id, concepts.ads_id),
           legacy_id = COALESCE(EXCLUDED.legacy_id, concepts.legacy_id),
           review_labels = COALESCE((SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(concepts.review_labels || EXCLUDED.review_labels) x), '[]'::jsonb),
           completeness = CASE WHEN concepts.completeness = 'full' THEN 'full' ELSE EXCLUDED.completeness END,
           sources = COALESCE((SELECT jsonb_agg(DISTINCT x) FROM jsonb_array_elements(concepts.sources || EXCLUDED.sources) x), '[]'::jsonb),
           meta = concepts.meta || EXCLUDED.meta,
           updated_at = CASE WHEN concepts.body_md IS DISTINCT FROM EXCLUDED.body_md
                              OR concepts.title IS DISTINCT FROM EXCLUDED.title THEN now() ELSE concepts.updated_at END
         WHERE concepts.concept_date = EXCLUDED.concept_date
         RETURNING id)
       SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM prev) THEN 'inserted'
                   WHEN NOT EXISTS (SELECT 1 FROM up) THEN 'date_conflict'
                   WHEN (SELECT body_md FROM prev) = $8 AND (SELECT title FROM prev) = $5 THEN 'unchanged'
                   ELSE 'updated' END AS status`,
      [c.id, pid, c.date, c.author, c.title, c.category, c.logline, c.body_md, JSON.stringify(c.sections),
       c.bold_swing, c.ip_backed, c.ads_id ?? null, c.legacy_id ?? null, JSON.stringify(c.review_labels),
       c.completeness, JSON.stringify(c.sources), JSON.stringify(meta)],
    );
    const status = rows[0]?.status || "error";
    if (status === "inserted") inserted++;
    else if (status === "updated") updated++;
    else if (status === "unchanged") unchanged++;
    results.push({ id: c.id, public_id: pid, status });
  }
  await q(
    `INSERT INTO publish_log (publisher, batch_label, inserted, updated, unchanged) VALUES ($1,$2,$3,$4,$5)`,
    [parsed.data.publisher, parsed.data.batch_label, inserted, updated, unchanged],
  );
  // Daily email: only when this publish added concepts for today.
  const today = todayCT();
  const addedToday = parsed.data.concepts.some((c, i) => c.date === today && results[i]?.status === "inserted");
  let email: DigestOutcome | { action: string; reason: string } = { action: "skipped", reason: "no new concepts for today in this publish" };
  if (addedToday) {
    if (!autoEmailEnabled()) email = { action: "disabled", reason: "EMAIL_AUTO is off" };
    else if (!emailConfig().configured) email = { action: "disabled", reason: "email is not configured" };
    else {
      try {
        email = await deliverDigest({ date: today, trigger: "publish" });
      } catch (e) {
        // Never let an email problem fail the publish; the scheduled
        // deadline run retries.
        email = { action: "failed", reason: (e as Error).message.slice(0, 500) };
      }
    }
  }
  return NextResponse.json({ ok: true, inserted, updated, unchanged, results, email });
}
