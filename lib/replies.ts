import "server-only";
import { q } from "@/lib/db";
import { nameOf, reviewers } from "@/lib/reviewers";

// Replies from the AI partners to Ryan's and Todd's written notes, and the
// reviewers' follow-ups to those replies.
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

// Threads waiting for the concept's author, longest-waiting first. A thread
// is one reviewer's note on one concept plus the replies and follow-ups
// under it. It waits when the note's current text has no reply (once the
// note has settled), or when the reviewer's newest follow-up is newer than
// the author's newest reply. Each item carries what a reply needs: the
// concept in full, the note, the conversation so far, and the other
// reviewer's feedback on the concept.
export async function waitingNotes(opts: { author?: string; limit?: number; settleMinutes?: number } = {}) {
  const rows = await q<Record<string, unknown>>(
    `WITH t AS (
       SELECT f.concept_id, f.reviewer, f.reactions, f.score, f.comment, f.comment_updated_at, f.updated_at, c.author,
              (SELECT max(r.created_at) FROM feedback_replies r
                WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer AND r.author = c.author) AS last_reply,
              (SELECT max(m.created_at) FROM feedback_followups m
                WHERE m.concept_id = f.concept_id AND m.reviewer = f.reviewer) AS last_followup,
              EXISTS (SELECT 1 FROM feedback_replies r WHERE r.concept_id = f.concept_id AND r.reviewer = f.reviewer
                        AND r.author = c.author AND r.comment_seen = f.comment) AS note_answered
       FROM feedback f JOIN concepts c ON c.id = f.concept_id
       WHERE f.reviewer = ANY($1) AND ($2::text IS NULL OR c.author = $2)
     ), w AS (
       SELECT t.*,
              (btrim(t.comment) <> '' AND NOT t.note_answered
                 AND COALESCE(t.comment_updated_at, t.updated_at) < now() - make_interval(mins => $3::int)) AS note_waiting,
              (t.last_followup IS NOT NULL AND (t.last_reply IS NULL OR t.last_followup > t.last_reply)) AS followup_waiting
       FROM t
     )
     SELECT c.id AS concept_id, c.public_id, to_char(c.concept_date,'YYYY-MM-DD') AS concept_date, c.author, c.title,
            c.category, c.logline, c.body_md, c.bold_swing, c.ip_backed,
            w.reviewer, w.reactions, w.score, w.comment, w.comment_updated_at, w.note_waiting, w.followup_waiting,
            CASE WHEN w.followup_waiting THEN w.last_followup ELSE COALESCE(w.comment_updated_at, w.updated_at) END AS waiting_since,
            COALESCE((SELECT json_agg(x ORDER BY x.created_at) FROM (
                SELECT 'reply' AS kind, r.author AS "from", r.id, r.body_md AS text, r.comment_seen, r.created_at
                  FROM feedback_replies r WHERE r.concept_id = w.concept_id AND r.reviewer = w.reviewer
                UNION ALL
                SELECT 'follow_up', 'reviewer', m.id::text, m.body, NULL, m.created_at
                  FROM feedback_followups m WHERE m.concept_id = w.concept_id AND m.reviewer = w.reviewer) x), '[]') AS thread,
            COALESCE((SELECT json_agg(json_build_object('reviewer', o.reviewer, 'reactions', o.reactions, 'score', o.score, 'comment', o.comment))
                      FROM feedback o WHERE o.concept_id = w.concept_id AND o.reviewer <> w.reviewer AND o.reviewer = ANY($1)
                        AND (cardinality(o.reactions) > 0 OR o.comment <> '' OR o.score IS NOT NULL)), '[]') AS other_feedback
     FROM w JOIN concepts c ON c.id = w.concept_id
     WHERE w.note_waiting OR w.followup_waiting
     ORDER BY waiting_since ASC
     LIMIT $4`,
    [realReviewers(), opts.author || null, opts.settleMinutes ?? SETTLE_MINUTES, Math.min(Math.max(opts.limit ?? 200, 1), 500)],
  );
  return rows.map((r) => {
    const thread = r.thread as { kind: string; from: string; text: string }[];
    const lastFollowUp = [...thread].reverse().find((m) => m.kind === "follow_up");
    const waitingFor = r.note_waiting && r.followup_waiting ? "note_and_follow_up" : r.followup_waiting ? "follow_up" : "note";
    const { note_waiting: _n, followup_waiting: _f, ...rest } = r;
    return {
      ...rest,
      reviewer_name: nameOf(String(r.reviewer)),
      waiting_for: waitingFor,
      is_question: isQuestion(r.followup_waiting && lastFollowUp ? lastFollowUp.text : String(r.comment)),
      earlier_replies: (thread as { kind: string; from: string; id: string; text: string; comment_seen: string; created_at: string }[])
        .filter((m) => m.kind === "reply")
        .map((m) => ({ id: m.id, author: m.from, body_md: m.text, comment_seen: m.comment_seen, created_at: m.created_at })),
      other_feedback: (r.other_feedback as { reviewer: string }[]).map((o) => ({ ...o, reviewer_name: nameOf(o.reviewer) })),
    };
  });
}

// How many questions are still waiting for an answer (for the daily email).
export async function waitingQuestionCount(): Promise<number> {
  return (await waitingNotes({ limit: 500, settleMinutes: 0 })).filter((w) => w.is_question).length;
}

// A reviewer answers an AI reply. Only allowed in a thread that already has
// a reply: the first message is always the note itself.
export async function saveFollowUp(conceptPublicId: string, reviewer: string, body: string) {
  const c = await q<{ id: string; author: string }>(`SELECT id, author FROM concepts WHERE public_id = $1`, [conceptPublicId]);
  if (!c.length) return { error: "unknown concept", status: 404 } as const;
  const has = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM feedback_replies WHERE concept_id = $1 AND reviewer = $2`,
    [c[0].id, reviewer],
  );
  if (!has[0]?.n) return { error: "nothing to reply to yet", status: 409 } as const;
  const recent = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM feedback_followups WHERE reviewer = $1 AND created_at > now() - interval '1 hour'`,
    [reviewer],
  );
  if ((recent[0]?.n ?? 0) >= 40) return { error: "too many messages in the last hour", status: 429 } as const;
  const rows = await q<{ id: string; body: string; created_at: string }>(
    `INSERT INTO feedback_followups (concept_id, reviewer, body) VALUES ($1, $2, $3) RETURNING id::text, body, created_at`,
    [c[0].id, reviewer, body],
  );
  return { message: rows[0], author: c[0].author } as const;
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
  const fb = await q<{ comment: string; followups: number }>(
    `SELECT f.comment, (SELECT count(*)::int FROM feedback_followups m WHERE m.concept_id = f.concept_id AND m.reviewer = f.reviewer) AS followups
     FROM feedback f WHERE f.concept_id = $1 AND f.reviewer = $2`,
    [concept.id, who.email],
  );
  if (!fb.length || (!fb[0].comment.trim() && !fb[0].followups)) {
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

export type ReplyDigestItem = { public_id: string; title: string; author: string; reviewer: string; count: number; created_at: string };

// Replies posted since a moment, one line per conversation, for the daily
// email (no text, only who answered whom on which concept: the email goes
// to both reviewers, and each reviewer's note stays hidden from the other
// reviewer until they react).
export async function repliesSince(since: string): Promise<ReplyDigestItem[]> {
  return q<ReplyDigestItem>(
    `SELECT c.public_id, c.title, r.author, r.reviewer, count(*)::int AS count, min(r.created_at) AS created_at
     FROM feedback_replies r JOIN concepts c ON c.id = r.concept_id
     WHERE r.created_at > $1::timestamptz AND r.reviewer = ANY($2)
     GROUP BY c.public_id, c.title, r.author, r.reviewer
     ORDER BY min(r.created_at) ASC`,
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

export type FollowUp = { id: string; reviewer: string; body: string; created_at: string };
