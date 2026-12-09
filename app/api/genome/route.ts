import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { bearerOk, currentReviewer } from "@/lib/session";
import { genomeNotes } from "@/lib/research";

export const dynamic = "force-dynamic";

const Url = z.string().url().regex(/^https:\/\//, "https links only");
const NoteIn = z.object({
  id: z.string().min(3).max(120).regex(/^[A-Za-z0-9._-]+$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  author: z.enum(["claude", "chatgpt"]),
  branch: z.string().max(200).default(""),
  title: z.string().min(1).max(300),
  summary_md: z.string().max(6000).default(""),
  body_md: z.string().max(200000).default(""),
  formats: z.array(z.string().max(200)).max(40).default([]),
  links: z.array(z.object({ title: z.string().max(300), url: Url })).max(20).default([]),
});
const Body = z.object({ publisher: z.string().min(1).max(80), notes: z.array(NoteIn).min(1).max(100) });

// POST /api/genome  (Authorization: Bearer <PUBLISH_TOKEN>)
// Adds or updates Television Genome research notes (one per author per day),
// keyed on id. Re-sending the same note changes nothing.
export async function POST(req: Request) {
  if (!bearerOk(req, "PUBLISH_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input", issues: parsed.error.issues.slice(0, 10) }, { status: 400 });
  const results: { id: string; status: string }[] = [];
  for (const n of parsed.data.notes) {
    const rows = await q<{ status: string }>(
      `WITH prev AS (SELECT summary_md, body_md, title, branch, formats, links FROM genome_notes WHERE id = $1),
       up AS (
         INSERT INTO genome_notes (id, note_date, author, branch, title, summary_md, body_md, formats, links)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb)
         ON CONFLICT (id) DO UPDATE SET branch = EXCLUDED.branch, title = EXCLUDED.title, summary_md = EXCLUDED.summary_md,
           body_md = EXCLUDED.body_md, formats = EXCLUDED.formats, links = EXCLUDED.links,
           updated_at = CASE WHEN genome_notes.body_md IS DISTINCT FROM EXCLUDED.body_md OR genome_notes.summary_md IS DISTINCT FROM EXCLUDED.summary_md
                             THEN now() ELSE genome_notes.updated_at END
         WHERE genome_notes.note_date = EXCLUDED.note_date AND genome_notes.author = EXCLUDED.author
         RETURNING id)
       SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM prev) THEN 'inserted'
                   WHEN NOT EXISTS (SELECT 1 FROM up) THEN 'conflict'
                   WHEN (SELECT body_md FROM prev) = $7 AND (SELECT summary_md FROM prev) = $6 AND (SELECT title FROM prev) = $5
                        AND (SELECT branch FROM prev) = $4 AND (SELECT formats FROM prev) = $8::jsonb AND (SELECT links FROM prev) = $9::jsonb THEN 'unchanged'
                   ELSE 'updated' END AS status`,
      [n.id, n.date, n.author, n.branch, n.title, n.summary_md, n.body_md, JSON.stringify(n.formats), JSON.stringify(n.links)],
    );
    results.push({ id: n.id, status: rows[0]?.status || "error" });
  }
  const count = (s: string) => results.filter((r) => r.status === s).length;
  return NextResponse.json({ ok: true, inserted: count("inserted"), updated: count("updated"), unchanged: count("unchanged"), results });
}

// GET /api/genome  (signed in, or Authorization: Bearer <FEEDBACK_TOKEN>)
// Every note, newest first. Optional ?q= and ?author=.
export async function GET(req: Request) {
  if (!(await currentReviewer()) && !bearerOk(req, "FEEDBACK_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  return NextResponse.json({ notes: await genomeNotes({ q: u.searchParams.get("q") || "", author: u.searchParams.get("author") || "" }) });
}
