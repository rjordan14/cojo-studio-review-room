import "server-only";
import { renderMarkdown, bodyWithoutTitle, hideAuthorLabels } from "@/lib/markdown";
import type { CollectionConcept } from "@/lib/collection";

// Renders the daily email. It carries every concept in full, in the same
// neutral order as the Review Room, and nothing that reveals which AI wrote
// what: no author, no internal ids, no source documents.

export type EmailKind = "daily" | "update" | "empty";

export type RenderInput = {
  kind: EmailKind;
  date: string;
  baseUrl: string;
  concepts: CollectionConcept[];
  complete: boolean; // both batches present
  totalForDay: number; // for updates: how many concepts the day now has
  replies?: RepliesSection; // daily and empty emails only
};

// New replies since the last daily email: who answered whom on which
// concept, never the text (each reviewer's note stays hidden from the other
// reviewer until they react, and the email goes to both).
export type RepliesSection = {
  items: { public_id: string; title: string; author: string; reviewer_name: string; count?: number }[];
  waitingQuestions: number;
};
const AI_NAME: Record<string, string> = { claude: "Claude", chatgpt: "ChatGPT" };
const MAX_REPLY_LINES = 25;
const times = (n?: number) => (n && n > 1 ? ` (${n} replies)` : "");

export type RenderedEmail = { subject: string; html: string; text: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function longDate(d: string) {
  return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

// Email clients ignore most stylesheets, so the rendered concept HTML gets
// inline styles on each tag it uses.
const TAG_STYLES: Record<string, string> = {
  h1: "font-size:18px;margin:18px 0 6px;color:#1b1b1f",
  h2: "font-size:17px;margin:18px 0 6px;color:#1b1b1f",
  h3: "font-size:13px;letter-spacing:.04em;text-transform:uppercase;margin:16px 0 4px;color:#5b5b66",
  h4: "font-size:14px;margin:14px 0 4px;color:#1b1b1f",
  p: "margin:0 0 10px;line-height:1.55",
  ul: "margin:0 0 10px;padding-left:20px;line-height:1.55",
  ol: "margin:0 0 10px;padding-left:20px;line-height:1.55",
  li: "margin:0 0 4px",
  a: "color:#3b5bdb",
  table: "border-collapse:collapse;margin:0 0 12px;font-size:13px",
  th: "border:1px solid #ddd;padding:4px 6px;text-align:left;background:#f4f4f6",
  td: "border:1px solid #ddd;padding:4px 6px;vertical-align:top",
  blockquote: "margin:0 0 10px;padding-left:12px;border-left:3px solid #ddd;color:#444",
  code: "font-family:Menlo,Consolas,monospace;font-size:13px",
  hr: "border:0;border-top:1px solid #e3e3e8;margin:14px 0",
};

function inlineStyles(html: string): string {
  return html.replace(/<(h[1-4]|p|ul|ol|li|a|table|th|td|blockquote|code|hr)(\s[^>]*)?>/g, (_m, tag: string, attrs = "") => {
    const style = TAG_STYLES[tag];
    return `<${tag}${attrs} style="${style}">`;
  });
}

function button(href: string, label: string) {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:14px 0"><tr><td style="background:#1b1b1f;border-radius:6px">
<a href="${esc(href)}" style="display:inline-block;padding:11px 20px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px">${esc(label)}</a>
</td></tr></table>`;
}

function tags(c: CollectionConcept): string[] {
  const t: string[] = [];
  if (c.bold_swing) t.push("Bold Swing");
  if (c.ip_backed) t.push("IP & Audience-Backed");
  if (c.completeness === "summary") t.push("Summary record");
  return t;
}

function subjectFor(i: RenderInput) {
  if (i.kind === "update") return `CoJo Studio | Daily Briefing Update | ${i.date}`;
  if (i.kind === "empty") return `CoJo Studio | No concepts published yet | ${i.date}`;
  return `CoJo Studio | Daily Briefing | ${i.date}`;
}

function statusLine(i: RenderInput): string {
  const n = i.concepts.length;
  const s = (k: number) => `${k} concept${k === 1 ? "" : "s"}`;
  if (i.kind === "empty") {
    return "The Review Room has no concepts for today yet. Neither batch had been published when the daily email was due. This email was sent so a missed morning doesn't go unnoticed.";
  }
  if (i.kind === "update") {
    return `${s(n)} arrived after this morning's email. The day now has ${s(i.totalForDay)}. They are below in full.`;
  }
  return i.complete
    ? `${s(n)} from both batches, in no particular order.`
    : `${s(n)}, in no particular order. Only one of the two batches had been published when this email was due. If the other arrives later today, its concepts will follow in a short update email.`;
}

export function renderEmail(i: RenderInput): RenderedEmail {
  const day = `${i.baseUrl}/day/${i.date}`;
  const subject = subjectFor(i);
  const status = statusLine(i);
  const head = i.kind === "update" ? "Daily Briefing Update" : i.kind === "empty" ? "Daily Briefing" : "Daily Briefing";

  // ---------- HTML ----------
  const index = i.concepts.length > 1
    ? `<ol style="margin:0 0 6px;padding-left:20px;line-height:1.5">${i.concepts
        .map((c) => `<li style="margin:0 0 4px"><strong>${esc(c.title)}</strong>${c.logline ? ` <span style="color:#5b5b66">— ${esc(c.logline)}</span>` : ""}</li>`)
        .join("")}</ol>`
    : "";
  const cards = i.concepts
    .map((c) => {
      const meta = [`<span style="font-family:Menlo,Consolas,monospace">${esc(c.public_id)}</span>`, ...tags(c).map((t) => `<strong style="color:#a6402c">${esc(t)}</strong>`)].join(" &nbsp;·&nbsp; ");
      const body = inlineStyles(renderMarkdown(bodyWithoutTitle(c.body_md)));
      return `<div style="border-top:2px solid #1b1b1f;padding:18px 0 8px;margin-top:22px">
<div style="font-size:12px;color:#5b5b66">${meta}</div>
<h2 style="font-size:22px;line-height:1.25;margin:6px 0 6px;color:#1b1b1f">${esc(c.title)}</h2>
${c.logline ? `<p style="margin:0 0 6px;font-size:16px;line-height:1.45;font-style:italic">${esc(c.logline)}</p>` : ""}
${c.category ? `<p style="margin:0 0 12px;font-size:13px;color:#5b5b66">${esc(c.category)}</p>` : ""}
<div style="font-size:15px;color:#1b1b1f">${body}</div>
<p style="margin:10px 0 0"><a href="${esc(`${i.baseUrl}/concept/${c.public_id}`)}" style="color:#3b5bdb;font-weight:600">React to this concept in the Review Room →</a></p>
</div>`;
    })
    .join("\n");
  const rs = i.kind !== "update" ? i.replies : undefined;
  const replyLines = (rs?.items || []).slice(0, MAX_REPLY_LINES);
  const moreReplies = (rs?.items.length || 0) - replyLines.length;
  const showReplies = !!rs && (rs.items.length > 0 || rs.waitingQuestions > 0);
  const waitingLine = rs && rs.waitingQuestions > 0
    ? `${rs.waitingQuestions} question${rs.waitingQuestions === 1 ? " is" : "s are"} still waiting for an answer.`
    : "";
  const repliesHtml = showReplies
    ? `<div style="border-top:2px solid #1b1b1f;padding:16px 0 4px;margin-top:22px">
<h2 style="font-size:18px;margin:0 0 6px;color:#1b1b1f">Replies to your feedback</h2>
${replyLines.length
  ? `<ul style="margin:0 0 8px;padding-left:20px;line-height:1.55">${replyLines
      .map((r) => `<li style="margin:0 0 4px">${esc(AI_NAME[r.author] || r.author)} answered ${esc(r.reviewer_name)}’s note on <a href="${esc(`${i.baseUrl}/concept/${r.public_id}`)}" style="color:#3b5bdb">${esc(r.title)}</a>${times(r.count)}</li>`)
      .join("")}</ul>${moreReplies > 0 ? `<p style="margin:0 0 8px">And ${moreReplies} more.</p>` : ""}`
  : `<p style="margin:0 0 8px">No new replies since the last briefing.</p>`}
${waitingLine ? `<p style="margin:0 0 8px;color:#5b5b66">${esc(waitingLine)}</p>` : ""}
</div>`
    : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f6">
<div style="max-width:680px;margin:0 auto;padding:20px 16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b1b1f">
<p style="margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5b5b66">CoJo Studio · ${esc(head)}</p>
<h1 style="font-size:26px;margin:4px 0 8px">${esc(longDate(i.date))}</h1>
<p style="margin:0 0 4px;line-height:1.5">${esc(status)}</p>
${button(day, i.kind === "empty" ? "Open the Review Room" : "Review today's ideas")}
${index}
${repliesHtml}
${cards}
${i.concepts.length ? button(day, "Review today's ideas") : ""}
<p style="margin:22px 0 0;font-size:12px;color:#8a8a94;line-height:1.5">Delivered automatically by the CoJo Studio Review Room. Authorship stays hidden until review. Reactions and comments are saved in the Review Room, not by replying to this email.</p>
</div></body></html>`;

  // ---------- Plain text ----------
  const plain = (md: string) => hideAuthorLabels(bodyWithoutTitle(md)).replace(/\n{3,}/g, "\n\n").trim();
  const textCards = i.concepts
    .map((c, k) => [
      `${"=".repeat(60)}`,
      `${k + 1}. ${c.title}`,
      [c.public_id, ...tags(c)].join(" · "),
      c.logline ? `Logline: ${c.logline}` : "",
      c.category ? `Category: ${c.category}` : "",
      "",
      plain(c.body_md),
      "",
      `React: ${i.baseUrl}/concept/${c.public_id}`,
    ].filter((l, idx) => l !== "" || idx === 5 || idx === 7).join("\n"))
    .join("\n\n");
  const repliesText = showReplies
    ? [
        "=".repeat(60),
        "Replies to your feedback",
        ...(replyLines.length
          ? replyLines.map((r) => `- ${AI_NAME[r.author] || r.author} answered ${r.reviewer_name}’s note on ${r.title}${times(r.count)}: ${i.baseUrl}/concept/${r.public_id}`)
          : ["No new replies since the last briefing."]),
        ...(moreReplies > 0 ? [`And ${moreReplies} more.`] : []),
        ...(waitingLine ? [waitingLine] : []),
        "",
      ].join("\n")
    : "";
  const text = [
    `CoJo Studio · ${head} · ${longDate(i.date)}`,
    "",
    status,
    "",
    `Review today's ideas: ${day}`,
    "",
    ...(repliesText ? [repliesText] : []),
    textCards,
    "",
    i.concepts.length ? `Review today's ideas: ${day}` : "",
    "",
    "Delivered automatically by the CoJo Studio Review Room.",
  ].join("\n");

  return { subject, html, text };
}
