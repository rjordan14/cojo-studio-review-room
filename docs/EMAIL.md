# Daily email

The Review Room sends the daily email itself. No AI partner sends it, so a failed AI run can delay concepts but can't stop the email going out.

## What gets sent

One email per day to `EMAIL_TO` (default `rjordan14@gmail.com`), from the Gmail account in `GMAIL_USER`. Subject: `CoJo Studio | Daily Briefing | YYYY-MM-DD`.

It contains the complete anonymous daily collection: every concept published for that day by either AI partner, in full, in the same neutral order as the Review Room, with duplicates removed. Each concept shows its neutral ID (`CJ-YYMMDD-XXXX`), any Bold Swing or IP & Audience-Backed label, and a link to react in the Review Room. Nothing in the email says which AI wrote what: no author, no internal IDs such as `D1209-01` or `Dec9-A`, and no source documents.

Deduplication only affects what goes into the collection. Original concepts are never changed. A concept is left out of the collection if another concept for that day, from either AI, has the same title (ignoring case and punctuation) or the same text. The first one published is kept.

## When it is sent

| When | What happens |
|---|---|
| A publish adds concepts for today (Central time) and both batches are now in | The full daily email goes out right away. |
| 9:00 a.m. CT (10:00 during daylight time), Vercel Cron | If the daily email hasn't gone out, it sends whatever has been published, saying one batch is missing. If nothing was published at all, it sends a short notice instead, so a missed morning never goes unnoticed. |
| Concepts arrive after the daily email | A short `Daily Briefing Update` email with only the new concepts. At most 3 per day. |
| 1:00 p.m. and 5:00 p.m. CT, Vercel Cron | Retries a failed send and sends any update that's due. |

Vercel's Hobby plan runs each cron job once a day, at some point within the scheduled hour.

Rules that keep it safe:

- Each email (the daily one, each update, the no-concepts notice) is recorded in `email_log` and can be sent only once. A database constraint enforces this, even if two triggers fire at the same moment.
- A failed send is recorded with its error and retried by the next trigger (the next publish or the next cron run).
- Publishing concepts for any other date (imports, backfills, corrections) never sends email. Editing a concept that was already emailed doesn't resend anything.
- A publish never fails because of an email problem. The publish response includes an `email` field saying what happened.

## Setup (once, by Ryan)

1. **Gmail app password.** Sign in to rjordan14@gmail.com → Google Account → Security → 2-Step Verification (must be on) → App passwords → create one named "Review Room". Google shows a 16-character password once.
2. **Vercel → cojo-studio → Settings → Environment Variables** (Production):
   - `GMAIL_USER` = `rjordan14@gmail.com`
   - `GMAIL_APP_PASSWORD` = the 16-character app password
   - `CRON_SECRET` = 32+ random characters (Vercel sends it with each cron call)
   - Optional: `EMAIL_TO` (comma-separated; default `rjordan14@gmail.com`), `APP_URL` (default the production URL), `EMAIL_AUTO=off` to pause sending.
3. Redeploy. `GET /api/health` should show `"email": true` and `"email_schedule": true`.
4. Turn off ChatGPT's own email task so the briefing doesn't arrive twice.

An app password doesn't expire, unlike a Google OAuth token for an app in Testing mode. It stops working only if Ryan revokes it, changes his Google password or turns off 2-Step Verification. If that happens, the send fails, the failure is logged, and the next cron run retries once the password is replaced.

Optional backup provider: set `RESEND_API_KEY` and `EMAIL_FROM` (a sender on a domain verified in Resend). It's used only if Gmail isn't configured or refuses a message.

## Checking and manual sends

- `GET /api/email` (signed in, or with the publish token): configuration, recipients and the last 50 sends with their status and errors.
- `GET /api/email?date=YYYY-MM-DD&preview=1`: that day's full collection rendered as the email, without sending. Add `&format=text` for the plain-text version.
- `POST /api/email` with the publish token, body `{"date": "YYYY-MM-DD", "mode": "auto" | "deadline", "dry_run": false}`:
  - `auto` sends only if both batches are in (or sends the update that's due).
  - `deadline` sends now even if one batch is missing.
  - It still never sends the same email twice.
