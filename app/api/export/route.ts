import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { bearerOk, currentReviewer } from "@/lib/session";

export const dynamic = "force-dynamic";

// Full backup: every concept (with provenance) plus all feedback and its
// history. Available to a signed-in reviewer (downloads as a file) or with
// the FEEDBACK_TOKEN.
export async function GET(req: Request) {
  const me = await currentReviewer();
  if (!me && !bearerOk(req, "FEEDBACK_TOKEN")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [concepts, feedback, history, publishes, replies, followups, voices] = await Promise.all([
    q(`SELECT id, public_id, to_char(concept_date,'YYYY-MM-DD') AS concept_date, author, title, category, logline,
              body_md, sections, bold_swing, ip_backed, ads_id, legacy_id, review_labels, completeness, sources, meta,
              created_at, updated_at FROM concepts ORDER BY concept_date, public_id`),
    q(`SELECT * FROM feedback ORDER BY updated_at`),
    q(`SELECT * FROM feedback_history ORDER BY id`),
    q(`SELECT * FROM publish_log ORDER BY id`),
    q(`SELECT * FROM feedback_replies ORDER BY created_at`),
    q(`SELECT * FROM feedback_followups ORDER BY created_at`),
    // Without the audio, which would make the backup very large.
    q(`SELECT id, concept_id, reviewer, mime, duration_ms, octet_length(audio) AS bytes, transcript, created_at FROM voice_notes ORDER BY created_at`),
  ]);
  const body = JSON.stringify(
    { exported_at: new Date().toISOString(), concepts, feedback, feedback_history: history, feedback_replies: replies, feedback_followups: followups, voice_notes: voices, publish_log: publishes },
    null,
    1,
  );
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="review-room-backup-${day}.json"`,
      "cache-control": "no-store",
    },
  });
}
