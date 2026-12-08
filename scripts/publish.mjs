// Publish concepts to the Review Room through its publishing API.
//
//   REVIEW_ROOM_URL=https://... PUBLISH_TOKEN=... node scripts/publish.mjs <file.json> [publisher] [batch label]
//
// The file is a JSON array of concepts (see docs/PUBLISHING.md). Publishing is
// idempotent: re-running with the same file changes nothing, and feedback is
// never touched.
import { readFileSync } from "node:fs";

const [file, publisher = "manual", label = ""] = process.argv.slice(2);
const base = (process.env.REVIEW_ROOM_URL || "").replace(/\/$/, "");
const token = process.env.PUBLISH_TOKEN;
if (!file || !base || !token) {
  console.error("usage: REVIEW_ROOM_URL=... PUBLISH_TOKEN=... node scripts/publish.mjs <file.json> [publisher] [label]");
  process.exit(2);
}
const concepts = JSON.parse(readFileSync(file, "utf8"));
const totals = { inserted: 0, updated: 0, unchanged: 0, other: [] };
for (let i = 0; i < concepts.length; i += 25) {
  const chunk = concepts.slice(i, i + 25);
  const res = await fetch(`${base}/api/publish`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ publisher, batch_label: label, concepts: chunk }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`HTTP ${res.status}`, JSON.stringify(body).slice(0, 2000));
    process.exit(1);
  }
  totals.inserted += body.inserted;
  totals.updated += body.updated;
  totals.unchanged += body.unchanged;
  for (const r of body.results) if (!["inserted", "updated", "unchanged"].includes(r.status)) totals.other.push(r);
}
console.log(JSON.stringify(totals));
