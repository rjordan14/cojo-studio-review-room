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
};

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
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f6">
<div style="max-width:680px;margin:0 auto;padding:20px 16px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1b1b1f">
<p style="margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5b5b66">CoJo Studio · ${esc(head)}</p>
<h1 style="font-size:26px;margin:4px 0 8px">${esc(longDate(i.date))}</h1>
<p style="margin:0 0 4px;line-height:1.5">${esc(status)}</p>
${button(day, i.kind === "empty" ? "Open the Review Room" : "Review today's ideas")}
${index}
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
  const text = [
    `CoJo Studio · ${head} · ${longDate(i.date)}`,
    "",
    status,
    "",
    `Review today's ideas: ${day}`,
    "",
    textCards,
    "",
    i.concepts.length ? `Review today's ideas: ${day}` : "",
    "",
    "Delivered automatically by the CoJo Studio Review Room.",
  ].join("\n");

  return { subject, html, text };
}
