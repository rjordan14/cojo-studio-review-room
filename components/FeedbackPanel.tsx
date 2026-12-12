"use client";

import { useEffect, useRef, useState } from "react";
import { SCORE_ANCHORS, scoreMeaning } from "@/lib/scale";
import { composeDiscuss, fitForLink, type DiscussParts } from "@/lib/discuss";

const REACTIONS = [
  { key: "love", emoji: "❤️", label: "Love it" },
  { key: "intrigued", emoji: "👀", label: "Intrigued" },
  { key: "needs_work", emoji: "🛠️", label: "Needs work" },
  { key: "pass", emoji: "❌", label: "Pass" },
  { key: "wild", emoji: "🤯", label: "Wild" },
] as const;

type Mine = { reactions: string[]; comment: string; score: number | null };
// One message under a note: an AI reply ("ai", with server-rendered safe
// HTML) or the reviewer's follow-up ("reviewer", plain text).
export type ThreadItem = { id: string; kind: "ai" | "reviewer"; name: string; html?: string; md: string; commentSeen?: string; at: string };
type Other = { name: string; reactions: string[]; comment: string; score: number | null; replies: ThreadItem[] };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// The conversation under one reviewer's note: AI replies signed by name and
// the reviewer's follow-ups, in time order. A reply written for an earlier
// version of the note says so and shows that version.
function Thread({ items, current, whose }: { items: ThreadItem[]; current: string; whose: string }) {
  if (!items.length) return null;
  return (
    <div className="thread" aria-label={`Conversation about ${whose} note`}>
      {items.map((r) =>
        r.kind === "ai" ? (
          <div className="reply" key={r.id}>
            <p className="reply-head">
              <span className="reply-name">{r.name}</span>
              <span className="reply-when">replied {when(r.at)}</span>
            </p>
            {r.commentSeen !== undefined && r.commentSeen.trim() !== current.trim() && r.commentSeen.trim() !== "" && (
              <details className="reply-earlier">
                <summary>Answers an earlier version of {whose} note</summary>
                <p>{r.commentSeen}</p>
              </details>
            )}
            <div className="prose reply-body" dangerouslySetInnerHTML={{ __html: r.html || "" }} />
          </div>
        ) : (
          <div className="followup" key={r.id}>
            <p className="reply-head">
              <span className="followup-name">{r.name}</span>
              <span className="reply-when">{when(r.at)}</span>
            </p>
            <p className="followup-body">{r.md}</p>
          </div>
        ),
      )}
    </div>
  );
}

// Answer the AI in your own thread. Sent explicitly; the AI answers on its
// own schedule (Claude within the hour during the day, ChatGPT once a day).
function Composer({ conceptId, to, onSent }: { conceptId: string; to: string; onSent: (m: ThreadItem) => void }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  async function send() {
    const body = text.trim();
    if (!body || state === "sending") return;
    setState("sending");
    try {
      const res = await fetch("/api/thread", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conceptId, body }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || String(res.status));
      onSent({ id: `f-${j.message.id}`, kind: "reviewer", name: "You", md: j.message.body, at: j.message.created_at });
      setText("");
      setState("sent");
    } catch (e) {
      setError((e as Error).message);
      setState("error");
    }
  }
  const timing = to === "ChatGPT" ? "ChatGPT answers once a day." : `${to} usually answers within the hour, 7 a.m. to 10 p.m. Central.`;
  return (
    <div className="composer">
      <textarea
        className="note composer-box"
        placeholder={`Reply to ${to}…`}
        aria-label={`Reply to ${to}`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (state !== "sending") setState("idle");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
        }}
      />
      <div className="composer-row">
        <span className="composer-hint" role="status" aria-live="polite">
          {state === "sent" ? `✓ Sent. ${timing}` : state === "error" ? `Couldn’t send (${error}). Try again.` : timing}
        </span>
        <button type="button" className="btn small" onClick={send} disabled={!text.trim() || state === "sending"}>
          {state === "sending" ? "Sending…" : "Send"}
        </button>
      </div>
    </div>
  );
}

const CHAT_APPS = [
  { name: "Claude", url: "https://claude.ai/new" },
  { name: "ChatGPT", url: "https://chatgpt.com/" },
];

// Opens Claude or ChatGPT in a new tab with the concept and the feedback so
// far already in the message box (not sent), to talk it through live on your
// own subscription. The full text is also copied, in case the box is empty
// or the link version had to be shortened. Those chats are not saved here.
function Discuss({ parts }: { parts: () => DiscussParts }) {
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState<string | null>(null);

  function copy(full: string, onDone: (ok: boolean) => void) {
    const copying = navigator.clipboard?.writeText(full);
    if (!copying) return onDone(false);
    copying.then(() => onDone(true), () => onDone(false));
  }

  function go(app: (typeof CHAT_APPS)[number]) {
    const p = parts();
    const full = composeDiscuss(p);
    const link = fitForLink(p, app.url);
    // Start the copy while this page still has focus, then open the app.
    copy(full, (ok) => {
      setFallback(ok ? null : full);
      setStatus(
        link.shortened
          ? `Opened ${app.name} with a shortened version: the whole concept is too long for a link. ${ok ? `The full version is on your clipboard; paste it in instead if you want ${app.name} to see everything.` : "Copy the full version below if you want it to see everything."}`
          : `Opened ${app.name} with the concept and your feedback filled in. Check it and press send.${ok ? " It’s also on your clipboard, in case the box is empty." : ""}`,
      );
    });
    window.open(`${app.url}?q=${encodeURIComponent(link.text)}`, "_blank", "noopener");
  }

  function copyOnly() {
    const full = composeDiscuss(parts());
    copy(full, (ok) => {
      setFallback(ok ? null : full);
      setStatus(ok ? "Copied the concept and your feedback. Paste it into any chat." : "");
    });
  }

  return (
    <div className="discuss">
      <p className="fb-label" style={{ margin: "0 0 8px" }}>
        <span>Talk it through live</span>
      </p>
      <div className="discuss-row">
        {CHAT_APPS.map((a) => (
          <button key={a.name} type="button" className="btn ghost small" onClick={() => go(a)}>
            Discuss with {a.name} ↗
          </button>
        ))}
        <button type="button" className="btn ghost small" onClick={copyOnly}>
          Copy
        </button>
      </div>
      <p className="discuss-hint" role="status" aria-live="polite">
        {status ||
          "Opens the app with the concept and your feedback already in the message box. Those chats aren’t saved here: paste anything worth keeping into your note or a reply."}
      </p>
      {fallback && (
        <div className="discuss-fallback">
          <p className="discuss-hint">Your browser didn’t allow copying. Select all of this, copy it, and paste it into the chat:</p>
          <textarea readOnly value={fallback} onFocus={(e) => e.currentTarget.select()} />
        </div>
      )}
    </div>
  );
}

const REACTION_TEXT = (keys: string[]) => REACTIONS.filter((r) => keys.includes(r.key)).map((r) => r.label).join(", ");

type Status = "idle" | "saving" | "saved" | "error";

export default function FeedbackPanel({
  conceptId,
  title,
  initial,
  others,
  replies = [],
  meName = "",
  conceptText = "",
  onReviewedChange,
}: {
  conceptId: string;
  title: string;
  initial: Mine;
  others: Other[];
  replies?: ThreadItem[];
  meName?: string;
  conceptText?: string;
  onReviewedChange?: (reviewed: boolean) => void;
}) {
  const [reactions, setReactions] = useState<string[]>(initial.reactions);
  const [comment, setComment] = useState(initial.comment);
  const [score, setScore] = useState<number | null>(initial.score);
  const [status, setStatus] = useState<Status>("idle");
  const [saveCount, setSaveCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [thread, setThread] = useState<ThreadItem[]>(replies);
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

  // What the "Discuss with…" buttons hand over: the concept, your feedback
  // and conversation so far, and the other reviewer's feedback only when it
  // is already visible to you.
  function discussParts(): DiscussParts {
    const who = meName || "one of the two people";
    const split = conceptText.indexOf("\n\n");
    const convo = thread.map((m) => `${m.kind === "ai" ? m.name : "Me"}:\n${m.md.trim()}`);
    const otherBlocks = showOthers
      ? submittedOthers.map((o) =>
          [
            `## ${o.name}'s feedback`,
            o.reactions.length ? `Reactions: ${REACTION_TEXT(o.reactions)}` : "",
            o.score !== null ? `Score: ${o.score}/10` : "",
            o.comment.trim() ? `Note: ${o.comment.trim()}` : "",
            ...o.replies.map((m) => `\n${m.kind === "ai" ? m.name : o.name}:\n${m.md.trim()}`),
          ].filter(Boolean).join("\n"),
        )
      : [];
    return {
      intro: `I'm ${who}, one of the two people running CoJo Studio, a small unscripted TV development studio. Below is a concept from our Review Room and our feedback on it so far. Let's talk it through: answer my questions, pressure-test it honestly, and suggest concrete ways to make it a stronger, more sellable series. Keep it conversational.`,
      conceptHead: split >= 0 ? conceptText.slice(0, split) : conceptText,
      conceptBody: split >= 0 ? conceptText.slice(split + 2).trim() : "",
      feedback: [
        "## My feedback",
        reactions.length ? `Reactions: ${REACTION_TEXT(reactions)}` : "Reactions: none yet",
        score !== null ? `Score: ${score}/10 (10 = I'd pitch this tomorrow; 8 = worth developing now; 6 = something here, not there yet; 4 = not for us; 2 = hard pass)` : "Score: not scored",
        comment.trim() ? `My note: ${comment.trim()}` : "My note: none yet",
      ].join("\n"),
      convo,
      others: otherBlocks,
    };
  }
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
      <Thread items={thread} current={comment} whose="your" />
      {thread.some((m) => m.kind === "ai") && (
        <Composer
          conceptId={conceptId}
          to={[...thread].reverse().find((m) => m.kind === "ai")!.name}
          onSent={(m) => setThread((t) => [...t, m])}
        />
      )}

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
                  <Thread items={o.replies} current={o.comment} whose={`${o.name}’s`} />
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
      {conceptText && <Discuss parts={discussParts} />}
    </section>
  );
}
