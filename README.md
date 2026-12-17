# CoJo Studio Review Room

A private web app where Ryan and Todd read CoJo Studio's daily unscripted concepts, react to each one, and leave written feedback. The AI partners (Claude and ChatGPT) read that feedback before generating new concepts.

Owner: Ryan Jordan (rjordan14@gmail.com). Built and maintained by Claude.

## What it does

- **Today's Ideas** (`/`): today's concepts (Central time) in a mixed, unranked order, with your review progress.
- **A specific day** (`/day/YYYY-MM-DD`): the page the daily email links to.
- **Idea Vault** (`/vault`): every concept since November 24, 2026. Search, date ranges, reaction filters (mine, the other reviewer's, both, either, unreviewed, reactions that differ, has comments), category, Bold Swing and IP & Audience-Backed filters, and five sort orders. Filters combine.
- **Love It / Shortlist** (`/shortlist`): views built from reactions and scores (top rated, biggest disagreement, both love, either loves, both intrigued, needs work but has potential, wild, most discussed). Scores sort ideas there, but it never changes the Master Slate Tracker or advances anything.
- **Feedback**: pick any of five reactions (❤️ Love it, 👀 Intrigued, 🛠️ Needs work, ❌ Pass, 🤯 Wild), an optional 1 to 10 score (10 = I'd pitch this tomorrow, 8 = worth developing now, 6 = something here, 4 = not for us, 2 = hard pass) and an optional written note under every concept. Saves automatically. The other reviewer's feedback stays hidden until you react or comment (or choose to reveal it).
- **Voice notes**: record up to 5 minutes on any concept instead of typing. What you say is added to your written note, where you can fix it and the AI partners can read it, and the recording stays under the note to play back. See `docs/VOICE.md`.
- **Replies and conversations**: the AI that wrote a concept answers Ryan's and Todd's written notes on it, signed by name, right under the note, and the reviewer can reply back. Claude answers within the hour during the day; ChatGPT once a day. New replies are listed in the daily email. See `docs/REPLIES.md`.
- **Discuss live**: "Discuss with Claude" and "Discuss with ChatGPT" copy a concept and its feedback and open that app for a live conversation on your own subscription.
- **Genome** (`/genome`): what the Television Genome research is learning, one note per researcher per day.
- **Market** (`/market`): recent unscripted series orders, sales and set-ups from the trades (headlines and links). See `docs/RESEARCH_PAGES.md`.
- **Daily email**: the Review Room emails the complete anonymous daily collection itself, as soon as both batches are in, with a scheduled deadline as a fallback. See `docs/EMAIL.md`.
- **Authorship is hidden** during review. Reviewers see a neutral ID (`CJ-YYMMDD-XXXX`). Which AI wrote a concept is kept server-side for provenance and appears in the backup export and the AI feedback API, and on a concept once its author has replied to a note there.

## Stack

- Next.js (App Router) on Vercel, project `cojo-studio`.
- Postgres on Neon (connected through the Vercel Storage integration, which sets `DATABASE_URL`).
- Auth.js with Google sign-in. Only emails listed in `REVIEWERS` can sign in. Sessions are signed JWT cookies.
- No browser-local storage for data. All feedback is server-side.

## Environment variables

See `.env.example`. Set them in Vercel → Project → Settings → Environment Variables. Never commit real values.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string (set automatically by the Neon integration). |
| `AUTH_SECRET` | Random 32+ character string that signs sessions. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Google OAuth client for sign-in. |
| `REVIEWERS` | `email:Name` pairs, comma separated. Default: Ryan and Todd. |
| `PUBLISH_TOKEN` | Bearer token for `POST /api/publish` (adding concepts) and `/api/replies` (AI replies to notes). |
| `FEEDBACK_TOKEN` | Bearer token for `GET /api/feedback` and `GET /api/export` (AI partners, backups). |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Gmail account and app password that send the daily email. |
| `CRON_SECRET` | 32+ random characters. Vercel Cron sends it to `/api/cron/daily-email`. |
| `EMAIL_TO` | Optional. Comma-separated recipients. Default `rjordan14@gmail.com`. |
| `APP_URL` | Optional. Base URL used in email links. Default the production URL. |
| `EMAIL_AUTO` | Optional. `off` pauses all automatic email. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional backup email provider. |
| `E2E_TEST_SECRET` | Only while running automated tests. Enables two test reviewer accounts. Remove after testing. |

## Docs

- `docs/PUBLISHING.md`: how daily concepts get into the app.
- `docs/RESEARCH_PAGES.md`: the Genome and Market pages and how they're fed.
- `docs/EMAIL.md`: the daily email: when it's sent, setup, checking and manual sends.
- `docs/AI_FEEDBACK.md`: how the AI partners read human feedback.
- `docs/REPLIES.md`: how the AI partners answer reviewers' notes.
- `docs/OPERATIONS.md`: setup, deploys, backups, testing, costs.
- `docs/reconciliation.md`: the historical import report.

## Local development

```
npm install
DATABASE_URL=postgres://user@localhost:5432/reviewroom npm run migrate
npm run dev
```

## Data safety

- The schema migration only creates things that are missing. It never drops or rewrites data.
- Publishing upserts concepts by stable ID and never touches feedback.
- Every feedback change is also appended to `feedback_history`.
- `GET /api/export` downloads a full JSON backup.
