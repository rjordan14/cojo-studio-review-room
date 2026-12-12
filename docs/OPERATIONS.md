# Operations

## One-time setup (done by Ryan in dashboards; secrets never pass through chat)

1. **Vercel project** `cojo-studio` (team "Ryan Jordan's projects"): Settings → Git → connect `rjordan14/cojo-studio-review-room`, production branch `main`.
2. **Database**: Storage → Create Database → Neon (Postgres), Free plan → connect to `cojo-studio`. This sets `DATABASE_URL`. The schema is created automatically on the next deploy.
3. **Google sign-in** (console.cloud.google.com, signed in as rjordan14@gmail.com): project "CoJo Studio" → OAuth consent screen (External, Testing, test users rjordan14@gmail.com and todd@tektonikmedia.com) → Credentials → OAuth client ID (Web). Authorized redirect URI: `https://<production domain>/api/auth/callback/google`. Put the ID and secret in `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.
4. **Other variables**: `AUTH_SECRET`, `PUBLISH_TOKEN`, `FEEDBACK_TOKEN` (see `.env.example`).
5. **Daily email**: `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `CRON_SECRET`. See `docs/EMAIL.md` → Setup.
6. **Deployment Protection**: the app has its own sign-in, so Vercel Authentication must be off for the production domain, or nobody (including Todd) can reach the sign-in page.

The Vercel Blob store `cojo-studio-feedback` is not used. Feedback needs concurrent, transactional writes, which a relational database provides and Blob does not. It can be deleted or kept.

## Deploys

Every push to `main` deploys. The build runs `scripts/migrate.mjs` first, which only creates missing tables and indexes.

## Daily workflow

| Time (CT) | Who | What |
|---|---|---|
| ~6:00 | Claude, scheduled task "Daily Discovery - Claude" | Reads the Review Room feedback API, writes five concepts, saves "Daily Discovery - Claude - YYYY-MM-DD" to the Idea Vault in Drive, publishes them (`publisher: claude-morning`). |
| 7:00 | ChatGPT | Writes five concepts and saves "Daily Discovery - ChatGPT - YYYY-MM-DD" to the Idea Vault. ChatGPT no longer sends email. It may also publish its batch directly with the publish API. |
| 7:35, 8:35 and in the afternoon | Claude, scheduled task "Review Room Publisher" | Imports both batches from the Idea Vault (each AI's original document) and publishes them (`publisher: chatgpt-batch-relay`). Re-publishing a batch that's already in changes nothing. |
| Hourly, 6:50 a.m. to 9:50 p.m. | Claude, scheduled task "Review Room Replies - Claude" | Answers reviewers' notes and follow-ups on Claude's concepts. At 6:50 saves "Review Room - Waiting for ChatGPT - YYYY-MM-DD"; every run imports ChatGPT's "Review Room Replies - ChatGPT - YYYY-MM-DD". See `docs/REPLIES.md`. |
| As soon as both batches are in | The Review Room | Sends the daily email with the complete anonymous collection. See `docs/EMAIL.md`. |
| 9:00 deadline, then 1:00 and 5:00 p.m. | The Review Room (Vercel Cron) | Sends the email with whatever has arrived if it hasn't gone out, retries failures, sends late concepts as an update. |

Everything is idempotent: a re-run or a late batch never duplicates concepts or emails and never touches feedback. Only concepts for today's date can trigger an email, so importing history can't send anything.

## Backups

`GET /api/export` (signed in, or with `FEEDBACK_TOKEN`) returns a complete JSON backup. Neon's Free plan also keeps a short point-in-time restore window. A weekly export saved to Drive is recommended.

## Testing

`scripts/e2e.mjs` signs in as two built-in test reviewers and checks access control, feedback isolation, persistence, visibility, filters and the shortlist, then clears what it wrote. Test sign-in exists only while `E2E_TEST_SECRET` is set; remove the variable after testing. Test feedback never appears in the AI feedback API.

## Costs and limits

- **Vercel**: the Hobby (free) plan is for personal, non-commercial use only. Commercial use requires Pro ($20 per user per month). This is Ryan's decision.
- **Neon Free** (installed through Vercel, no card on file): 1 GB storage per project and 100 compute-hours per project per month; the database scales to zero when idle. Concepts and feedback use a few megabytes a year.
- **Google sign-in**: free. While the OAuth app is in Testing mode, only listed test users can sign in, which matches the access policy.
