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
      "comment": "…exact words…",
      "created_at": "…",
      "updated_at": "…"
    }
  ]
}
```

`reactions` lists every reaction the reviewer picked (they can pick several): `love`, `intrigued`, `needs_work`, `pass`, `wild`. An empty list means a comment only. Only real reviewers are included; test accounts never are.

## How to use it

- Treat comments as exact quotations. Keep your interpretation separate.
- Keep Ryan's and Todd's tastes separate, and note where they overlap or differ.
- Don't generalize from a handful of reactions. A concept nobody reviewed is not a rejection.
- Feedback informs ideas. It doesn't shrink them: keep the protected Bold Swing and keep surprising the reviewers.

## Full backup

`GET /api/export` with the same token, or signed in, returns every concept with provenance plus all feedback, feedback history and the publish log.
