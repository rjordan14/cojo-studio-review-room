import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/Shell";
import ConceptCard, { fmtDate } from "@/components/ConceptCard";
import { requireReviewer } from "@/lib/session";
import { conceptByPublicId } from "@/lib/concepts";

export const dynamic = "force-dynamic";

export default async function ConceptPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireReviewer();
  const { id } = await params;
  const c = await conceptByPublicId(me, id);
  if (!c) notFound();
  return (
    <Shell me={me} active="vault">
      <p className="eyebrow">
        <Link href={`/day/${c.concept_date}#${c.public_id}`}>← {fmtDate(c.concept_date)}</Link>
      </p>
      <div className="cards" style={{ marginTop: 14 }}>
        <ConceptCard c={c} me={me} open showDate />
      </div>
    </Shell>
  );
}
