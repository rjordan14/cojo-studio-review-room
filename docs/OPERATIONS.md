# Operations

## One-time setup (done by Ryan in dashboards; secrets never pass through chat)

1. **Vercel project** `cojo-studio` (team "Ryan Jordan's projects"): Settings → Git → connect `rjordan14/cojo-studio-review-room`, production branch `main`.
2. **Database**: Storage → Create Database → Neon (Postgres), Free plan → connect to `cojo-studio`. This sets `DATABASE_URL`. The schema is created automatically on the next deploy.
3. **Google sign-in** (console.cloud.google.com, signed in as rjordan14@gmail.com): project "CoJo Studio" → OAuth consent screen (External, Testing, test users rjordan14@gmail.com and todd@tektonikmedia.com) → Credentials → OAuth client ID (Web). Authorized redirect URI: `https://<production domain>/api/auth/callback/google`. Put the ID and secret in `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.
4. **Other variables**: `AUTH_SECRET`, `PUBLISH_TOKEN`, `FEEDBACK_TOKEN` (see `.env.example`).
5. **Deployment Protection**: the app has its own sign-in, so Vercel Authentication must be off for the production domain, or nobody (including Todd) can reach the sign-in page.

The Vercel Blob store `cojo-studio-feedback` is not used. Feedback needs concurrent, transactional writes, which a relational database provides and Blob does not. It can be deleted or kept.

## Deploys

Every push to `main` deploys. The build runs `scripts/migrate.mjs` first, which only creates missing tables and indexes.

## Daily workflow

1. ~6:00 CT: Claude's scheduled task writes its five concepts, saves "Daily Discovery - Claude - YYYY-MM-DD" to Drive, then publishes them to the Review Room (`POST /api/publish`).
2. ~7:00 CT: ChatGPT writes its five concepts, saves "Daily Discovery - ChatGPT - YYYY-MM-DD" to the Idea Vault folder, and sends the one consolidated email to Ryan and Todd. ChatGPT is the only email sender. The email links to `/day/YYYY-MM-DD` with a "Review today's ideas" button at the top and bottom.
3. Publishing ChatGPT's batch: ChatGPT publishes directly if its environment can make an authenticated HTTP POST. Otherwise Claude's "Review Room Publisher" task picks up ChatGPT's Drive document (or the sent email) after 7:00 and again after 8:00, and publishes it. Both are idempotent, so running both is harmless.
4. Reviewers react in the app. The AI partners read `GET /api/feedback` before the next morning's work.

## Backups

`GET /api/export` (signed in, or with `FEEDBACK_TOKEN`) returns a complete JSON backup. Neon's Free plan also keeps a short point-in-time restore window. A weekly export saved to Drive is recommended.

## Testing

`scripts/e2e.mjs` signs in as two built-in test reviewers and checks access control, feedback isolation, persistence, visibility, filters and the shortlist, then clears what it wrote. Test sign-in exists only while `E2E_TEST_SECRET` is set; remove the variable after testing. Test feedback never appears in the AI feedback API.

## Costs and limits

- **Vercel**: the Hobby (free) plan is for personal, non-commercial use only. Commercial use requires Pro ($20 per user per month). This is Ryan's decision.
- **Neon Free**: one project, 0.5 GB storage per project, and a monthly compute allowance that scales to zero when idle. Text concepts and feedback use a few megabytes a year.
- **Google sign-in**: free. While the OAuth app is in Testing mode, only listed test users can sign in, which matches the access policy.
