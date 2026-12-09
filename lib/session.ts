import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { findReviewer, type Reviewer } from "@/lib/reviewers";

// Every page calls this first. Unauthenticated or unauthorized visitors are
// sent to the sign-in page and never receive concept data.
export async function requireReviewer(): Promise<Reviewer> {
  const session = await auth();
  const r = findReviewer(session?.user?.email);
  if (!r) redirect("/signin");
  return r;
}

export async function currentReviewer(): Promise<Reviewer | undefined> {
  const session = await auth();
  return findReviewer(session?.user?.email);
}

// Bearer-token check for machine endpoints (publishing, AI feedback export,
// the scheduled daily email).
export function bearerOk(req: Request, envName: "PUBLISH_TOKEN" | "FEEDBACK_TOKEN" | "CRON_SECRET"): boolean {
  const expected = process.env[envName] || "";
  if (expected.length < 32) return false;
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
