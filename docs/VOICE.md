# Voice notes

Under every concept, "Record a voice note" records up to 5 minutes. "Stop and save" does two things:

1. Adds what was said to the end of the reviewer's written note, which saves as usual. Edit it there if a word was misheard.
2. Keeps the recording under the note, for playback. The other reviewer can play it once your feedback is visible to them.

## How the text is made

The browser's own speech recognition turns speech into text while recording (Chrome, Edge and Safari). Chrome sends the audio to Google for this and Safari to Apple. It costs nothing and needs no key. Firefox has no speech recognition: the recording is saved and the page asks for a typed line.

The AI partners read the written note only. They never receive audio, so nothing changed in the feedback and replies APIs. A recording with no text does not count as a review.

## Storage and access

- Table `voice_notes` in Postgres, about 240 KB a minute. One upload is capped at 4 MB and each reviewer at 60 an hour.
- `POST /api/voice`, `GET /api/voice/<id>` and `DELETE /api/voice/<id>` need a signed-in reviewer. Only the person who recorded a note can delete it. Deleting it leaves the written note alone.
- `GET /api/export` lists recordings with their original transcript, but not the audio.
