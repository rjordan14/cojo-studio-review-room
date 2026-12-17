import Link from "next/link";
import FeedbackPanel, { type ThreadItem } from "@/components/FeedbackPanel";
import { renderMarkdown, renderNotes, bodyWithoutTitle, hideAuthorLabels } from "@/lib/markdown";
import { AUTHOR_NAME } from "@/lib/replies";
import { nameOf, peersOf, type Reviewer } from "@/lib/reviewers";
import type { Concept } from "@/lib/concepts";

export function fmtDate(d: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", month: "long", day: "numeric", year: "numeric" }) {
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

export function myFeedback(c: Concept, me: Reviewer) {
  return c.feedback.find((f) => f.reviewer === me.email);
}
export function isReviewed(c: Concept, me: Reviewer) {
  const f = myFeedback(c, me);
  return !!f && ((f.reactions?.length ?? 0) > 0 || f.comment.trim().length > 0 || f.score != null);
}

// One reviewer's conversation under their note: the AI replies (Markdown
// rendered on the server with raw HTML escaped, so the browser only gets
// safe HTML) and the reviewer's follow-ups, in time order.
function threadFor(c: Concept, email: string, meEmail: string): ThreadItem[] {
  const replies: ThreadItem[] = (c.replies || [])
    .filter((r) => r.reviewer === email)
    .map((r) => ({ id: `r-${r.id}`, kind: "ai", name: AUTHOR_NAME[r.author] || r.author, html: renderNotes(r.body_md), md: r.body_md, commentSeen: r.comment_seen, at: r.created_at }));
  const ups: ThreadItem[] = (c.followups || [])
    .filter((m) => m.reviewer === email)
    .map((m) => ({ id: `f-${m.id}`, kind: "reviewer", name: email === meEmail ? "You" : nameOf(email), md: m.body, at: m.created_at }));
  return [...replies, ...ups].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

// Only what the player needs: no emails in the page.
function voicesFor(c: Concept, email: string) {
  return (c.voices || []).filter((v) => v.reviewer === email).map(({ id, duration_ms, created_at }) => ({ id, duration_ms, created_at }));
}

// The concept as plain Markdown for the "Discuss with…" buttons (without the
// labels that would reveal which AI wrote it).
function conceptForChat(c: Concept): string {
  return [
    `# ${c.title}`,
    c.logline ? `Logline: ${c.logline}` : "",
    c.category ? `Category: ${c.category}` : "",
    [c.bold_swing ? "Bold Swing" : "", c.ip_backed ? "IP & Audience-Backed" : ""].filter(Boolean).join(", "),
    "",
    hideAuthorLabels(bodyWithoutTitle(c.body_md)).trim(),
  ].filter((l, i) => l !== "" || i === 4).join("\n");
}

export default function ConceptCard({ c, me, open = false, showDate = false }: { c: Concept; me: Reviewer; open?: boolean; showDate?: boolean }) {
  const mine = myFeedback(c, me);
  const others = peersOf(me).map((p) => {
    const f = c.feedback.find((x) => x.reviewer === p.email);
    return { name: nameOf(p.email), reactions: f?.reactions ?? [], comment: f?.comment ?? "", score: f?.score ?? null, replies: threadFor(c, p.email, me.email), voices: voicesFor(c, p.email) };
  });
  const reviewed = isReviewed(c, me);
  return (
    <article className={`card${reviewed ? " reviewed" : ""}`} id={c.public_id}>
      <div className="card-meta">
        <span className="mono">{c.public_id}</span>
        {c.ads_id && <span className="mono">· {c.ads_id}</span>}
        {showDate && <span>· {fmtDate(c.concept_date, { month: "short", day: "numeric", year: "numeric" })}</span>}
        {c.bold_swing && <span className="tag bold">Bold Swing</span>}
        {c.ip_backed && <span className="tag ip">IP &amp; Audience-Backed</span>}
        {c.completeness === "summary" && <span className="tag summary" title="Only the tracker summary of this concept was archived.">Summary record</span>}
        {reviewed && <span className="tag done">Reviewed</span>}
      </div>
      <h2><Link href={`/concept/${c.public_id}`}>{c.title}</Link></h2>
      {c.logline && <p className="logline">{c.logline}</p>}
      {c.category && <p className="category">{c.category}</p>}
      <details className="body" open={open}>
        <summary>Full concept</summary>
        <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(bodyWithoutTitle(c.body_md)) }} />
      </details>
      <FeedbackPanel
        conceptId={c.public_id}
        title={c.title}
        initial={{ reactions: mine?.reactions ?? [], comment: mine?.comment ?? "", score: mine?.score ?? null }}
        others={others}
        replies={threadFor(c, me.email, me.email)}
        voices={voicesFor(c, me.email)}
        meName={me.name}
        conceptText={conceptForChat(c)}
      />
    </article>
  );
}
