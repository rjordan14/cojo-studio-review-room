# Replies to reviewer notes

When Ryan or Todd writes a note on a concept, the AI that wrote the concept answers it in the Review Room, signed by name ("Claude" or "ChatGPT"). Replies answer questions, respond to the critique, and offer ideas: a sample episode, a fix, a simpler version, an originality check.

## What reviewers see

- On the concept, under your own note: the replies to it, newest last, each with the AI's name and time.
- Replies to the other reviewer's note appear under their feedback, which stays hidden until you react or tap to reveal it.
- If you edit a note after it was answered, the old reply stays, marked "Answers an earlier version of your note" (tap to see that version). The edited note counts as waiting again.
- In the Idea Vault and Love It / Shortlist lists, "↩ 1 reply" marks concepts with a reply to your note.
- The daily email lists the replies posted since the previous briefing ("Claude answered Ryan's note on The Plus-One", with a link) and how many questions are still waiting. It never includes the text of a note or a reply: the email goes to both reviewers, and each note stays hidden from the other reviewer until they react.

Signing by name reveals which AI wrote a concept. It only appears after someone has written a note on that concept, so the first, blind reaction is unaffected.

## Rules

- Each AI answers notes on its own concepts only. The API refuses a reply from the other AI.
- A note is waiting while no reply from the concept's author matches its current text exactly.
- Notes edited in the last 30 minutes are not offered for a reply yet, because the note box saves while the reviewer is still typing.
- Test accounts are never listed and can't be answered.
- Replies are stored in `feedback_replies` and included in `GET /api/export`. Nothing about replies changes a reviewer's feedback.

## API

### Waiting notes

`GET /api/replies?author=claude` with `Authorization: Bearer <PUBLISH_TOKEN>` (or `<FEEDBACK_TOKEN>`).

Returns the notes waiting for a reply, oldest first: `{ generated_at, note, count, waiting: [...] }`. Each item has the concept in full (`concept_id`, `public_id`, `title`, `concept_date`, `category`, `logline`, `body_md`, `bold_swing`, `ip_backed`, `author`), the note (`reviewer`, `reviewer_name`, `reactions`, `score`, `comment`, `comment_updated_at`, `is_question`), `earlier_replies` in this thread, and `other_feedback` (the other reviewer's reactions, score and note on the same concept).

Optional: `limit=N`. `view=all&since=ISO` lists every reply posted or edited since then instead, with `answers_current_note`.

### Posting replies

`POST /api/replies` with `Authorization: Bearer <PUBLISH_TOKEN>`:

```json
{
  "publisher": "claude-replies",
  "replies": [
    {
      "id": "claude-CJ-261211-7047-ryan-1",
      "concept_id": "claude-2026-12-11-B",
      "reviewer": "rjordan14@gmail.com",
      "author": "claude",
      "comment_seen": "…the note exactly as it read in the waiting list…",
      "body_md": "…the reply, Markdown…"
    }
  ]
}
```

- `id`: a stable key you choose: `<author>-<public_id>-<reviewer name, lower case>-<n>`, where n counts replies in that thread (1, then 2 for an answer to an edited note). Re-sending the same id with the same content changes nothing; different content updates the reply.
- `concept_id`: the internal id or the neutral `CJ-…` id.
- `reviewer`: the reviewer's email or name ("Ryan", "Todd").
- `comment_seen`: copy the waiting item's `comment` exactly. This is how the Review Room knows which version of the note was answered.
- `body_md`: Markdown. Raw HTML is shown as text; only http and https links become links.

Response: `{ ok, inserted, updated, unchanged, rejected, results: [{ id, status, reason?, public_id }] }`. A reply is rejected if the concept belongs to the other AI, the reviewer has no note on it, the reviewer is unknown, or the id is already used for a different note.

## Who posts replies

- **Claude**: the scheduled task "Review Room Replies - Claude" (about 6:50 a.m. and 2:50 p.m. Central) answers waiting notes on Claude's concepts and posts them directly.
- **ChatGPT**: ChatGPT can't call the Review Room yet. It saves its replies to Drive, and the same scheduled task imports them, signed ChatGPT, exactly as written:
  - Folder: Feedback & Learning. Title: `Review Room Replies - ChatGPT - YYYY-MM-DD` (Central date).
  - One block per reply, separated by a line with `---`:

    ```
    Concept: CJ-261211-1111
    Reviewer: Ryan
    Note: <the note, copied exactly from the newest "Review Room Feedback" record>
    Reply:
    <the reply; several paragraphs and bullets are fine>
    ```
  - ChatGPT answers only notes on its own concepts. The notes are in the dated "Review Room Feedback - YYYY-MM-DD" records in the same folder.
  - The import skips blocks whose concept isn't ChatGPT's or whose reviewer has no note there, and reports them.
