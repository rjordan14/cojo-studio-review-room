// The optional 1 to 10 score. Shared by the browser and the server.
// The labelled points anchor the scale so both reviewers use it the same way;
// any number in between is fine.
export const SCORE_ANCHORS: Record<number, string> = {
  10: "I'd pitch this tomorrow",
  8: "Worth developing now",
  6: "Something here, not there yet",
  4: "Not for us",
  2: "Hard pass",
};

export const SCORE_SCALE_NOTE =
  "Optional 1-10 score. Anchors: 10 = I'd pitch this tomorrow; 8 = worth developing now; 6 = something here, not there yet; 4 = not for us; 2 = hard pass. Numbers in between are allowed. null = not scored.";

// What a number means: its anchor, or the two anchors it sits between.
export function scoreMeaning(n: number): string {
  if (SCORE_ANCHORS[n]) return SCORE_ANCHORS[n];
  if (n <= 1) return "Hard pass";
  const lo = SCORE_ANCHORS[n - 1], hi = SCORE_ANCHORS[n + 1];
  return lo && hi ? `Between “${lo}” and “${hi}”` : "";
}
