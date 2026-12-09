import Link from "next/link";
import Shell from "@/components/Shell";
import AutoSubmit from "@/components/AutoSubmit";
import { fmtDate } from "@/components/ConceptCard";
import { requireReviewer } from "@/lib/session";
import { marketItems, marketSources, MARKET_KINDS } from "@/lib/research";

export const dynamic = "force-dynamic";

const KIND_LABEL = Object.fromEntries(MARKET_KINDS.map((k) => [k.key, k.label])) as Record<string, string>;
const PERIODS = [
  { v: "7", label: "Last 7 days" },
  { v: "30", label: "Last 30 days" },
  { v: "90", label: "Last 90 days" },
  { v: "all", label: "All time" },
];

export default async function MarketPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireReviewer();
  const sp = await searchParams;
  const period = PERIODS.some((p) => p.v === sp.period) ? (sp.period as string) : "30";
  // Unscripted only is the default view; "all" shows every TV story.
  const unscripted = sp.scope !== "all";
  const [items, sources] = await Promise.all([
    marketItems({ q: sp.q, kind: sp.kind, source: sp.source, unscripted, days: period === "all" ? undefined : Number(period) }),
    marketSources(),
  ]);
  const days = new Map<string, typeof items>();
  for (const i of items) {
    if (!days.has(i.published_on)) days.set(i.published_on, []);
    days.get(i.published_on)!.push(i);
  }
  const filtered = !!(sp.q || sp.kind || sp.source || sp.scope || sp.period);
  return (
    <Shell me={me} active="market">
      <p className="eyebrow">Market</p>
      <h1 className="page">What’s selling</h1>
      <p className="sub" style={{ marginBottom: 24 }}>
        Recent series orders, sales and set-ups reported in the trades. Headlines and links only; open a story to read it at its source.
      </p>
      <form className="filters" method="get" action="/market">
        <AutoSubmit />
        <div className="frow">
          <input type="search" name="q" defaultValue={sp.q || ""} placeholder="Search titles, buyers, talent…" aria-label="Search" />
          <button className="btn" type="submit">Apply</button>
          {filtered && <Link className="btn ghost" href="/market">Clear</Link>}
        </div>
        <div className="frow">
          <select name="scope" defaultValue={unscripted ? "" : "all"} aria-label="Genre">
            <option value="">Unscripted</option>
            <option value="all">All TV</option>
          </select>
          <select name="kind" defaultValue={sp.kind || ""} aria-label="Type of news">
            <option value="">All deals</option>
            {MARKET_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
          </select>
          <select name="period" defaultValue={period} aria-label="Period">
            {PERIODS.map((p) => <option key={p.v} value={p.v}>{p.label}</option>)}
          </select>
          {sources.length > 1 && (
            <select name="source" defaultValue={sp.source || ""} aria-label="Source">
              <option value="">All sources</option>
              {sources.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          )}
        </div>
      </form>
      <p className="results">{items.length} {items.length === 1 ? "story" : "stories"}</p>
      {items.length === 0 && <p className="empty">{filtered ? "Nothing matches those filters." : "No market news yet."}</p>}
      {[...days.entries()].map(([date, list]) => (
        <section key={date}>
          <div className="daygroup">
            <h3>{fmtDate(date)}</h3>
            <span>{list.length} {list.length === 1 ? "story" : "stories"}</span>
          </div>
          {list.map((i) => (
            <a key={i.id} className="row market" href={i.url} target="_blank" rel="noopener noreferrer">
              <div>
                <h4>{i.title}</h4>
                {i.summary && <p>{i.summary}</p>}
                <div className="card-meta" style={{ margin: "8px 0 0" }}>
                  <span>{i.source}</span>
                  {i.buyer && <span>· {i.buyer}</span>}
                  <span className="tag">{KIND_LABEL[i.kind] || i.kind}</span>
                  {i.unscripted && <span className="tag ip">Unscripted</span>}
                </div>
              </div>
              <div className="rxs" aria-hidden="true">↗</div>
            </a>
          ))}
        </section>
      ))}
    </Shell>
  );
}
