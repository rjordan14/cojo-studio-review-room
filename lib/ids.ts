import { createHash } from "node:crypto";

// Neutral reviewer-facing ID. Derived only from the internal id and date, so
// it never changes and does not reveal which AI partner wrote the concept.
export function publicId(id: string, date: string): string {
  const h = createHash("sha1").update(id).digest("hex").slice(0, 4).toUpperCase();
  return `CJ-${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}-${h}`;
}
