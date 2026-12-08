import { notFound } from "next/navigation";
import Shell from "@/components/Shell";
import DayView from "@/components/DayView";
import { requireReviewer } from "@/lib/session";
import { todayCT } from "@/lib/concepts";

export const dynamic = "force-dynamic";

export default async function DayPage({ params }: { params: Promise<{ date: string }> }) {
  const me = await requireReviewer();
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) notFound();
  return (
    <Shell me={me} active={date === todayCT() ? "today" : "vault"}>
      <DayView me={me} date={date} />
    </Shell>
  );
}
