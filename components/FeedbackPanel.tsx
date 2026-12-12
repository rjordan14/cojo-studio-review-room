"use client";

import { useEffect, useRef, useState } from "react";
import { SCORE_ANCHORS, scoreMeaning } from "@/lib/scale";

const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it" },
  { key: "intrigued", emoji: "👀", label: "Intrigued" },
  { key: "needs_work", emoji: "🛠️", label: "Needs work" },
  { key: "pass", emoji: "❌", label: "Pass" },
  { key: "wild", emoji: "🤯", label: "Wild" },
] as const;

type Mine = { reactions: string[]; comment: string; score: number | null };
export type ThreadReply = { id: string; name: string; html: string; commentSeen: string; at: string };
type Other = { name: string; reactions: string[]; comment: string; score: number | null; replies: ThreadReply[] };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// The AI partners' replies to one reviewer's note, signed by name. A reply
// written for an earlier version of the note says so and shows that version.
function Thread({ replies, current, whose }: { replies: ThreadReply[]; current: string; whose: string }) {
  if (!replies.length) return null;
  return (
    <div className="thread" aria-label={`Replies to ${whose} note`}>
      {replies.map((r) => {
        const earlier = r.commentSeen.trim() !== current.trim();
        return (
          <div className="reply" key={r.id}>
            <p className="reply-head">
              <span className="reply-name">{r.name}</span>
              <span className="reply-when">replied {when(r.at)}</span>
            </p>
            {earlier && (
              <details className="reply-earlier">
                <summary>Answers an earlier version of {whose} note</summary>
                <p>{r.commentSeen}</p>
              </details>
            )}
            <div className="prose reply-body" dangerouslySetInnerHTML={{ __html: r.html }} />
          </div>
        );
      })}
    </div>
  );
}
type Status = "idle" | "saving" | "saved" | "error";

export default function FeedbackPanel({
  conceptId,
  title,
  initial,
  others,
  replies = [],
  onReviewedChange,
}: {
  conceptId: string;
  title: string;
  initial: Mine;
  others: Other[];
  replies?: ThreadReply[];
  onReviewedChange?: (reviewed: boolean) => void;
}) {
  const [reactions, setReactions] = useState<string[]>(initial.reactions);
  const [comment, setComment] = useState(initial.comment);
  const [score, setScore] = useState<number | null>(initial.score);
  const [status, setStatus] = useState<Status>("idle");
  const [saveCount, setSaveCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const savedComment = useRef(initial.comment);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewed = reactions.length > 0 || comment.trim().length > 0 || score !== null;

  useEffect(() => onReviewedChange?.(reviewed), [reviewed, onReviewedChange]);

  async function save(patch: { reactions?: string[]; comment?: string; score?: number | null }) {
    setStatus("saving");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conceptId, ...patch }),
      });
      if (!res.ok) throw new Error(String(res.status));
      if (patch.comment !== undefined) savedComment.current = patch.comment;
      setStatus("saved");
      setSaveCount((n) => n + 1);
    } catch {
      setStatus("error");
    }
  }

  // Reactions toggle independently: pick as many as apply.
  function pick(key: string) {
    const next = reactions.includes(key) ? reactions.filter((k) => k !== key) : REACTIONS.map((r) => r.key as string).filter((k) => k === key || reactions.includes(k));
    setReactions(next);
    void save({ reactions: next });
  }

  // Tap a number to score; tap the same number again to clear it.
  function pickScore(n: number) {
    const next = score === n ? null : n;
    setScore(next);
    void save({ score: next });
  }

  function onComment(v: string) {
    setComment(v);
    setStatus("idle");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (v !== savedComment.current) void save({ comment: v });
    }, 900);
  }

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    if (comment !== savedComment.current) void save({ comment });
  }

  // Warn before leaving with an unsaved note.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (comment !== savedComment.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [comment]);

  const submittedOthers = others.filter((o) => o.reactions.length || o.comment.trim() || o.score !== null);
  const showOthers = reviewed || revealed;
  const statusText =
    status === "saving" ? "Saving…" : status === "saved" ? "✓ Saved" : status === "error" ? "Couldn’t save. Check your connection and try again." : "";

  return (
    <section className="fb" aria-label={`Your feedback on ${title}`}>
      <p className="fb-label">
        <span>Your reaction</span>
        <span style={{ textTransform: "none", letterSpacing: 0 }}>Pick as many as fit</span>
      </p>
      <div className="reactions" role="group" aria-label="Reaction">
        {REACTIONS.map((r) => (
          <button key={r.key} type="button" className="rx" aria-pressed={reactions.includes(r.key)} onClick={() => pick(r.key)}>
            <span className="e" aria-hidden="true">{r.emoji}</span>
            <span className="l">{r.label}</span>
          </button>
        ))}
      </div>
      <div className="score" role="group" aria-label="Score from 1 to 10 (optional)">
        <p className="fb-label" style={{ margin: "16px 0 8px" }}>
          <span>Score</span>
          <span style={{ textTransform: "none", letterSpacing: 0 }}>Optional · tap again to clear</span>
        </p>
        <div className="nums">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              className={`num${SCORE_ANCHORS[n] ? " anchor" : ""}`}
              aria-pressed={score === n}
              aria-label={`${n}: ${scoreMeaning(n)}`}
              title={scoreMeaning(n)}
              onClick={() => pickScore(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <p className="score-meaning" aria-live="polite">
          {score !== null ? (
            <><strong>{score}</strong> · {scoreMeaning(score)}</>
          ) : (
            <>10 = I’d pitch this tomorrow · 8 = worth developing now · 6 = something here, not there yet · 4 = not for us · 2 = hard pass</>
          )}
        </p>
      </div>
      <textarea
        className="note"
        placeholder="What works? What doesn’t? Where could this go?"
        aria-label="Written feedback"
        value={comment}
        onChange={(e) => onComment(e.target.value)}
        onBlur={flush}
      />
      <div className={`status ${status}`} role="status" aria-live="polite">
        {statusText && <span className="status-pill" key={`${status}-${saveCount}`}>{statusText}</span>}
        {status === "error" && (
          <button type="button" className="reveal" style={{ marginTop: 6 }} onClick={() => save({ reactions, comment, score })}>
            Retry save
          </button>
        )}
      </div>
      <Thread replies={replies} current={comment} whose="your" />

      {showOthers ? (
        <div className="others">
          <h4>{others.length === 1 ? others[0].name : "Other reviewers"}</h4>
          {submittedOthers.length === 0 ? (
            <p className="empty" style={{ margin: 0 }}>
              {others.length === 1 ? `${others[0].name} hasn’t reviewed this yet.` : "No one else has reviewed this yet."}
            </p>
          ) : (
            submittedOthers.map((o) => {
              const rs = REACTIONS.filter((x) => o.reactions.includes(x.key));
              return (
                <div className="other" key={o.name}>
                  <span className="who2">{o.name}</span>{" "}
                  {rs.length ? <span>{rs.map((r) => `${r.emoji} ${r.label}`).join("  ·  ")}</span> : <span className="empty">no reaction</span>}
                  {o.score !== null && (
                    <span className="other-score" title={scoreMeaning(o.score)}>
                      {"  ·  "}Score <strong>{o.score}</strong>/10
                    </span>
                  )}
                  {o.comment.trim() && <p className="c">{o.comment}</p>}
                  <Thread replies={o.replies} current={o.comment} whose={`${o.name}’s`} />
                </div>
              );
            })
          )}
        </div>
      ) : submittedOthers.length > 0 ? (
        <button type="button" className="reveal" onClick={() => setRevealed(true)}>
          {submittedOthers.map((o) => o.name).join(" and ")} has reacted. React first, or tap to reveal now.
        </button>
      ) : null}
    </section>
  );
}
