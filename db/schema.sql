-- CoJo Studio Review Room schema. Every statement is idempotent: the
-- migration runs on every deploy and never drops or rewrites data.

CREATE TABLE IF NOT EXISTS concepts (
  id             text PRIMARY KEY,           -- internal stable ID (e.g. claude-2026-12-02-A, D1203-01, ADS-0014)
  public_id      text NOT NULL UNIQUE,       -- neutral ID shown to reviewers (CJ-YYMMDD-XXXX)
  concept_date   date NOT NULL,              -- original briefing date
  author         text NOT NULL,              -- 'claude' | 'chatgpt' (never shown during review)
  title          text NOT NULL,
  category       text NOT NULL DEFAULT '',
  logline        text NOT NULL DEFAULT '',
  body_md        text NOT NULL,              -- complete original concept text
  sections       jsonb NOT NULL DEFAULT '{}',
  bold_swing     boolean NOT NULL DEFAULT false,
  ip_backed      boolean NOT NULL DEFAULT false,
  ads_id         text,
  legacy_id      text,
  review_labels  jsonb NOT NULL DEFAULT '[]',
  completeness   text NOT NULL DEFAULT 'full',  -- 'full' | 'summary'
  sources        jsonb NOT NULL DEFAULT '[]',
  meta           jsonb NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS concepts_date_idx ON concepts (concept_date);

ALTER TABLE concepts ADD COLUMN IF NOT EXISTS search tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(logline, '') || ' ' || coalesce(category, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(body_md, '')), 'C')
  ) STORED;
CREATE INDEX IF NOT EXISTS concepts_search_idx ON concepts USING gin (search);

CREATE TABLE IF NOT EXISTS feedback (
  concept_id  text NOT NULL REFERENCES concepts(id) ON DELETE RESTRICT,
  reviewer    text NOT NULL,                 -- authenticated email, lower case
  reaction    text CHECK (reaction IN ('love','intrigued','needs_work','pass','wild')),
  comment     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (concept_id, reviewer)
);
CREATE INDEX IF NOT EXISTS feedback_reviewer_idx ON feedback (reviewer);

-- Every change to feedback is also appended here, so nothing a reviewer
-- wrote can be lost by a later edit.
CREATE TABLE IF NOT EXISTS feedback_history (
  id          bigserial PRIMARY KEY,
  concept_id  text NOT NULL,
  reviewer    text NOT NULL,
  reaction    text,
  comment     text NOT NULL DEFAULT '',
  changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS publish_log (
  id          bigserial PRIMARY KEY,
  published_at timestamptz NOT NULL DEFAULT now(),
  publisher   text NOT NULL,
  batch_label text NOT NULL DEFAULT '',
  inserted    integer NOT NULL DEFAULT 0,
  updated     integer NOT NULL DEFAULT 0,
  unchanged   integer NOT NULL DEFAULT 0
);

-- v2: a reviewer can choose several reactions for one concept.
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS reactions text[] NOT NULL DEFAULT '{}';
-- Carry single reactions saved before v2 into the new column (only rows not yet migrated).
UPDATE feedback SET reactions = ARRAY[reaction] WHERE reaction IS NOT NULL AND cardinality(reactions) = 0;
ALTER TABLE feedback_history ADD COLUMN IF NOT EXISTS reactions text[];

-- v3: programmatic daily email. One row per send attempt. The partial unique
-- index lets only one live ('sending' or 'sent') row exist per day and kind,
-- so an email can never go out twice, while a failed attempt can be retried.
CREATE TABLE IF NOT EXISTS email_log (
  id           bigserial PRIMARY KEY,
  digest_date  date NOT NULL,
  kind         text NOT NULL,                 -- 'daily' | 'update' | 'empty'
  status       text NOT NULL,                 -- 'sending' | 'sent' | 'failed'
  trigger      text NOT NULL DEFAULT '',      -- 'publish' | 'cron' | 'manual'
  recipients   text[] NOT NULL DEFAULT '{}',
  concept_ids  jsonb NOT NULL DEFAULT '[]',   -- internal ids included in this email
  provider     text,
  message_id   text,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS email_log_live_idx ON email_log (digest_date, kind) WHERE status <> 'failed';
CREATE INDEX IF NOT EXISTS email_log_date_idx ON email_log (digest_date)
;

-- v4: Television Genome research notes, one per author per day, shown on
-- /genome. Not part of blind review, so authorship is displayed.
CREATE TABLE IF NOT EXISTS genome_notes (
  id          text PRIMARY KEY,               -- e.g. claude-2026-12-09
  note_date   date NOT NULL,
  author      text NOT NULL,                  -- 'claude' | 'chatgpt'
  branch      text NOT NULL DEFAULT '',       -- e.g. 'Dating and relationship formats'
  title       text NOT NULL,
  summary_md  text NOT NULL DEFAULT '',       -- what we learned today, in a few lines
  body_md     text NOT NULL DEFAULT '',       -- the full insights note
  formats     jsonb NOT NULL DEFAULT '[]',    -- formats studied (strings)
  links       jsonb NOT NULL DEFAULT '[]',    -- [{title, url}] source documents
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS genome_notes_date_idx ON genome_notes (note_date DESC);

-- v4: Market news: recent sales, orders and set-ups, shown on /market.
-- Headlines, links and a short summary only, never article text.
CREATE TABLE IF NOT EXISTS market_items (
  id            bigserial PRIMARY KEY,
  url           text NOT NULL UNIQUE,
  source        text NOT NULL,                -- publication, e.g. 'Variety'
  title         text NOT NULL,
  published_on  date NOT NULL,
  summary       text NOT NULL DEFAULT '',     -- one or two sentences, in our own words
  buyer         text NOT NULL DEFAULT '',     -- network, streamer or studio
  kind          text NOT NULL DEFAULT 'other',-- 'order' | 'sale' | 'development' | 'renewal' | 'cancellation' | 'other'
  unscripted    boolean NOT NULL DEFAULT false,
  added_by      text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS market_items_date_idx ON market_items (published_on DESC)
;

-- v5: an optional 1 to 10 score per reviewer per concept (null = not scored).
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS score smallint CHECK (score BETWEEN 1 AND 10);
ALTER TABLE feedback_history ADD COLUMN IF NOT EXISTS score smallint
;

-- v6: replies from the AI partners to reviewers' written notes, signed by
-- name. A reply records the note exactly as it read when answered
-- (comment_seen), so a note edited later shows as waiting again.
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS comment_updated_at timestamptz;
UPDATE feedback SET comment_updated_at = updated_at WHERE comment <> '' AND comment_updated_at IS NULL;
CREATE TABLE IF NOT EXISTS feedback_replies (
  id            text PRIMARY KEY,               -- stable key chosen by the author, e.g. claude-CJ-261211-7047-ryan-1
  concept_id    text NOT NULL REFERENCES concepts(id) ON DELETE RESTRICT,
  reviewer      text NOT NULL,                  -- whose note this answers (email, lower case)
  author        text NOT NULL CHECK (author IN ('claude','chatgpt')),
  body_md       text NOT NULL,
  comment_seen  text NOT NULL DEFAULT '',       -- the note exactly as it read when answered
  publisher     text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_replies_thread_idx ON feedback_replies (concept_id, reviewer);
CREATE INDEX IF NOT EXISTS feedback_replies_created_idx ON feedback_replies (created_at DESC)
;

-- v7: reviewers can answer an AI reply, so a note becomes a conversation.
-- One thread per reviewer per concept: the note, then replies and
-- follow-ups in time order. Follow-ups are sent explicitly (no autosave).
CREATE TABLE IF NOT EXISTS feedback_followups (
  id          bigserial PRIMARY KEY,
  concept_id  text NOT NULL REFERENCES concepts(id) ON DELETE RESTRICT,
  reviewer    text NOT NULL,                  -- the reviewer who wrote it (email, lower case)
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS feedback_followups_thread_idx ON feedback_followups (concept_id, reviewer, created_at)
;

-- v8: voice notes. The recording is kept so it can be played back; what was
-- said is added to the reviewer's written note, which is what the AI partners
-- read. Audio is stored here (about 240 KB a minute), capped per recording.
CREATE TABLE IF NOT EXISTS voice_notes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  concept_id   text NOT NULL REFERENCES concepts(id) ON DELETE RESTRICT,
  reviewer     text NOT NULL,                  -- who recorded it (email, lower case)
  mime         text NOT NULL,                  -- 'audio/webm' | 'audio/mp4' | 'audio/ogg'
  duration_ms  integer NOT NULL DEFAULT 0,
  transcript   text NOT NULL DEFAULT '',       -- as the browser heard it, before any edits
  audio        bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS voice_notes_concept_idx ON voice_notes (concept_id, reviewer, created_at)
