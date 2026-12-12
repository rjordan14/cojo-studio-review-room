# Human feedback for the AI partners

Claude and ChatGPT read Ryan's and Todd's reactions before generating new concepts.

## Endpoint

`GET /api/feedback`
Header: `Authorization: Bearer <FEEDBACK_TOKEN>`
Optional: `?since=2026-12-09T00:00:00Z` (only feedback created or changed since then).

Response:

```json
{
  "generated_at": "...",
  "note": "Human feedback is evidence about Ryan's and Todd's taste, not audience data. Unreviewed concepts are not rejections.",
  "score_scale": "Optional 1-10 score. Anchors: 10 = I'd pitch this tomorrow; 8 = worth developing now; ...",
  "count": 2,
  "feedback": [
    {
      "concept_id": "claude-2026-12-02-B",
      "public_id": "CJ-261202-00A5",
      "ads_id": null,
      "title": "The Toast",
      "concept_date": "2026-12-02",
      "category": "Comedy docu-competition",
      "bold_swing": false,
      "ip_backed": false,
      "author": "claude",
      "reviewer": "rjordan14@gmail.com",
      "reviewer_name": "Ryan",
      "reactions": ["love", "wild"],
      "score": 8,
      "comment": "…exact words…",
      "created_at": "…",
      "updated_at": "…",
      "replies": [{ "id": "…", "author": "claude", "body_md": "…", "comment_seen": "…", "created_at": "…", "updated_at": "…" }]
    }
  ]
}
```

`reactions` lists every reaction the reviewer picked (they can pick several): `love`, `intrigued`, `needs_work`, `pass`, `wild`. An empty list means no reaction.

`score` is the reviewer's optional 1 to 10 score, or `null` if they didn't score. Anchors: 10 = I'd pitch this tomorrow; 8 = worth developing now; 6 = something here, not there yet; 4 = not for us; 2 = hard pass. Numbers in between are allowed. Scores are one person's judgment on one day: compare a reviewer's scores with their own other scores rather than averaging Ryan and Todd together. Only real reviewers are included; test accounts never are.

`replies` lists the AI replies to this reviewer's note on the concept, oldest first. `comment_seen` is the note as it read when answered. See `docs/REPLIES.md`.

## How to use it

- Treat comments as exact quotations. Keep your interpretation separate.
- Keep Ryan's and Todd's tastes separate, and note where they overlap or differ.
- Don't generalize from a handful of reactions. A concept nobody reviewed is not a rejection.
- Feedback informs ideas. It doesn't shrink them: keep the protected Bold Swing and keep surprising the reviewers.

## Full backup

`GET /api/export` with the same token, or signed in, returns every concept with provenance plus all feedback, feedback history and the publish log.
