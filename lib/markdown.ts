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

export function renderMarkdown(md: string): string {
  // Bare URLs in pasted text become links via GFM autolinks.
  return marked.parse(md, { async: false }) as string;
}

// Drop the first heading line (the card shows the title separately).
export function bodyWithoutTitle(md: string): string {
  return md.replace(/^\s*#{1,3} .*\n?/, "");
}
