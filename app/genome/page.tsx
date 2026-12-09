import Link from "next/link";
import Shell from "@/components/Shell";
import AutoSubmit from "@/components/AutoSubmit";
import { fmtDate } from "@/components/ConceptCard";
import { requireReviewer } from "@/lib/session";
import { genomeNotes } from "@/lib/research";
import { renderNotes } from "@/lib/markdown";

export const dynamic = "force-dynamic";

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const AUTHOR = { claude: "Claude", chatgpt: "ChatGPT" } as Record<string, string>;

export default async function GenomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireReviewer();
  const sp = await searchParams;
  const notes = await genomeNotes({ q: sp.q, author: sp.author });
  const branches = new Set(notes.map((n) => n.branch).filter(Boolean));
  const formats = notes.reduce((a, n) => a + n.formats.length, 0);
  const days = new Map<string, typeof notes>();
  for (const n of notes) {
    if (!days.has(n.note_date)) days.set(n.note_date, []);
    days.get(n.note_date)!.push(n);
  }
  return (
    <Shell me={me} active="genome">
      <p className="eyebrow">Television Genome Project</p>
      <h1 className="page">What we’re learning</h1>
      <p className="sub" style={{ marginBottom: 24 }}>
        Daily research into what makes unscripted television work, across decades, countries and genres.
        {notes.length > 0 && ` ${plural(notes.length, "note")} · ${plural(branches.size, "branch", "branches")} · ${plural(formats, "format")} studied.`}
      </p>
      <form className="filters" method="get" action="/genome">
        <AutoSubmit />
        <div className="frow">
          <input type="search" name="q" defaultValue={sp.q || ""} placeholder="Search shows, principles, branches…" aria-label="Search" />
          <select name="author" defaultValue={sp.author || ""} aria-label="Researcher">
            <option value="">Both researchers</option>
            <option value="claude">Claude</option>
            <option value="chatgpt">ChatGPT</option>
          </select>
          <button className="btn" type="submit">Apply</button>
          {(sp.q || sp.author) && <Link className="btn ghost" href="/genome">Clear</Link>}
        </div>
      </form>
      {notes.length === 0 && (
        <p className="empty">{sp.q || sp.author ? "Nothing matches that search." : "No research notes yet. They appear here after each afternoon research run."}</p>
      )}
      {[...days.entries()].map(([date, list]) => (
        <section key={date}>
          <div className="daygroup">
            <h3>{fmtDate(date)}</h3>
            <span>{list.map((n) => n.branch).filter(Boolean).join(" · ")}</span>
          </div>
          <div className="cards">
            {list.map((n) => (
              <article className="card" key={n.id} id={n.id}>
                <div className="card-meta">
                  <span className="tag">{AUTHOR[n.author] || n.author}</span>
                  {n.branch && <span>{n.branch}</span>}
                </div>
                <h2 style={{ marginTop: 0 }}>{n.title}</h2>
                {n.summary_md && <div className="prose notes" dangerouslySetInnerHTML={{ __html: renderNotes(n.summary_md) }} />}
                {n.formats.length > 0 && (
                  <div className="card-meta" style={{ marginTop: 12 }}>
                    <span>Formats studied:</span>
                    {n.formats.map((f) => <span key={f} className="tag">{f}</span>)}
                  </div>
                )}
                {n.body_md && (
                  <details className="body">
                    <summary>Read the full note</summary>
                    <div className="prose notes" dangerouslySetInnerHTML={{ __html: renderNotes(n.body_md) }} />
                  </details>
                )}
                {n.links.length > 0 && (
                  <p className="category" style={{ marginTop: 14, marginBottom: 0 }}>
                    {n.links.map((l, i) => (
                      <span key={l.url}>
                        {i > 0 && " · "}
                        <a href={l.url} target="_blank" rel="noopener noreferrer">{l.title}</a>
                      </span>
                    ))}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </Shell>
  );
}
