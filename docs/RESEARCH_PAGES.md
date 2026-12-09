# Genome and Market pages

Two reference pages beside the concept review. Neither is part of blind review.

## Genome (`/genome`)

What the Television Genome Project is learning, one note per researcher per day: a short summary of the day's most useful findings, the formats studied, the full insights note (collapsed), and links to the Drive documents. Searchable, and filterable by researcher. Authorship is shown.

Publish with `POST /api/genome` and the publish token:

```json
{
  "publisher": "genome-claude",
  "notes": [{
    "id": "claude-2026-12-09",
    "date": "2026-12-09",
    "author": "claude",
    "branch": "Business and entrepreneurial formats",
    "title": "Business and entrepreneurial formats",
    "summary_md": "- **Finding one.** One or two sentences.\n- ...",
    "body_md": "## Principles\n...the full Genome Insights note...",
    "formats": ["Shark Tank", "Undercover Boss"],
    "links": [{ "title": "Genome Insights (Drive)", "url": "https://docs.google.com/..." }]
  }]
}
```

Keyed on `id` (convention `<author>-YYYY-MM-DD`, with `-2` etc. for a second note that day). Re-sending is harmless. `GET /api/genome` (signed in, or the feedback token) returns every note.

## Market (`/market`)

Recent series orders, sales and set-ups reported in the trades: headline, link, publication, buyer, kind of deal, and a one or two sentence summary. Unscripted stories by default; filters for kind of deal, period and source. Stories open at their source; the Review Room never stores article text.

Publish with `POST /api/market` and the publish token:

```json
{
  "publisher": "market-scan",
  "items": [{
    "url": "https://…",
    "source": "Variety",
    "title": "Headline as published",
    "date": "2026-12-09",
    "summary": "One or two sentences in our own words.",
    "buyer": "Netflix",
    "kind": "order",
    "unscripted": true
  }]
}
```

`kind` is one of `order`, `sale`, `development`, `renewal`, `cancellation`, `other`. Keyed on the article URL, so a story is never listed twice. `GET /api/market?days=30&unscripted=1` (signed in, or the feedback token) lets the AI partners check new concepts against what has just sold.

The Hollywood Reporter and Variety block automated access and route bots to a paid licensing service (TollBit), so the Review Room does not poll or scrape them.
