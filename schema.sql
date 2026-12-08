-- Applied by `npm run db:migrate`. Safe to re-run.

create table if not exists users (
  id             bigint primary key,            -- Telegram user id (= private chat id)
  first_name     text,
  status         text not null default 'active', -- active | paused | blocked
  pending        jsonb,                          -- the open task the next answer belongs to
  checks_day     date,
  checks_count   int not null default 0,
  last_active_at timestamptz not null default now(),
  created_at     timestamptz not null default now()
);

-- One lesson per day, shared by every learner (generated once, the evening before).
create table if not exists lessons (
  day        date primary key,
  theme      text not null,  -- for reading the table by eye
  content    jsonb not null,
  created_at timestamptz not null default now()
);

-- Every word ever taught, so new lessons never repeat one.
create table if not exists used_words (
  word text primary key,
  day  date not null
);

-- The midday news digest, one per day.
create table if not exists news (
  day        date primary key,
  content    jsonb not null,
  created_at timestamptz not null default now()
);

-- Telegram file_id of generated voice clips: TTS once, reuse for every user.
create table if not exists media (
  key     text primary key,  -- e.g. 2026-12-08:words
  file_id text not null
);

-- Which scheduled part each user already got (makes cron runs idempotent).
create table if not exists deliveries (
  user_id bigint not null references users (id) on delete cascade,
  day     date not null,
  stage   text not null,          -- morning | news | reading | evening | summary
  sent_at timestamptz not null default now(),
  primary key (user_id, day, stage)
);

-- Spaced repetition (FSRS) — one card per learner and word.
create table if not exists cards (
  user_id bigint not null references users (id) on delete cascade,
  word    text not null,
  info    jsonb not null,        -- what a review question needs: definition, example, forms
  card    jsonb not null,        -- ts-fsrs card state
  due_at  timestamptz not null,
  primary key (user_id, word)
);
create index if not exists cards_due on cards (user_id, due_at);

create table if not exists review_log (
  id          bigserial primary key,
  user_id     bigint not null references users (id) on delete cascade,
  word        text not null,
  rating      int not null,
  log         jsonb not null,
  reviewed_at timestamptz not null default now()
);

-- Quiz polls we sent, to score the answer when Telegram reports it (poll_answer).
create table if not exists polls (
  poll_id     text primary key,
  user_id     bigint not null references users (id) on delete cascade,
  day         date not null,
  kind        text not null,      -- review | reading | grammar | listening | news
  ref         text not null,      -- the word (review) or the item id
  correct     int[] not null,
  answered    boolean,            -- null until answered; then whether it was right
  created_at  timestamptz not null default now()
);
create index if not exists polls_user_day on polls (user_id, day);

create table if not exists answers (
  id          bigserial primary key,
  user_id     bigint not null references users (id) on delete cascade,
  day         date not null,
  task        text not null,   -- task id from the lesson, 'news' or 'chat'
  kind        text not null,   -- text | voice | photo | skip
  answer_text text,            -- typed text, transcript or what was read from the photo
  feedback    jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists answers_user on answers (user_id, created_at desc);

-- Which bot message shows which task, so a reply to that message answers that task.
create table if not exists task_messages (
  user_id    bigint not null references users (id) on delete cascade,
  message_id bigint not null,
  day        date not null,
  task_id    text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

-- Short memory for free conversation (last few turns per user).
create table if not exists chat_messages (
  id         bigserial primary key,
  user_id    bigint not null references users (id) on delete cascade,
  role       text not null,    -- user | model
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_user on chat_messages (user_id, id desc);

-- Telegram may redeliver an update; remember recent ones to process each once.
create table if not exists processed_updates (
  update_id  bigint primary key,
  created_at timestamptz not null default now()
);
