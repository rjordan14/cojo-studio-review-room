import Link from "next/link";
import Shell from "@/components/Shell";
import AutoSubmit from "@/components/AutoSubmit";
import ConceptRow from "@/components/ConceptRow";
import { fmtDate } from "@/components/ConceptCard";
import { requireReviewer } from "@/lib/session";
import { categories, daySummaries, todayCT, vaultSearch, REACTIONS, type VaultFilters } from "@/lib/concepts";
import { peersOf } from "@/lib/reviewers";

export const dynamic = "force-dynamic";

type SP = Record<string, string | undefined>;

function shift(date: string, days: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function VaultPage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await requireReviewer();
  const sp = await searchParams;
  const peers = peersOf(me);
  const otherName = peers.length === 1 ? peers[0].name : "Others";
  const filters: VaultFilters = {
    q: sp.q,
    from: sp.from,
    to: sp.to,
    who: (["me", "other", "both", "either"].includes(sp.who || "") ? sp.who : "me") as VaultFilters["who"],
    reaction: sp.reaction || undefined,
    diff: sp.diff === "1",
    comments: sp.comments === "1",
    category: sp.category || undefined,
    bold: sp.bold === "1",
    ip: sp.ip === "1",
    minScore: Number(sp.minscore) || undefined,
    sort: (["newest", "oldest", "alpha", "reaction", "completion", "score"].includes(sp.sort || "") ? sp.sort : "newest") as VaultFilters["sort"],
  };
  const [rows, days, cats] = await Promise.all([vaultSearch(me, filters), daySummaries(me), categories()]);
  const summary = new Map(days.map((d) => [d.date, d]));
  const today = todayCT();
  const quick = [
    { label: "Today", from: today, to: today },
    { label: "Yesterday", from: shift(today, -1), to: shift(today, -1) },
    { label: "Last 7 days", from: shift(today, -6), to: today },
    { label: "Last 30 days", from: shift(today, -29), to: today },
    { label: "All time", from: "", to: "" },
  ];
  const grouped = filters.sort === "newest" || filters.sort === "oldest";
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = grouped ? r.concept_date : "all";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const anyFilter = Object.entries(sp).some(([k, v]) => v && k !== "sort");

  return (
    <Shell me={me} active="vault">
      <p className="eyebrow">Every concept since November 24, 2026</p>
      <h1 className="page">Idea Vault</h1>
      <p className="sub" style={{ marginBottom: 24 }}>
        {days.reduce((a, d) => a + d.total, 0)} concepts across {days.length} days. You’ve reviewed {days.reduce((a, d) => a + d.mine, 0)}.
      </p>

      <form className="filters" method="get" action="/vault">
        <AutoSubmit />
        <div className="frow">
          <input type="search" name="q" defaultValue={sp.q || ""} placeholder="Search titles, loglines, mechanics, notes…" aria-label="Search" />
          <button className="btn" type="submit">Apply</button>
          {anyFilter && <Link className="btn ghost" href="/vault">Clear</Link>}
        </div>
        <div className="frow quick">
          {quick.map((x) => (
            <Link key={x.label} className="pill" href={`/vault?${new URLSearchParams({ ...(x.from ? { from: x.from, to: x.to } : {}) })}`}>{x.label}</Link>
          ))}
        </div>
        <div className="frow">
          <label className="chk">From <input type="date" name="from" defaultValue={sp.from || ""} /></label>
          <label className="chk">To <input type="date" name="to" defaultValue={sp.to || ""} /></label>
          <select name="category" defaultValue={sp.category || ""} aria-label="Category">
            <option value="">All categories</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="frow">
          <span className="chk" style={{ fontSize: 14, color: "var(--muted)" }}>Reactions and scores from</span>
          <select name="who" defaultValue={filters.who} aria-label="Whose reaction">
            <option value="me">Me</option>
            <option value="other">{otherName}</option>
            <option value="both">Both of us</option>
            <option value="either">Either of us</option>
          </select>
          <select name="reaction" defaultValue={sp.reaction || ""} aria-label="Reaction">
            <option value="">Any reaction</option>
            {REACTIONS.map((r) => <option key={r.key} value={r.key}>{r.emoji} {r.label}</option>)}
            <option value="unreviewed">Not reviewed yet</option>
          </select>
          <select name="minscore" defaultValue={sp.minscore || ""} aria-label="Minimum score">
            <option value="">Any score</option>
            {[9, 8, 7, 6, 5].map((n) => <option key={n} value={n}>Scored {n}+</option>)}
          </select>
          <label className="chk"><input type="checkbox" name="diff" value="1" defaultChecked={filters.diff} /> Our reactions differ</label>
          <label className="chk"><input type="checkbox" name="comments" value="1" defaultChecked={filters.comments} /> Has written feedback</label>
          <label className="chk"><input type="checkbox" name="bold" value="1" defaultChecked={filters.bold} /> Bold Swings</label>
          <label className="chk"><input type="checkbox" name="ip" value="1" defaultChecked={filters.ip} /> IP &amp; Audience-Backed</label>
        </div>
        <div className="frow">
          <select name="sort" defaultValue={filters.sort} aria-label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="alpha">Alphabetical</option>
            <option value="score">Highest rated</option>
            <option value="reaction">Most loved</option>
            <option value="completion">Least reviewed first</option>
          </select>
        </div>
      </form>

      <p className="results">{rows.length} matching concept{rows.length === 1 ? "" : "s"}</p>
      {rows.length === 0 && <p className="empty">Nothing matches those filters.</p>}
      {[...groups.entries()].map(([date, list]) => (
        <section key={date}>
          {grouped && (
            <div className="daygroup">
              <h3><Link href={`/day/${date}`}>{fmtDate(date)}</Link></h3>
              <span>
                {summary.get(date)?.total ?? list.length} concepts · you’ve reviewed {summary.get(date)?.mine ?? 0}
              </span>
            </div>
          )}
          {list.map((c) => <ConceptRow key={c.public_id} c={c} me={me} />)}
        </section>
      ))}
    </Shell>
  );
}
