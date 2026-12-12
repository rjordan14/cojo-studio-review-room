import { NextResponse } from "next/server";
import { z } from "zod";
import { q } from "@/lib/db";
import { currentReviewer, bearerOk } from "@/lib/session";
import { REACTION_KEYS } from "@/lib/concepts";
import { nameOf, reviewers } from "@/lib/reviewers";
import { SCORE_SCALE_NOTE } from "@/lib/scale";

export const dynamic = "force-dynamic";

const SaveSchema = z.object({
  conceptId: z.string().regex(/^CJ-\d{6}-[0-9A-F]{4}$/), // public ID
  // undefined = leave unchanged, [] = clear. A reviewer may pick several.
  reactions: z.array(z.enum(REACTION_KEYS as [string, ...string[]])).max(5).optional(),
  comment: z.string().max(20000).optional(),
  // undefined = leave unchanged, null = clear, 1-10 = the reviewer's score.
  score: z.number().int().min(1).max(10).nullable().optional(),
});

// POST: the signed-in reviewer saves their own feedback. The reviewer is
// always taken from the session, never from the request body, so one person
// can never write another person's feedback.
export async function POST(req: Request) {
  const me = await currentReviewer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const { conceptId, comment, score } = parsed.data;
  // Keep the canonical order and drop duplicates.
  const reactions = parsed.data.reactions ? REACTION_KEYS.filter((k) => parsed.data.reactions!.includes(k)) : undefined;

  // The browser only ever knows the neutral public ID.
  const found = await q<{ id: string }>(`SELECT id FROM concepts WHERE public_id = $1`, [conceptId]);
  if (!found.length) return NextResponse.json({ error: "unknown concept" }, { status: 404 });
  const internalId = found[0].id;

  const rows = await q<{ reactions: string[]; comment: string; score: number | null; updated_at: string }>(
    `INSERT INTO feedback (concept_id, reviewer, reactions, reaction, comment, score, comment_updated_at)
     VALUES ($1, $2, COALESCE($3::text[], '{}'), ($3::text[])[1], COALESCE($4, ''), $7::smallint,
             CASE WHEN COALESCE($4, '') <> '' THEN now() END)
     ON CONFLICT (concept_id, reviewer) DO UPDATE SET
       reactions = CASE WHEN $5 THEN EXCLUDED.reactions ELSE feedback.reactions END,
       reaction  = CASE WHEN $5 THEN EXCLUDED.reaction ELSE feedback.reaction END,
       comment   = CASE WHEN $6 THEN EXCLUDED.comment ELSE feedback.comment END,
       comment_updated_at = CASE WHEN $6 AND EXCLUDED.comment IS DISTINCT FROM feedback.comment THEN now()
                                 ELSE feedback.comment_updated_at END,
       score     = CASE WHEN $8 THEN EXCLUDED.score ELSE feedback.score END,
       updated_at = now()
     RETURNING reactions, comment, score, updated_at`,
    [internalId, me.email, reactions ?? null, comment ?? null, reactions !== undefined, comment !== undefined,
     score ?? null, score !== undefined],
  );
  const saved = rows[0];
  await q(
    `INSERT INTO feedback_history (concept_id, reviewer, reaction, reactions, comment, score) VALUES ($1, $2, $3, $4, $5, $6)`,
    [internalId, me.email, saved.reactions[0] ?? null, saved.reactions, saved.comment, saved.score],
  );
  return NextResponse.json({ ok: true, feedback: saved });
}

// GET: structured human feedback for the AI partners.
// Authorization: Bearer <FEEDBACK_TOKEN>. Optional ?since=ISO-timestamp.
// Test-account feedback is never included.
export async function GET(req: Request) {
  if (!bearerOk(req, "FEEDBACK_TOKEN")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const since = new URL(req.url).searchParams.get("since");
  const real = reviewers().filter((r) => !r.test).map((r) => r.email);
  const rows = await q<Record<string, unknown>>(
    `SELECT c.id AS concept_id, c.public_id, c.ads_id, c.title, to_char(c.concept_date,'YYYY-MM-DD') AS concept_date,
            c.category, c.bold_swing, c.ip_backed, c.author,
            f.reviewer, f.reactions, f.score, f.comment, f.created_at, f.updated_at,
            COALESCE((SELECT json_agg(json_build_object('id', r.id, 'author', r.author, 'body_md', r.body_md,
                        'comment_seen', r.comment_seen, 'created_at', r.created_at, 'updated_at', r.updated_at) ORDER BY r.created_at)
                      FROM feedback_replies r WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer), '[]') AS replies,
            COALESCE((SELECT json_agg(json_build_object('body', m.body, 'created_at', m.created_at) ORDER BY m.created_at)
                      FROM feedback_followups m WHERE m.concept_id = f.concept_id AND m.reviewer = f.reviewer), '[]') AS follow_ups
     FROM feedback f JOIN concepts c ON c.id = f.concept_id
     WHERE f.reviewer = ANY($1) AND (cardinality(f.reactions) > 0 OR f.comment <> '' OR f.score IS NOT NULL)
       AND ($2::timestamptz IS NULL OR f.updated_at >= $2::timestamptz
            OR EXISTS (SELECT 1 FROM feedback_followups m WHERE m.concept_id = f.concept_id AND m.reviewer = f.reviewer AND m.created_at >= $2::timestamptz))
     ORDER BY f.updated_at DESC`,
    [real, since && !isNaN(Date.parse(since)) ? since : null],
  );
  return NextResponse.json({
    generated_at: new Date().toISOString(),
    note: "Human feedback is evidence about Ryan's and Todd's taste, not audience data. Unreviewed concepts are not rejections.",
    score_scale: SCORE_SCALE_NOTE,
    count: rows.length,
    feedback: rows.map((r) => ({ ...r, reviewer_name: nameOf(String(r.reviewer)) })),
  });
}
