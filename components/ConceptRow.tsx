import Link from "next/link";
import { REACTIONS, type Concept } from "@/lib/concepts";
import { nameOf, type Reviewer } from "@/lib/reviewers";

export default function ConceptRow({ c, me }: { c: Concept; me: Reviewer }) {
  const marks = c.feedback
    .filter((f) => f.reactions?.length || f.score != null)
    .map((f) => ({
      who: f.reviewer === me.email ? "You" : nameOf(f.reviewer),
      rs: REACTIONS.filter((x) => f.reactions.includes(x.key)),
      score: f.score,
    }));
  const comments = c.feedback.filter((f) => f.comment.trim()).length;
  // Only replies to your own note: replies to the other reviewer stay with
  // their feedback, which is hidden until you react.
  const toMe = (c.replies || []).filter((r) => r.reviewer === me.email).length;
  return (
    <Link className="row" href={`/concept/${c.public_id}`}>
      <div>
        <h4>{c.title}</h4>
        <p>{c.logline}</p>
        <div className="card-meta" style={{ margin: "8px 0 0" }}>
          <span className="mono">{c.public_id}</span>
          {c.category && <span>· {c.category}</span>}
          {c.bold_swing && <span className="tag bold">Bold Swing</span>}
          {c.ip_backed && <span className="tag ip">IP &amp; Audience</span>}
          {c.completeness === "summary" && <span className="tag summary">Summary record</span>}
          {comments > 0 && <span>· 💬 {comments}</span>}
          {toMe > 0 && <span title="Replies to your note">· ↩ {toMe} {toMe === 1 ? "reply" : "replies"}</span>}
        </div>
      </div>
      <div className="rxs" aria-label="Reactions">
        {marks.length === 0 ? (
          <small>Not reviewed</small>
        ) : (
          marks.map((m) => (
            <div key={m.who} title={`${m.who}: ${[...m.rs.map((r) => r.label), m.score != null ? `score ${m.score}/10` : ""].filter(Boolean).join(", ")}`}>
              {m.rs.map((r) => r.emoji).join("")}
              {m.score != null && <span className="scorechip">{m.score}</span>}
              <small>{m.who}</small>
            </div>
          ))
        )}
      </div>
    </Link>
  );
}
