import "server-only";
import { q } from "@/lib/db";
import { dailyCollection, type CollectionConcept } from "@/lib/collection";
import { renderEmail, type EmailKind, type RenderedEmail } from "@/lib/email/render";
import { recipients, sendEmail } from "@/lib/email/send";
import { repliesSince, waitingQuestionCount } from "@/lib/replies";
import { nameOf } from "@/lib/reviewers";
import type { RepliesSection } from "@/lib/email/render";

// Decides when the daily email goes out and makes sure each email is sent
// exactly once.
//
//   - As soon as both batches (Claude's and ChatGPT's) are published for
//     today, the full collection is sent ("daily").
//   - At the daily deadline (Vercel Cron), if the email hasn't gone out yet,
//     whatever has been published is sent, noting that one batch is missing.
//     If nothing at all was published, a short notice is sent instead
//     ("empty"), so a missed morning never goes unnoticed.
//   - Concepts that arrive after the daily email go out in a short
//     "update" email with just the new concepts (at most 3 per day).
//
// Publishing old dates never sends anything: only today's date (Central
// time) is sent automatically. A manual send can target any date.

export const APP_URL_DEFAULT = "https://cojo-studio-ryan-jordan-s-projects.vercel.app";
export const baseUrl = () => (process.env.APP_URL || APP_URL_DEFAULT).replace(/\/$/, "");
const MAX_UPDATES = 3;

export type Trigger = "publish" | "cron" | "manual";

export type DigestOutcome = {
  date: string;
  action: "sent" | "failed" | "waiting" | "nothing_new" | "already_sending" | "dry_run" | "disabled";
  kind?: string;
  reason?: string;
  concepts?: number;
  public_ids?: string[];
  duplicates_removed?: number;
  provider?: string;
  error?: string;
  preview?: RenderedEmail;
};

type SentRow = { kind: string; concept_ids: string[] };

export function autoEmailEnabled() {
  return (process.env.EMAIL_AUTO || "on").toLowerCase() !== "off";
}

export async function deliverDigest(opts: {
  date: string;
  trigger: Trigger;
  force?: boolean; // treat as the deadline: send even if one batch is missing
  dryRun?: boolean; // render only; never sends or records anything
}): Promise<DigestOutcome> {
  const { date, trigger } = opts;
  const deadline = trigger === "cron" || !!opts.force;
  const col = await dailyCollection(date);
  const sent = await q<SentRow>(
    `SELECT kind, concept_ids FROM email_log WHERE digest_date = $1 AND status = 'sent' ORDER BY id`,
    [date],
  );
  const sentIds = new Set(sent.flatMap((r) => r.concept_ids));
  const dailySent = sent.some((r) => r.kind === "daily");
  const base: DigestOutcome = { date, action: "waiting", concepts: col.concepts.length, duplicates_removed: col.duplicates.length };

  let kind: EmailKind;
  let logKind: string;
  let items: CollectionConcept[];

  if (!dailySent) {
    if (col.concepts.length === 0) {
      if (!deadline) return { ...base, reason: "no concepts published for this date yet" };
      if (sent.some((r) => r.kind === "empty")) return { ...base, action: "nothing_new", reason: "the no-concepts notice was already sent" };
      kind = "empty";
      logKind = "empty";
      items = [];
    } else {
      if (!col.complete && !deadline) {
        return { ...base, reason: "one batch published; waiting for the other batch or the daily deadline" };
      }
      kind = "daily";
      logKind = "daily";
      items = col.concepts;
    }
  } else {
    items = col.concepts.filter((c) => !sentIds.has(c.id));
    if (!items.length) return { ...base, action: "nothing_new", reason: "every concept for this date has already been emailed" };
    if (!col.complete && !deadline) {
      return { ...base, reason: "new concepts published; waiting for the other batch or the daily deadline" };
    }
    const updates = sent.filter((r) => r.kind.startsWith("update")).length;
    if (updates >= MAX_UPDATES) return { ...base, action: "nothing_new", reason: `the daily limit of ${MAX_UPDATES} update emails was reached` };
    kind = "update";
    logKind = `update-${updates + 1}`;
  }

  const rendered = renderEmail({
    kind,
    date,
    baseUrl: baseUrl(),
    concepts: items,
    complete: col.complete,
    totalForDay: col.concepts.length,
    replies: kind === "update" ? undefined : await repliesSection(date),
  });
  const to = recipients();
  const summary = { ...base, kind: logKind, concepts: items.length, public_ids: items.map((c) => c.public_id) };
  if (opts.dryRun) return { ...summary, action: "dry_run", preview: rendered };

  // Claim the send. A 'sending' row left behind by a crashed attempt is
  // released after 10 minutes so the next trigger can retry it.
  await q(
    `UPDATE email_log SET status = 'failed', error = 'abandoned while sending', finished_at = now()
      WHERE status = 'sending' AND created_at < now() - interval '10 minutes'`,
  );
  const claim = await q<{ id: string }>(
    `INSERT INTO email_log (digest_date, kind, status, trigger, recipients, concept_ids)
     VALUES ($1, $2, 'sending', $3, $4, $5::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
    [date, logKind, trigger, to, JSON.stringify(items.map((c) => c.id))],
  );
  if (!claim.length) return { ...summary, action: "already_sending", reason: "another request is sending this email right now" };
  const id = claim[0].id;
  try {
    const r = await sendEmail({ to, ...rendered });
    await q(
      `UPDATE email_log SET status = 'sent', provider = $2, message_id = $3, finished_at = now() WHERE id = $1`,
      [id, r.provider, r.messageId],
    );
    return { ...summary, action: "sent", provider: r.provider };
  } catch (e) {
    const error = (e as Error).message.slice(0, 2000);
    await q(`UPDATE email_log SET status = 'failed', error = $2, finished_at = now() WHERE id = $1`, [id, error]);
    return { ...summary, action: "failed", error };
  }
}

// Replies posted since the previous day's briefing went out (or in the last
// 24 hours if there was none), and how many questions are still waiting.
// Best effort: a problem here never stops the daily email.
export async function repliesSection(date: string): Promise<RepliesSection | undefined> {
  try {
    const last = await q<{ t: string | null }>(
      `SELECT max(created_at) AS t FROM email_log WHERE status = 'sent' AND kind IN ('daily','empty') AND digest_date < $1`,
      [date],
    );
    const since = last[0]?.t || new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const [items, waitingQuestions] = await Promise.all([repliesSince(since), waitingQuestionCount()]);
    return {
      items: items.map((r) => ({ public_id: r.public_id, title: r.title, author: r.author, reviewer_name: nameOf(r.reviewer), count: r.count })),
      waitingQuestions,
    };
  } catch {
    return undefined;
  }
}

export type EmailLogRow = {
  id: string; digest_date: string; kind: string; status: string; trigger: string; recipients: string[];
  concepts: number; provider: string | null; error: string | null; created_at: string; finished_at: string | null;
};

export async function emailLog(date?: string): Promise<EmailLogRow[]> {
  return q<EmailLogRow>(
    `SELECT id, to_char(digest_date,'YYYY-MM-DD') AS digest_date, kind, status, trigger, recipients,
            jsonb_array_length(concept_ids) AS concepts, provider, error, created_at, finished_at
       FROM email_log ${date ? "WHERE digest_date = $1" : ""} ORDER BY id DESC LIMIT 50`,
    date ? [date] : [],
  );
}
