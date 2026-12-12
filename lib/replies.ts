import "server-only";
import { q } from "@/lib/db";
import { nameOf, reviewers } from "@/lib/reviewers";

// Replies from the AI partners to Ryan's and Todd's written notes.
//
// Each AI answers notes on its own concepts and signs with its name. A reply
// stores the note exactly as it read when answered (comment_seen). A note is
// "waiting" while no reply from the concept's author matches its current
// text, so a note that is edited later is waiting again.
//
// Notes changed in the last SETTLE_MINUTES are not offered for a reply yet:
// the note box saves while the reviewer is still typing.

export const SETTLE_MINUTES = 30;
export const AUTHORS = ["claude", "chatgpt"] as const;
export type Author = (typeof AUTHORS)[number];
export const AUTHOR_NAME: Record<string, string> = { claude: "Claude", chatgpt: "ChatGPT" };

export type Reply = {
  id: string;
  reviewer: string;
  author: Author;
  body_md: string;
  comment_seen: string;
  created_at: string;
  updated_at: string;
};

const realReviewers = () => reviewers().filter((r) => !r.test).map((r) => r.email);

export const isQuestion = (s: string) => s.includes("?");

// Notes waiting for a reply, oldest first, with what a reply needs: the
// concept in full, the note, the reviewer's reactions and score, earlier
// replies in this thread and the other reviewer's feedback on the concept.
export async function waitingNotes(opts: { author?: string; limit?: number; settleMinutes?: number } = {}) {
  const rows = await q<Record<string, unknown>>(
    `SELECT c.id AS concept_id, c.public_id, to_char(c.concept_date,'YYYY-MM-DD') AS concept_date, c.author, c.title,
            c.category, c.logline, c.body_md, c.bold_swing, c.ip_backed,
            f.reviewer, f.reactions, f.score, f.comment, f.comment_updated_at,
            COALESCE((SELECT json_agg(json_build_object('id', r.id, 'author', r.author, 'body_md', r.body_md,
                        'comment_seen', r.comment_seen, 'created_at', r.created_at) ORDER BY r.created_at)
                      FROM feedback_replies r WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer), '[]') AS earlier_replies,
            COALESCE((SELECT json_agg(json_build_object('reviewer', o.reviewer, 'reactions', o.reactions, 'score', o.score, 'comment', o.comment))
                      FROM feedback o WHERE o.concept_id = f.concept_id AND o.reviewer <> f.reviewer AND o.reviewer = ANY($1)
                        AND (cardinality(o.reactions) > 0 OR o.comment <> '' OR o.score IS NOT NULL)), '[]') AS other_feedback
     FROM feedback f JOIN concepts c ON c.id = f.concept_id
     WHERE f.reviewer = ANY($1) AND btrim(f.comment) <> ''
       AND ($2::text IS NULL OR c.author = $2)
       AND COALESCE(f.comment_updated_at, f.updated_at) < now() - make_interval(mins => $3::int)
       AND NOT EXISTS (SELECT 1 FROM feedback_replies r WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer
                         AND r.author = c.author AND r.comment_seen = f.comment)
     ORDER BY COALESCE(f.comment_updated_at, f.updated_at) ASC
     LIMIT $4`,
    [realReviewers(), opts.author || null, opts.settleMinutes ?? SETTLE_MINUTES, Math.min(Math.max(opts.limit ?? 200, 1), 500)],
  );
  return rows.map((r) => ({
    ...r,
    reviewer_name: nameOf(String(r.reviewer)),
    is_question: isQuestion(String(r.comment)),
    other_feedback: (r.other_feedback as { reviewer: string }[]).map((o) => ({ ...o, reviewer_name: nameOf(o.reviewer) })),
  }));
}

// How many written questions are still waiting (for the daily email).
export async function waitingQuestionCount(): Promise<number> {
  const r = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM feedback f JOIN concepts c ON c.id = f.concept_id
     WHERE f.reviewer = ANY($1) AND f.comment LIKE '%?%'
       AND NOT EXISTS (SELECT 1 FROM feedback_replies r WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer
                         AND r.author = c.author AND r.comment_seen = f.comment)`,
    [realReviewers()],
  );
  return r[0]?.n ?? 0;
}

export type ReplyIn = {
  id: string;
  concept_id: string; // internal id or neutral public id
  reviewer: string; // email or name ("Ryan")
  author: Author;
  body_md: string;
  comment_seen: string;
};

export type ReplyResult = { id: string; status: "inserted" | "updated" | "unchanged" | "rejected"; reason?: string; public_id?: string };

export async function saveReply(r: ReplyIn, publisher: string): Promise<ReplyResult> {
  const who = reviewers().find((x) => !x.test && (x.email === r.reviewer.toLowerCase() || x.name.toLowerCase() === r.reviewer.toLowerCase()));
  if (!who) return { id: r.id, status: "rejected", reason: "unknown reviewer" };
  const c = await q<{ id: string; public_id: string; author: string }>(
    `SELECT id, public_id, author FROM concepts WHERE id = $1 OR public_id = $1`,
    [r.concept_id],
  );
  if (!c.length) return { id: r.id, status: "rejected", reason: "unknown concept" };
  const concept = c[0];
  if (concept.author !== r.author) {
    return { id: r.id, status: "rejected", reason: `each AI answers notes on its own concepts; this concept is not ${AUTHOR_NAME[r.author]}'s`, public_id: concept.public_id };
  }
  const fb = await q<{ comment: string }>(`SELECT comment FROM feedback WHERE concept_id = $1 AND reviewer = $2`, [concept.id, who.email]);
  if (!fb.length || !fb[0].comment.trim()) {
    return { id: r.id, status: "rejected", reason: `${who.name} has no written note on this concept`, public_id: concept.public_id };
  }
  const prev = await q<{ concept_id: string; reviewer: string; author: string; body_md: string; comment_seen: string }>(
    `SELECT concept_id, reviewer, author, body_md, comment_seen FROM feedback_replies WHERE id = $1`,
    [r.id],
  );
  if (prev.length) {
    const p = prev[0];
    if (p.concept_id !== concept.id || p.reviewer !== who.email || p.author !== r.author) {
      return { id: r.id, status: "rejected", reason: "this reply id is already used for a different note", public_id: concept.public_id };
    }
    if (p.body_md === r.body_md && p.comment_seen === r.comment_seen) return { id: r.id, status: "unchanged", public_id: concept.public_id };
    await q(
      `UPDATE feedback_replies SET body_md = $2, comment_seen = $3, publisher = $4, updated_at = now() WHERE id = $1`,
      [r.id, r.body_md, r.comment_seen, publisher],
    );
    return { id: r.id, status: "updated", public_id: concept.public_id };
  }
  await q(
    `INSERT INTO feedback_replies (id, concept_id, reviewer, author, body_md, comment_seen, publisher)
     VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
    [r.id, concept.id, who.email, r.author, r.body_md, r.comment_seen, publisher],
  );
  return { id: r.id, status: "inserted", public_id: concept.public_id };
}

export type ReplyDigestItem = { public_id: string; title: string; author: string; reviewer: string; created_at: string };

// Replies posted since a moment, for the daily email (no text, only who
// answered whom on which concept: the email goes to both reviewers, and each
// reviewer's note stays hidden from the other until they react).
export async function repliesSince(since: string): Promise<ReplyDigestItem[]> {
  return q<ReplyDigestItem>(
    `SELECT c.public_id, c.title, r.author, r.reviewer, r.created_at
     FROM feedback_replies r JOIN concepts c ON c.id = r.concept_id
     WHERE r.created_at > $1::timestamptz AND r.reviewer = ANY($2)
     ORDER BY r.created_at ASC`,
    [since, realReviewers()],
  );
}

export async function allReplies(since?: string | null) {
  return q<Record<string, unknown>>(
    `SELECT r.id, c.id AS concept_id, c.public_id, c.title, r.reviewer, r.author, r.body_md, r.comment_seen,
            f.comment AS current_comment, (f.comment = r.comment_seen) AS answers_current_note,
            r.publisher, r.created_at, r.updated_at
     FROM feedback_replies r JOIN concepts c ON c.id = r.concept_id
     LEFT JOIN feedback f ON f.concept_id = r.concept_id AND f.reviewer = r.reviewer
     WHERE ($1::timestamptz IS NULL OR r.updated_at >= $1::timestamptz)
     ORDER BY r.created_at DESC LIMIT 1000`,
    [since || null],
  );
}
