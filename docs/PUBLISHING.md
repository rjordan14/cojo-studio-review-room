# Publishing concepts

New concepts reach the Review Room through one authenticated endpoint. Publishing is idempotent and never touches feedback, so it is safe to re-run, and late batches can be added to any day.

## Endpoint

`POST /api/publish`
Header: `Authorization: Bearer <PUBLISH_TOKEN>`
Body:

```json
{
  "publisher": "claude-morning",
  "batch_label": "Daily Discovery - Claude - 2026-12-09",
  "concepts": [
    {
      "id": "claude-2026-12-09-A",
      "date": "2026-12-09",
      "author": "claude",
      "title": "Concept title",
      "category": "Game show",
      "logline": "One sentence.",
      "body_md": "## Concept title\n\n### How it works\n...the complete original concept text...",
      "bold_swing": false,
      "ip_backed": false,
      "sources": [{ "type": "drive", "id": "<Google Doc ID>", "title": "Daily Discovery - Claude - 2026-12-09" }]
    }
  ]
}
```

Rules:

- `id` is the stable internal ID and must never change for the same concept. Conventions: Claude `claude-YYYY-MM-DD-A` to `E`; ChatGPT `D{MMDD}-01` to `05` (for example `D1209-01`). Allowed characters: letters, digits, `.`, `_`, `-`.
- `date` is the original briefing date (Central time).
- `author` is `claude` or `chatgpt`. Reviewers never see it.
- `body_md` is the complete original concept, in Markdown, with nothing summarized away. Raw HTML is shown as text.
- Optional: `sections` (heading → text), `ads_id`, `legacy_id`, `review_labels`, `completeness` (`full` or `summary`).
- Up to 500 concepts per request.

Response: `{ ok, inserted, updated, unchanged, results: [{ id, public_id, status }], email }`.

`email` says what the daily email did after this publish: `sent`, `waiting` (only one batch is in), `nothing_new`, `failed` (with `error`; it will be retried), `disabled` or `skipped` (no new concepts for today). See `docs/EMAIL.md`.

- Re-sending the same concept returns `unchanged`.
- Sending an existing `id` with edited text returns `updated`. Feedback stays attached.
- An existing `id` with a different `date` is refused (`date_conflict`) so a concept can't silently move days.
- Duplicate safety net: if the same author already has a concept with the same title (ignoring case and punctuation) on the same day under a different `id`, the publish updates that existing concept instead of creating a second one.

The neutral reviewer-facing ID is `CJ-YYMMDD-XXXX`, derived from `id` and `date`.

## Command-line helper

```
REVIEW_ROOM_URL=https://<app> PUBLISH_TOKEN=... node scripts/publish.mjs concepts.json claude-morning "label"
```

## Day links

Each day has a stable page: `https://<app>/day/YYYY-MM-DD`. The daily email (sent by the Review Room itself, see `docs/EMAIL.md`) links there. Opening it requires sign-in.

## Who publishes

See `docs/OPERATIONS.md` → Daily workflow.
