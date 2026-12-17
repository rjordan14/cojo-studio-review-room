import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { currentReviewer } from "@/lib/session";

export const dynamic = "force-dynamic";

const MIMES = ["audio/webm", "audio/mp4", "audio/ogg"];
const MAX_BYTES = 4_000_000; // Vercel refuses request bodies over 4.5 MB
const MAX_PER_HOUR = 60;

// POST /api/voice (multipart): the signed-in reviewer saves a recording on a
// concept. Fields: conceptId (public ID), audio (file), durationMs,
// transcript. The written note itself is saved through /api/feedback.
export async function POST(req: Request) {
  const me = await currentReviewer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const conceptId = String(form?.get("conceptId") || "");
  const audio = form?.get("audio");
  if (!/^CJ-\d{6}-[0-9A-F]{4}$/.test(conceptId) || !(audio instanceof File) || audio.size === 0) {
    return NextResponse.json({ error: "invalid input" }, { status: 400 });
  }
  const mime = audio.type.split(";")[0].trim().toLowerCase();
  if (!MIMES.includes(mime)) return NextResponse.json({ error: "unsupported audio type" }, { status: 415 });
  if (audio.size > MAX_BYTES) return NextResponse.json({ error: "recording is too long" }, { status: 413 });
  const duration = Math.round(Number(form?.get("durationMs")));
  const durationMs = Number.isFinite(duration) ? Math.min(Math.max(duration, 0), 3_600_000) : 0;
  const transcript = String(form?.get("transcript") || "").slice(0, 20000);

  const found = await q<{ id: string }>(`SELECT id FROM concepts WHERE public_id = $1`, [conceptId]);
  if (!found.length) return NextResponse.json({ error: "unknown concept" }, { status: 404 });
  const recent = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM voice_notes WHERE reviewer = $1 AND created_at > now() - interval '1 hour'`,
    [me.email],
  );
  if (recent[0].n >= MAX_PER_HOUR) return NextResponse.json({ error: "too many recordings in the last hour" }, { status: 429 });

  const rows = await q<{ id: string; duration_ms: number; created_at: string }>(
    `INSERT INTO voice_notes (concept_id, reviewer, mime, duration_ms, transcript, audio)
     VALUES ($1, $2, $3, $4, $5, decode($6, 'base64')) RETURNING id, duration_ms, created_at`,
    [found[0].id, me.email, mime, durationMs, transcript, Buffer.from(await audio.arrayBuffer()).toString("base64")],
  );
  return NextResponse.json({ ok: true, voice: rows[0] });
}
