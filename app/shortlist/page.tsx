import Shell from "@/components/Shell";
import ConceptRow from "@/components/ConceptRow";
import { requireReviewer } from "@/lib/session";
import { shortlist, SHORTLISTS } from "@/lib/concepts";

export const dynamic = "force-dynamic";

export default async function ShortlistPage() {
  const me = await requireReviewer();
  const lists = await Promise.all(SHORTLISTS.map(async (s) => ({ ...s, rows: await shortlist(me, s.key) })));
  return (
    <Shell me={me} active="shortlist">
      <p className="eyebrow">Built from your reactions</p>
      <h1 className="page">Love It / Shortlist</h1>
      <p className="sub" style={{ marginBottom: 30 }}>
        These views update as you react and score. Scores sort ideas here, but nothing changes the slate tracker or moves into development. Those decisions stay with you and Todd.
      </p>
      <div className="lists">
        {lists.map((l) => (
          <section key={l.key}>
            <div className="daygroup">
              <h3>{l.title}</h3>
              <span>{l.rows.length} · {l.blurb}</span>
            </div>
            {l.rows.length === 0 ? <p className="empty">Nothing here yet.</p> : l.rows.map((c) => <ConceptRow key={c.public_id} c={c} me={me} />)}
          </section>
        ))}
      </div>
    </Shell>
  );
}
