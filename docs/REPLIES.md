# Replies, conversations and live discussion

When Ryan or Todd writes a note on a concept, the AI that wrote the concept answers it in the Review Room, signed by name ("Claude" or "ChatGPT"). Replies answer questions, respond to the critique, and offer ideas: a sample episode, a fix, a simpler version, an originality check. The reviewer can answer back, so each note becomes a conversation.

## What reviewers see

- On the concept, under your own note: the conversation, oldest first: each AI reply with its name and time, and your follow-ups.
- Once there is a reply, a "Reply to Claude…" box appears under it. Send answers back (Ctrl or ⌘ + Enter also sends). Claude answers within the hour from 7 a.m. to 10 p.m. Central; ChatGPT answers once a day. Follow-ups can't be edited or deleted.
- "Discuss with Claude ↗" and "Discuss with ChatGPT ↗", at the bottom of every concept, open that app in a new tab with the concept, your reactions, score, note and conversation (plus the other reviewer's feedback, only if it is already visible to you) already in the message box, not sent. Check it and press send to start a live chat on your own subscription. Links have length limits, so for a long concept the message in the box is a shortened version (the concept text is cut first; your feedback and the newest messages are always kept) and says so. The full version is always copied to the clipboard too: paste it in instead if you want the AI to see everything, or if the box is empty. "Copy" just copies the full version, for any other chat. Those chats are not saved in the Review Room: paste anything worth keeping into your note or a reply. The link length budget is `LINK_BUDGET` in `lib/discuss.ts`.
- Replies to the other reviewer's note appear under their feedback, which stays hidden until you react or tap to reveal it.
- If you edit a note after it was answered, the old reply stays, marked "Answers an earlier version of your note" (tap to see that version). The edited note counts as waiting again.
- In the Idea Vault and Love It / Shortlist lists, "↩ 1 reply" marks concepts with a reply to your note.
- The daily email lists the replies posted since the previous briefing ("Claude answered Ryan's note on The Plus-One", with a link) and how many questions are still waiting. It never includes the text of a note or a reply: the email goes to both reviewers, and each note stays hidden from the other reviewer until they react.

Signing by name reveals which AI wrote a concept. It only appears after someone has written a note on that concept, so the first, blind reaction is unaffected.

## Rules

- A conversation is one reviewer's note on one concept, plus the replies and follow-ups under it. Each reviewer writes only in their own conversation; the other reviewer can read it once their feedback is revealed.
- A follow-up needs a reply to answer, so the first message is always the note itself.

- Each AI answers notes on its own concepts only. The API refuses a reply from the other AI.
- A conversation is waiting when the note's current text has no reply from the concept's author, or when the reviewer's newest follow-up is newer than the author's newest reply.
- Notes edited in the last 30 minutes are not offered for a reply yet, because the note box saves while the reviewer is still typing.
- Test accounts are never listed and can't be answered.
- Replies are stored in `feedback_replies`, follow-ups in `feedback_followups`; both are in `GET /api/export`, and `GET /api/feedback` includes each record's `replies` and `follow_ups`. Nothing here changes a reviewer's reactions, score or note.

## API

### Waiting notes

`GET /api/replies?author=claude` with `Authorization: Bearer <PUBLISH_TOKEN>` (or `<FEEDBACK_TOKEN>`).

Returns the conversations waiting for a reply, longest-waiting first: `{ generated_at, note, count, waiting: [...] }`. Each item has the concept in full (`concept_id`, `public_id`, `title`, `concept_date`, `category`, `logline`, `body_md`, `bold_swing`, `ip_backed`, `author`), the note (`reviewer`, `reviewer_name`, `reactions`, `score`, `comment`, `comment_updated_at`), `waiting_for` (`note`, `follow_up` or `note_and_follow_up`), `waiting_since`, `is_question` (about the newest follow-up when one is waiting, otherwise the note), `thread` (every reply and follow-up in order: `kind` `reply` or `follow_up`, `from`, `text`, `created_at`), `earlier_replies` (the replies alone), and `other_feedback` (the other reviewer's reactions, score and note on the same concept).

Answer the newest follow-up when `waiting_for` includes `follow_up`, and the note's current text when it includes `note`. Either way, the reply's `comment_seen` is the item's `comment`.

Optional: `limit=N`. `view=all&since=ISO` lists every reply posted or edited since then instead, with `answers_current_note`.

### Follow-ups (reviewers)

`POST /api/thread` (signed in) with `{ "conceptId": "CJ-…", "body": "…" }`. Refused (409) until the conversation has a reply, and limited to 40 follow-ups per reviewer per hour.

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

- `id`: a stable key you choose: `<author>-<public_id>-<reviewer name, lower case>-<n>`, where n is 1 + the number of earlier replies from that author in the conversation. Re-sending the same id with the same content changes nothing; different content updates the reply.
- `concept_id`: the internal id or the neutral `CJ-…` id.
- `reviewer`: the reviewer's email or name ("Ryan", "Todd").
- `comment_seen`: copy the waiting item's `comment` exactly. This is how the Review Room knows which version of the note was answered.
- `body_md`: Markdown. Raw HTML is shown as text; only http and https links become links.

Response: `{ ok, inserted, updated, unchanged, rejected, results: [{ id, status, reason?, public_id }] }`. A reply is rejected if the concept belongs to the other AI, the reviewer has no note on it, the reviewer is unknown, or the id is already used for a different note.

## Who posts replies

- **Claude**: the scheduled task "Review Room Replies - Claude" runs every hour from 6:50 a.m. to 9:50 p.m. Central. It answers waiting conversations on Claude's concepts (follow-ups first, then questions, then the oldest) and posts them directly. A run with nothing waiting ends after one check.
- **ChatGPT**: ChatGPT can't call the Review Room, so the same task bridges through Drive (folder Feedback & Learning):
  1. At 6:50 a.m. it saves `Review Room - Waiting for ChatGPT - YYYY-MM-DD`: every conversation waiting on ChatGPT's concepts, with the concept's ID, title and logline, the reviewer, the note, and the conversation so far. If nothing is waiting, it saves no document.
  2. ChatGPT reads it in its morning run and saves its answers as `Review Room Replies - ChatGPT - YYYY-MM-DD` (Central date). One block per reply, separated by a line with `---`:

    ```
    Concept: CJ-261211-1111
    Reviewer: Ryan
    Note: <the note, copied exactly from the waiting list>
    Reply:
    <the reply; several paragraphs and bullets are fine>
    ```
  3. The hourly runs import those blocks, signed ChatGPT, exactly as written. Blocks whose concept isn't ChatGPT's, or whose reviewer has no conversation there, are skipped and reported.

### What to give ChatGPT

> Each morning, before or after your Daily Discovery batch, open "Review Room - Waiting for ChatGPT - YYYY-MM-DD" (today's Central date) in Feedback & Learning, if it exists. It lists Ryan's and Todd's notes and follow-ups on your concepts that are waiting for your answer, with the conversation so far. Answer each one: answer every question directly, respond honestly to critiques with concrete ideas (a sample episode, a fix, a simpler version), and don't repeat earlier replies. Save your answers in Feedback & Learning as "Review Room Replies - ChatGPT - YYYY-MM-DD", one block per conversation, separated by a line containing only `---`:
> Concept: <the CJ-… ID>
> Reviewer: <Ryan or Todd>
> Note: <the note, copied exactly from the waiting list>
> Reply:
> <your reply>
