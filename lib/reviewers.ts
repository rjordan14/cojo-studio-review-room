// Authorized reviewers come from the REVIEWERS environment variable:
//   REVIEWERS="rjordan14@gmail.com:Ryan,todd@tektonikmedia.com:Todd"
// Test reviewers exist only while E2E_TEST_SECRET is set (see auth.ts).

export type Reviewer = { email: string; name: string; test?: boolean };

const DEFAULT = "rjordan14@gmail.com:Ryan,todd@tektonikmedia.com:Todd";
export const TEST_REVIEWERS: Reviewer[] = [
  { email: "test-a@review-room.invalid", name: "Test A", test: true },
  { email: "test-b@review-room.invalid", name: "Test B", test: true },
];

export function testLoginEnabled(): boolean {
  return (process.env.E2E_TEST_SECRET || "").length >= 24;
}

export function reviewers(): Reviewer[] {
  const list = (process.env.REVIEWERS || DEFAULT)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [email, name] = p.split(":");
      return { email: email.trim().toLowerCase(), name: (name || email).trim() };
    });
  return testLoginEnabled() ? [...list, ...TEST_REVIEWERS] : list;
}

export function findReviewer(email?: string | null): Reviewer | undefined {
  if (!email) return undefined;
  const e = email.toLowerCase();
  return reviewers().find((r) => r.email === e);
}

// The people whose feedback a reviewer sees as "the other reviewer".
// Real reviewers see each other; test reviewers see each other.
export function peersOf(me: Reviewer): Reviewer[] {
  return reviewers().filter((r) => r.email !== me.email && !!r.test === !!me.test);
}

export function nameOf(email: string): string {
  return findReviewer(email)?.name || email.split("@")[0];
}
