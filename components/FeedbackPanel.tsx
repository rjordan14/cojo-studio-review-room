"use client";

import { useEffect, useRef, useState } from "react";

const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it" },
  { key: "intrigued", emoji: "👀", label: "Intrigued" },
  { key: "needs_work", emoji: "🛠️", label: "Needs work" },
  { key: "pass", emoji: "❌", label: "Pass" },
  { key: "wild", emoji: "🤯", label: "Wild" },
] as const;

type Mine = { reaction: string | null; comment: string };
type Other = { name: string; reaction: string | null; comment: string };
type Status = "idle" | "saving" | "saved" | "error";

export default function FeedbackPanel({
  conceptId,
  title,
  initial,
  others,
  onReviewedChange,
}: {
  conceptId: string;
  title: string;
  initial: Mine;
  others: Other[];
  onReviewedChange?: (reviewed: boolean) => void;
}) {
  const [reaction, setReaction] = useState<string | null>(initial.reaction);
  const [comment, setComment] = useState(initial.comment);
  const [status, setStatus] = useState<Status>("idle");
  const [revealed, setRevealed] = useState(false);
  const savedComment = useRef(initial.comment);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewed = !!reaction || comment.trim().length > 0;

  useEffect(() => onReviewedChange?.(reviewed), [reviewed, onReviewedChange]);

  async function save(patch: { reaction?: string | null; comment?: string }) {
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
    } catch {
      setStatus("error");
    }
  }

  function pick(key: string) {
    const next = reaction === key ? null : key;
    setReaction(next);
    void save({ reaction: next });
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

  const submittedOthers = others.filter((o) => o.reaction || o.comment.trim());
  const showOthers = reviewed || revealed;
  const statusText =
    status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "error" ? "Couldn’t save. Check your connection and try again." : "";

  return (
    <section className="fb" aria-label={`Your feedback on ${title}`}>
      <p className="fb-label">
        <span>Your reaction</span>
      </p>
      <div className="reactions" role="group" aria-label="Reaction">
        {REACTIONS.map((r) => (
          <button key={r.key} type="button" className="rx" aria-pressed={reaction === r.key} onClick={() => pick(r.key)}>
            <span className="e" aria-hidden="true">{r.emoji}</span>
            <span className="l">{r.label}</span>
          </button>
        ))}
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
        {statusText}
        {status === "error" && (
          <button type="button" className="reveal" style={{ marginTop: 6 }} onClick={() => save({ reaction, comment })}>
            Retry save
          </button>
        )}
      </div>

      {showOthers ? (
        <div className="others">
          <h4>{others.length === 1 ? others[0].name : "Other reviewers"}</h4>
          {submittedOthers.length === 0 ? (
            <p className="empty" style={{ margin: 0 }}>
              {others.length === 1 ? `${others[0].name} hasn’t reviewed this yet.` : "No one else has reviewed this yet."}
            </p>
          ) : (
            submittedOthers.map((o) => {
              const r = REACTIONS.find((x) => x.key === o.reaction);
              return (
                <div className="other" key={o.name}>
                  <span className="who2">{o.name}</span>{" "}
                  {r ? <span>{r.emoji} {r.label}</span> : <span className="empty">no reaction</span>}
                  {o.comment.trim() && <p className="c">{o.comment}</p>}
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
