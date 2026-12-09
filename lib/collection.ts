import "server-only";
import { q } from "@/lib/db";

// The anonymous daily collection: every concept published for one day, from
// both AI partners, with duplicates removed. The original concepts are never
// changed; deduplication only decides what goes into the collection.
//
// `author` is kept here so the server can tell whether both batches have
// arrived. It is never written into an email or shown to a reviewer.

export type CollectionConcept = {
  id: string;
  public_id: string;
  concept_date: string;
  author: "claude" | "chatgpt";
  title: string;
  category: string;
  logline: string;
  body_md: string;
  bold_swing: boolean;
  ip_backed: boolean;
  completeness: string;
  created_at: string;
};

export type DailyCollection = {
  date: string;
  concepts: CollectionConcept[]; // deduplicated, in neutral (public id) order
  duplicates: { kept: string; dropped: string; reason: string }[]; // internal ids
  authors: string[]; // which batches are present (server-side only)
  complete: boolean; // both batches present
};

export const AUTHORS = ["claude", "chatgpt"] as const;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

export async function dailyCollection(date: string): Promise<DailyCollection> {
  const rows = await q<CollectionConcept>(
    `SELECT id, public_id, to_char(concept_date,'YYYY-MM-DD') AS concept_date, author, title, category, logline,
            body_md, bold_swing, ip_backed, completeness, created_at
       FROM concepts WHERE concept_date = $1
      ORDER BY created_at, id`,
    [date],
  );
  // Keep the first-published copy of any concept that appears twice: same
  // title (ignoring case and punctuation) or the same full text, whichever AI
  // it came from. Publishing already prevents same-author repeats; this also
  // catches a batch imported under two different authors or ids.
  const byTitle = new Map<string, CollectionConcept>();
  const byBody = new Map<string, CollectionConcept>();
  const kept: CollectionConcept[] = [];
  const duplicates: DailyCollection["duplicates"] = [];
  for (const c of rows) {
    const t = norm(c.title);
    const b = norm(c.body_md);
    const hit = (t && byTitle.get(t)) || (b && byBody.get(b));
    if (hit) {
      duplicates.push({ kept: hit.id, dropped: c.id, reason: byTitle.get(t) === hit ? "same title" : "same text" });
      continue;
    }
    if (t) byTitle.set(t, c);
    if (b) byBody.set(b, c);
    kept.push(c);
  }
  kept.sort((a, b) => a.public_id.localeCompare(b.public_id));
  const authors = AUTHORS.filter((a) => rows.some((r) => r.author === a));
  return { date, concepts: kept, duplicates, authors, complete: authors.length === AUTHORS.length };
}
