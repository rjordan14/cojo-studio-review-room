import "server-only";
import { q } from "@/lib/db";

// ---------- Television Genome notes ----------

export type GenomeNote = {
  id: string;
  note_date: string;
  author: string;
  branch: string;
  title: string;
  summary_md: string;
  body_md: string;
  formats: string[];
  links: { title: string; url: string }[];
  updated_at: string;
};

export async function genomeNotes(f: { q?: string; author?: string } = {}): Promise<GenomeNote[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.q?.trim()) {
    params.push(`%${f.q.trim()}%`);
    where.push(`(title ILIKE $${params.length} OR branch ILIKE $${params.length} OR summary_md ILIKE $${params.length} OR body_md ILIKE $${params.length} OR formats::text ILIKE $${params.length})`);
  }
  if (f.author === "claude" || f.author === "chatgpt") {
    params.push(f.author);
    where.push(`author = $${params.length}`);
  }
  return q<GenomeNote>(
    `SELECT id, to_char(note_date,'YYYY-MM-DD') AS note_date, author, branch, title, summary_md, body_md, formats, links, updated_at
       FROM genome_notes ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY note_date DESC, author LIMIT 200`,
    params,
  );
}

// ---------- Market news ----------

export const MARKET_KINDS = [
  { key: "order", label: "Series order" },
  { key: "sale", label: "Sold / set up" },
  { key: "development", label: "In development" },
  { key: "renewal", label: "Renewed" },
  { key: "cancellation", label: "Cancelled" },
  { key: "other", label: "Other" },
] as const;
export const MARKET_KIND_KEYS = MARKET_KINDS.map((k) => k.key) as string[];

export type MarketItem = {
  id: string;
  url: string;
  source: string;
  title: string;
  published_on: string;
  summary: string;
  buyer: string;
  kind: string;
  unscripted: boolean;
};

export type MarketFilters = { q?: string; kind?: string; unscripted?: boolean; source?: string; days?: number };

export async function marketItems(f: MarketFilters = {}): Promise<MarketItem[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  const p = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  if (f.q?.trim()) {
    const t = p(`%${f.q.trim()}%`);
    where.push(`(title ILIKE ${t} OR summary ILIKE ${t} OR buyer ILIKE ${t})`);
  }
  if (f.kind && MARKET_KIND_KEYS.includes(f.kind)) where.push(`kind = ${p(f.kind)}`);
  if (f.unscripted) where.push(`unscripted`);
  if (f.source) where.push(`source = ${p(f.source)}`);
  if (f.days && f.days > 0) where.push(`published_on >= current_date - ${p(Math.min(f.days, 3650))}::int`);
  return q<MarketItem>(
    `SELECT id::text, url, source, title, to_char(published_on,'YYYY-MM-DD') AS published_on, summary, buyer, kind, unscripted
       FROM market_items ${where.length ? "WHERE " + where.join(" AND ") : ""}
      ORDER BY published_on DESC, id DESC LIMIT 500`,
    params,
  );
}

export async function marketSources(): Promise<string[]> {
  const r = await q<{ source: string }>(`SELECT DISTINCT source FROM market_items ORDER BY source`);
  return r.map((x) => x.source);
}
