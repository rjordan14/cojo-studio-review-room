import "server-only";
import { q } from "@/lib/db";
import { peersOf, type Reviewer } from "@/lib/reviewers";
import type { FollowUp, Reply } from "@/lib/replies";

export const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it" },
  { key: "intrigued", emoji: "👀", label: "Intrigued" },
  { key: "needs_work", emoji: "🛠️", label: "Needs work" },
  { key: "pass", emoji: "❌", label: "Pass" },
  { key: "wild", emoji: "🤯", label: "Wild" },
] as const;
export type ReactionKey = (typeof REACTIONS)[number]["key"];
export const REACTION_KEYS = REACTIONS.map((r) => r.key) as string[];

export type Feedback = {
  reviewer: string;
  reactions: ReactionKey[];
  score: number | null;
  comment: string;
  created_at: string;
  updated_at: string;
};

export type Concept = {
  id: string;
  public_id: string;
  concept_date: string;
  title: string;
  category: string;
  logline: string;
  body_md: string;
  bold_swing: boolean;
  ip_backed: boolean;
  ads_id: string | null;
  completeness: string;
  feedback: Feedback[];
  replies: Reply[];
  followups: FollowUp[];
  voices: { id: string; reviewer: string; duration_ms: number; created_at: string }[];
};

// Concept columns safe to send to a reviewer's browser. Authorship (author,
// legacy IDs, sources) stays on the server during review.
const COLS = `c.id, c.public_id, to_char(c.concept_date,'YYYY-MM-DD') AS concept_date, c.title, c.category,
  c.logline, c.body_md, c.bold_swing, c.ip_backed, c.ads_id, c.completeness`;

function fbJoin(param: string) {
  return `LEFT JOIN feedback f ON f.concept_id = c.id AND f.reviewer = ANY(${param})`;
}
const FB_AGG = `COALESCE(json_agg(json_build_object('reviewer', f.reviewer, 'reactions', f.reactions, 'score', f.score,
  'comment', f.comment, 'created_at', f.created_at, 'updated_at', f.updated_at))
  FILTER (WHERE f.reviewer IS NOT NULL), '[]') AS feedback`;

// Replies from the AI partners to the notes of the reviewers in param, their
// follow-ups, and their voice notes (never the audio itself).
function repliesAgg(param: string) {
  return `COALESCE((SELECT json_agg(json_build_object('id', r.id, 'reviewer', r.reviewer, 'author', r.author, 'body_md', r.body_md,
    'comment_seen', r.comment_seen, 'created_at', r.created_at, 'updated_at', r.updated_at) ORDER BY r.created_at)
    FROM feedback_replies r WHERE r.concept_id = c.id AND r.reviewer = ANY(${param})), '[]') AS replies,
  COALESCE((SELECT json_agg(json_build_object('id', m.id::text, 'reviewer', m.reviewer, 'body', m.body, 'created_at', m.created_at)
    ORDER BY m.created_at) FROM feedback_followups m WHERE m.concept_id = c.id AND m.reviewer = ANY(${param})), '[]') AS followups,
  COALESCE((SELECT json_agg(json_build_object('id', v.id, 'reviewer', v.reviewer, 'duration_ms', v.duration_ms, 'created_at', v.created_at)
    ORDER BY v.created_at) FROM voice_notes v WHERE v.concept_id = c.id AND v.reviewer = ANY(${param})), '[]') AS voices`;
}

export function todayCT(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
}

function visibleEmails(me: Reviewer): string[] {
  return [me.email, ...peersOf(me).map((p) => p.email)];
}

export async function conceptsForDate(me: Reviewer, date: string): Promise<Concept[]> {
  return q<Concept>(
    `SELECT ${COLS}, ${FB_AGG}, ${repliesAgg("$2")} FROM concepts c ${fbJoin("$2")}
     WHERE c.concept_date = $1 GROUP BY c.id ORDER BY c.public_id`,
    [date, visibleEmails(me)],
  );
}

export async function conceptByPublicId(me: Reviewer, publicId: string): Promise<Concept | null> {
  const rows = await q<Concept>(
    `SELECT ${COLS}, ${FB_AGG}, ${repliesAgg("$2")} FROM concepts c ${fbJoin("$2")}
     WHERE c.public_id = $1 GROUP BY c.id`,
    [publicId, visibleEmails(me)],
  );
  return rows[0] || null;
}

export async function latestDate(): Promise<string | null> {
  const r = await q<{ d: string | null }>(`SELECT to_char(max(concept_date),'YYYY-MM-DD') AS d FROM concepts`);
  return r[0]?.d || null;
}

export async function adjacentDates(date: string): Promise<{ prev: string | null; next: string | null }> {
  const r = await q<{ prev: string | null; next: string | null }>(
    `SELECT (SELECT to_char(max(concept_date),'YYYY-MM-DD') FROM concepts WHERE concept_date < $1) AS prev,
            (SELECT to_char(min(concept_date),'YYYY-MM-DD') FROM concepts WHERE concept_date > $1) AS next`,
    [date],
  );
  return r[0];
}

export type DaySummary = { date: string; total: number; mine: number };
export async function daySummaries(me: Reviewer): Promise<DaySummary[]> {
  return q<DaySummary>(
    `SELECT to_char(c.concept_date,'YYYY-MM-DD') AS date, count(*)::int AS total,
       count(f.concept_id)::int AS mine
     FROM concepts c LEFT JOIN feedback f ON f.concept_id = c.id AND f.reviewer = $1
       AND (cardinality(f.reactions) > 0 OR f.comment <> '' OR f.score IS NOT NULL)
     GROUP BY c.concept_date ORDER BY c.concept_date DESC`,
    [me.email],
  );
}

export async function categories(): Promise<string[]> {
  const r = await q<{ category: string }>(
    `SELECT DISTINCT category FROM concepts WHERE category <> '' ORDER BY category`,
  );
  return r.map((x) => x.category);
}

// ---------- Vault filtering ----------
export type VaultFilters = {
  q?: string;
  from?: string;
  to?: string;
  who?: "me" | "other" | "both" | "either";
  reaction?: string; // a reaction key or "unreviewed"
  diff?: boolean;
  comments?: boolean;
  category?: string;
  bold?: boolean;
  ip?: boolean;
  minScore?: number; // 1-10, applies to the "who" selection like reactions
  sort?: "newest" | "oldest" | "alpha" | "reaction" | "completion" | "score";
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function vaultSearch(me: Reviewer, f: VaultFilters): Promise<Concept[]> {
  const peers = peersOf(me).map((p) => p.email);
  const params: unknown[] = [visibleEmails(me), me.email, peers];
  // Every query references $2 and $3 so the parameter count always matches.
  const where: string[] = ["$2::text IS NOT NULL", "$3::text[] IS NOT NULL"];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  // $2 = me, $3 = peers
  const reviewed = (who: string) =>
    `EXISTS (SELECT 1 FROM feedback x WHERE x.concept_id = c.id AND x.reviewer ${who} AND (cardinality(x.reactions) > 0 OR x.comment <> '' OR x.score IS NOT NULL))`;
  const reacted = (who: string, r: string) =>
    `EXISTS (SELECT 1 FROM feedback x WHERE x.concept_id = c.id AND x.reviewer ${who} AND ${r} = ANY(x.reactions))`;
  const ME = "= $2";
  const OTHER = "= ANY($3)";

  if (f.q && f.q.trim()) {
    const t = p(f.q.trim());
    where.push(`(c.search @@ websearch_to_tsquery('english', ${t}) OR c.title ILIKE '%' || ${t} || '%' OR c.public_id ILIKE ${t} OR c.ads_id ILIKE ${t})`);
  }
  if (f.from && DATE_RE.test(f.from)) where.push(`c.concept_date >= ${p(f.from)}`);
  if (f.to && DATE_RE.test(f.to)) where.push(`c.concept_date <= ${p(f.to)}`);
  if (f.category) where.push(`c.category = ${p(f.category)}`);
  if (f.bold) where.push(`c.bold_swing`);
  if (f.ip) where.push(`c.ip_backed`);

  if (f.reaction) {
    const who = f.who || "me";
    if (f.reaction === "unreviewed") {
      if (who === "me") where.push(`NOT ${reviewed(ME)}`);
      if (who === "other") where.push(`NOT ${reviewed(OTHER)}`);
      if (who === "both") where.push(`NOT ${reviewed(ME)} AND NOT ${reviewed(OTHER)}`);
      if (who === "either") where.push(`(NOT ${reviewed(ME)} OR NOT ${reviewed(OTHER)})`);
    } else if (REACTION_KEYS.includes(f.reaction)) {
      const r = p(f.reaction);
      if (who === "me") where.push(reacted(ME, r));
      if (who === "other") where.push(reacted(OTHER, r));
      if (who === "both") where.push(`${reacted(ME, r)} AND ${reacted(OTHER, r)}`);
      if (who === "either") where.push(`(${reacted(ME, r)} OR ${reacted(OTHER, r)})`);
    }
  }
  if (f.minScore && f.minScore >= 1 && f.minScore <= 10) {
    const n = p(f.minScore);
    const scored = (who: string) => `EXISTS (SELECT 1 FROM feedback x WHERE x.concept_id = c.id AND x.reviewer ${who} AND x.score >= ${n})`;
    const who = f.who || "me";
    if (who === "me") where.push(scored(ME));
    if (who === "other") where.push(scored(OTHER));
    if (who === "both") where.push(`${scored(ME)} AND ${scored(OTHER)}`);
    if (who === "either") where.push(`(${scored(ME)} OR ${scored(OTHER)})`);
  }
  if (f.diff) {
    where.push(`EXISTS (SELECT 1 FROM feedback a JOIN feedback b ON a.concept_id = b.concept_id
      WHERE a.concept_id = c.id AND a.reviewer = $2 AND b.reviewer = ANY($3)
      AND cardinality(a.reactions) > 0 AND cardinality(b.reactions) > 0
      AND (SELECT array_agg(v ORDER BY v) FROM unnest(a.reactions) v) IS DISTINCT FROM (SELECT array_agg(v ORDER BY v) FROM unnest(b.reactions) v))`);
  }
  if (f.comments) {
    where.push(`EXISTS (SELECT 1 FROM feedback x WHERE x.concept_id = c.id AND x.reviewer = ANY($1) AND x.comment <> '')`);
  }

  const order = {
    newest: "c.concept_date DESC, c.public_id",
    oldest: "c.concept_date ASC, c.public_id",
    alpha: "lower(c.title) ASC",
    reaction: `count(*) FILTER (WHERE 'love' = ANY(f.reactions)) DESC, count(*) FILTER (WHERE f.reactions && ARRAY['intrigued','wild']) DESC,
               count(*) FILTER (WHERE 'needs_work' = ANY(f.reactions)) DESC, count(*) FILTER (WHERE 'pass' = ANY(f.reactions)) ASC, c.concept_date DESC`,
    score: `avg(f.score) DESC NULLS LAST, max(f.score) DESC NULLS LAST, c.concept_date DESC`,
    completion: `count(*) FILTER (WHERE cardinality(f.reactions) > 0 OR f.comment <> '' OR f.score IS NOT NULL) ASC, c.concept_date DESC`,
  }[f.sort || "newest"];

  return q<Concept>(
    `SELECT ${COLS}, ${FB_AGG}, ${repliesAgg("$1")} FROM concepts c ${fbJoin("$1")}
     WHERE ${where.join(" AND ")}
     GROUP BY c.id ORDER BY ${order} LIMIT 1000`,
    params,
  );
}

// ---------- Shortlist ----------
export const SHORTLISTS = [
  { key: "top_rated", title: "Top rated", blurb: "Average score of 8 or more." },
  { key: "disagree", title: "Biggest disagreement", blurb: "Scores 4 or more points apart." },
  { key: "both_love", title: "Both love it", blurb: "Every reviewer marked ❤️." },
  { key: "either_love", title: "Either loves it", blurb: "At least one ❤️." },
  { key: "both_intrigued", title: "Both intrigued", blurb: "Every reviewer marked 👀." },
  { key: "needs_work", title: "Needs work, has potential", blurb: "🛠️ from someone, and no ❌ from anyone." },
  { key: "wild", title: "Wild ideas worth revisiting", blurb: "At least one 🤯." },
  { key: "discussed", title: "Most discussed", blurb: "The longest written conversations." },
] as const;

export async function shortlist(me: Reviewer, key: string): Promise<Concept[]> {
  const all = visibleEmails(me);
  const n = all.length;
  const having: Record<string, string> = {
    both_love: `count(*) FILTER (WHERE 'love' = ANY(f.reactions)) = ${n}`,
    either_love: `count(*) FILTER (WHERE 'love' = ANY(f.reactions)) >= 1`,
    both_intrigued: `count(*) FILTER (WHERE 'intrigued' = ANY(f.reactions)) = ${n}`,
    needs_work: `count(*) FILTER (WHERE 'needs_work' = ANY(f.reactions)) >= 1 AND count(*) FILTER (WHERE 'pass' = ANY(f.reactions)) = 0`,
    wild: `count(*) FILTER (WHERE 'wild' = ANY(f.reactions)) >= 1`,
    discussed: `sum(length(coalesce(f.comment,''))) >= 40`,
    top_rated: `avg(f.score) >= 8`,
    disagree: `count(f.score) >= 2 AND max(f.score) - min(f.score) >= 4`,
  };
  const order =
    key === "discussed" ? "sum(length(coalesce(f.comment,''))) DESC"
    : key === "top_rated" ? "avg(f.score) DESC, c.concept_date DESC"
    : key === "disagree" ? "max(f.score) - min(f.score) DESC, c.concept_date DESC"
    : "c.concept_date DESC, c.public_id";
  if (!having[key]) return [];
  return q<Concept>(
    `SELECT ${COLS}, ${FB_AGG}, ${repliesAgg("$1")} FROM concepts c ${fbJoin("$1")}
     GROUP BY c.id HAVING ${having[key]} ORDER BY ${order} LIMIT 200`,
    [all],
  );
}
