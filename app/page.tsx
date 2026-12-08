import Shell from "@/components/Shell";
import DayView from "@/components/DayView";
import { requireReviewer } from "@/lib/session";
import { todayCT } from "@/lib/concepts";

export const dynamic = "force-dynamic";

export default async function TodayPage() {
  const me = await requireReviewer();
  return (
    <Shell me={me} active="today">
      <DayView me={me} date={todayCT()} />
    </Shell>
  );
}
