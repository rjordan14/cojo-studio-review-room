import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { peersOf } from "@/lib/reviewers";
import { currentReviewer } from "@/lib/session";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Ctx = { params: Promise<{ id: string }> };

// GET: play a recording. Only the reviewers can, and only their own or the
// other reviewer's. Safari needs byte ranges to play audio at all.
export async function GET(req: Request, { params }: Ctx) {
  const me = await currentReviewer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const rows = await q<{ mime: string; audio: string }>(
    `SELECT mime, encode(audio, 'base64') AS audio FROM voice_notes WHERE id = $1 AND reviewer = ANY($2)`,
    [id, [me.email, ...peersOf(me).map((p) => p.email)]],
  );
  if (!rows.length) return NextResponse.json({ error: "not found" }, { status: 404 });
  const data = new Uint8Array(Buffer.from(rows[0].audio, "base64"));
  const headers: Record<string, string> = {
    "content-type": rows[0].mime,
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(data.length - Number(m[2]), 0);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
    if (start > end) return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${data.length}` } });
    return new NextResponse(data.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${data.length}` },
    });
  }
  return new NextResponse(data, { headers });
}

// DELETE: remove your own recording. The written note is not touched.
export async function DELETE(_req: Request, { params }: Ctx) {
  const me = await currentReviewer();
  if (!me) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const gone = await q(`DELETE FROM voice_notes WHERE id = $1 AND reviewer = $2 RETURNING id`, [id, me.email]);
  if (!gone.length) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
