import Link from "next/link";
import ConceptCard, { fmtDate, isReviewed } from "@/components/ConceptCard";
import { adjacentDates, conceptsForDate, latestDate, todayCT } from "@/lib/concepts";
import type { Reviewer } from "@/lib/reviewers";

export default async function DayView({ me, date }: { me: Reviewer; date: string }) {
  const [concepts, adj] = await Promise.all([conceptsForDate(me, date), adjacentDates(date)]);
  const done = concepts.filter((c) => isReviewed(c, me)).length;
  const isToday = date === todayCT();
  const latest = concepts.length === 0 ? await latestDate() : null;
  return (
    <>
      <div className="dayhead">
        <div>
          <p className="eyebrow">{isToday ? "Today's Ideas" : "Briefing"}</p>
          <h1 className="page">{fmtDate(date)}</h1>
          <p className="sub">
            {concepts.length === 0
              ? "No concepts published for this day yet."
              : `${concepts.length} concept${concepts.length === 1 ? "" : "s"}, in no particular order.`}
          </p>
          {concepts.length > 0 && (
            <div className="progress" aria-label="Your review progress">
              <span>
                You’ve reviewed {done} of {concepts.length}
              </span>
              <span className="bar" aria-hidden="true">
                <i style={{ width: `${(100 * done) / concepts.length}%` }} />
              </span>
            </div>
          )}
        </div>
        <nav className="daynav" aria-label="Other days">
          <Link className="pill" href={adj.prev ? `/day/${adj.prev}` : "#"} aria-disabled={!adj.prev}>← Earlier</Link>
          <Link className="pill" href={adj.next ? `/day/${adj.next}` : "#"} aria-disabled={!adj.next}>Later →</Link>
        </nav>
      </div>
      {concepts.length === 0 ? (
        <div className="notice">
          <p style={{ marginTop: 0 }}>
            {isToday
              ? "This morning’s concepts haven’t been published yet. They usually arrive shortly after 7 a.m. Central."
              : "Nothing was published for this date."}
          </p>
          {latest && <Link className="btn" href={`/day/${latest}`}>Go to the latest briefing ({fmtDate(latest, { month: "short", day: "numeric" })})</Link>}
        </div>
      ) : (
        <div className="cards">
          {concepts.map((c) => (
            <ConceptCard key={c.public_id} c={c} me={me} />
          ))}
        </div>
      )}
    </>
  );
}
