// Builds the message the "Discuss with…" buttons hand to Claude or ChatGPT:
// the concept, your feedback, the conversation so far and (when visible to
// you) the other reviewer's feedback. Used in the browser; no server code.
//
// The message is passed in the link that opens the app (?q=), which fills in
// the chat box without sending it. Links have practical length limits (the
// Claude desktop app cuts the text at about 14,000 characters, and very long
// links can fail), so the link version is fitted to LINK_BUDGET encoded
// characters by shortening the concept text first, then leaving out the
// other reviewer's feedback, then the oldest messages. The full version is
// always copied to the clipboard as well.

export const LINK_BUDGET = 7000; // encoded characters for the whole link

export type DiscussParts = {
  intro: string;
  conceptHead: string; // title, logline, category, labels
  conceptBody: string;
  feedback: string; // your reactions, score and note
  convo: string[]; // "Name:\ntext" blocks, oldest first
  others: string[]; // the other reviewer's feedback blocks, if visible
};

function cutAtLine(s: string, n: number): string {
  if (n >= s.length) return s;
  const cut = s.slice(0, n);
  const nl = cut.lastIndexOf("\n");
  return (nl > n * 0.6 ? cut.slice(0, nl) : cut).trimEnd();
}

export function composeDiscuss(p: DiscussParts, opt: { bodyChars?: number; convoFrom?: number; others?: boolean } = {}): string {
  const bodyChars = opt.bodyChars ?? p.conceptBody.length;
  const convoFrom = opt.convoFrom ?? 0;
  const withOthers = opt.others ?? true;
  const body = cutAtLine(p.conceptBody, bodyChars);
  const out = [p.intro, "", p.conceptHead];
  if (body) out.push("", body);
  if (bodyChars < p.conceptBody.length) out.push("", "[The concept text was shortened to fit. Ask me and I'll paste the full concept.]");
  out.push("", p.feedback);
  const convo = p.convo.slice(convoFrom);
  if (p.convo.length) {
    out.push("", "## Our conversation so far");
    if (convoFrom > 0) out.push("", "[Earlier messages left out to fit.]");
    for (const m of convo) out.push("", m);
  }
  if (withOthers) for (const o of p.others) out.push("", o);
  return out.join("\n");
}

export type LinkText = { text: string; shortened: boolean };

export function fitForLink(p: DiscussParts, baseUrl: string, budget = LINK_BUDGET): LinkText {
  const fits = (t: string) => baseUrl.length + 3 + encodeURIComponent(t).length <= budget;
  const full = composeDiscuss(p);
  if (fits(full)) return { text: full, shortened: false };

  // Largest amount of concept text that still fits, for a given rest.
  const best = (convoFrom: number, others: boolean): string | null => {
    const at = (n: number) => composeDiscuss(p, { bodyChars: n, convoFrom, others });
    if (!fits(at(0))) return null;
    let lo = 0;
    let hi = p.conceptBody.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(at(mid))) lo = mid;
      else hi = mid - 1;
    }
    return at(lo);
  };

  const attempt = best(0, true) ?? best(0, false);
  if (attempt) return { text: attempt, shortened: true };
  for (let from = 1; from < p.convo.length; from++) {
    const t = best(from, false);
    if (t) return { text: t, shortened: true };
  }
  // Last resort: cut the message itself.
  let t = composeDiscuss(p, { bodyChars: 0, convoFrom: Math.max(p.convo.length - 1, 0), others: false });
  while (t.length > 200 && !fits(t)) t = t.slice(0, Math.floor(t.length * 0.9));
  return { text: t, shortened: true };
}
