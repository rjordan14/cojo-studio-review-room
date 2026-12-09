import "server-only";
import { Marked } from "marked";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Concept text is rendered from markdown with all raw HTML escaped and only
// https/http links kept, so imported text can never inject markup.
const marked = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return esc(text);
    },
    link({ href, tokens }) {
      const label = this.parser.parseInline(tokens);
      if (!/^https?:\/\//i.test(href)) return label;
      return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${label}</a>`;
    },
    image({ text }) {
      return esc(text || "");
    },
  },
});

// Concepts from different sources format their fields differently: Claude's
// use "### Heading" sections, ChatGPT's use inline labels such as
// "How it works: ..." or "*Entertainment engine:* ...". Turn every inline
// label at the start of a line into the same section heading so all concepts
// read the same way. Only the presentation changes; the words stay as written.
const NOT_LABELS = new Set(["fact", "speculation", "example", "note", "imagine", "illustrative"]);
const LABEL_LINE = /^\s*(?:\*\*|\*|_)?([A-Z][A-Za-z0-9&'’/(), -]{1,60}?)(?:\*\*|\*|_)?:(?:\*\*|\*|_)?\s+(.+)$/;

// Section titles that appear on their own line in some pasted transcripts.
const STANDALONE_HEADINGS = new Set([
  "how it works", "how the competition works", "how an episode works", "how an episode plays out",
  "season structure", "season one", "episode structure", "competitive landscape", "why this could work",
  "why i like it", "the bigger opportunity", "the real people worth approaching", "imagine these episodes",
  "watch the actual competition", "the challenges", "the game mechanics", "the production solution",
  "imagine the competing movies", "where we start", "the events", "what the audience experiences",
  "imagine the casting", "the emotional engine", "possible experiences", "production considerations",
]);

// Rows separated by tabs (pasted tables) become Markdown tables.
function tabTables(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].includes("\t")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("\t")) rows.push(lines[i++].split("\t").map((c) => c.trim().replace(/\|/g, "\\|")));
      const n = Math.max(...rows.map((r) => r.length));
      const fmt = (r: string[]) => "| " + Array.from({ length: n }, (_, k) => r[k] || "").join(" | ") + " |";
      out.push("", fmt(rows[0]), "|" + " --- |".repeat(n), ...rows.slice(1).map(fmt), "");
    } else out.push(lines[i++]);
  }
  return out.join("\n");
}

function structureLabels(md: string): string {
  return tabTables(md)
    .split("\n")
    .map((line) => {
      if (STANDALONE_HEADINGS.has(line.trim().replace(/[*_]/g, "").toLowerCase())) return `\n### ${line.trim().replace(/[*_]/g, "")}\n`;
      if (/^\s*(#|[-*+] |\d+\.)/.test(line)) return line;
      const m = line.match(LABEL_LINE);
      if (!m) return line;
      const label = m[1].trim();
      if (label.split(/\s+/).length > 6 || NOT_LABELS.has(label.toLowerCase().split(/\s+/)[0])) return line;
      return `\n### ${label}\n\n${m[2].trim()}\n`;
    })
    .join("\n");
}

// Each AI labels its concepts in its own style (Dec9-A, D1209-01,
// CG-20261209-01), which would reveal authorship during blind review. The
// labels are stored with the original text but not displayed.
export function hideAuthorLabels(md: string): string {
  return md.replace(/\b(?:D\d{4}-\d{2}|CG-\d{8}-\d{2}|(?:Nov|Dec|Jan|Feb)\d{1,2}-[A-E])\b:?\s*(?:·\s*)?/g, "");
}

export function renderMarkdown(md: string): string {
  // Bare URLs in pasted text become links via GFM autolinks.
  return marked.parse(structureLabels(hideAuthorLabels(md)), { async: false }) as string;
}

// Drop the first heading line (the card shows the title separately).
export function bodyWithoutTitle(md: string): string {
  return md.replace(/^\s*#{1,3} .*\n?/, "");
}

// Research notes (Genome page) are shown as written: no label restructuring
// and no hiding of IDs, since they aren't part of blind review.
export function renderNotes(md: string): string {
  return marked.parse(md, { async: false }) as string;
}
