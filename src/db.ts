import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { config } from './config.js';
import type { Lesson } from './lesson-types.js';
import type { NewsDigest } from './news.js';

// Neon's HTTP driver: one HTTPS request per query, no connection pool to manage —
// the right fit for short-lived serverless functions.
let client: NeonQueryFunction<false, false> | undefined;
export function sql() {
  return (client ??= neon(config.databaseUrl));
}

export const STAGES = ['morning', 'news', 'reading', 'evening'] as const;
export type Stage = (typeof STAGES)[number];
/** Deliveries also record the daily summary, so it is sent once per day. */
export type Delivery = Stage | 'summary';

/** The open task: the learner's next text/voice/photo message is read as its answer. */
export type Pending = { day: string; taskId: string };

export type User = {
  id: number;
  firstName: string | null;
  status: 'active' | 'paused' | 'blocked';
  pending: Pending | null;
};

type Row = Record<string, any>;

function toUser(row: Row): User {
  return { id: Number(row.id), firstName: row.first_name, status: row.status, pending: row.pending ?? null };
}

// ---- updates -------------------------------------------------------------

/** True the first time an update id is seen; false for Telegram redeliveries. */
export async function claimUpdate(updateId: number): Promise<boolean> {
  const rows = await sql()`
    insert into processed_updates (update_id) values (${updateId})
    on conflict do nothing returning update_id`;
  return rows.length > 0;
}

export async function cleanupOldRows() {
  await sql()`delete from processed_updates where created_at < now() - interval '3 days'`;
  await sql()`delete from chat_messages where created_at < now() - interval '14 days'`;
  await sql()`delete from polls where created_at < now() - interval '30 days'`;
  await sql()`delete from task_messages where created_at < now() - interval '7 days'`;
}

// ---- users ---------------------------------------------------------------

export async function getUser(id: number): Promise<User | null> {
  const [row] = await sql()`select * from users where id = ${id}`;
  return row ? toUser(row) : null;
}

export async function createUser(id: number, firstName: string | undefined): Promise<User> {
  const [row] = await sql()`
    insert into users (id, first_name) values (${id}, ${firstName ?? null})
    on conflict (id) do update set first_name = excluded.first_name, status = 'active', last_active_at = now()
    returning *`;
  return toUser(row!);
}

/** Records activity; a user who writes to the bot is clearly not “blocked” anymore. */
export async function touchUser(id: number) {
  await sql()`
    update users set last_active_at = now(),
      status = case when status = 'blocked' then 'active' else status end
    where id = ${id}`;
}

export async function setStatus(id: number, status: User['status']) {
  await sql()`update users set status = ${status} where id = ${id}`;
}

export async function setPending(id: number, pending: Pending | null) {
  await sql()`update users set pending = ${pending === null ? null : JSON.stringify(pending)}::jsonb where id = ${id}`;
}

/** Atomically spends one of today's Gemini checks. False when the daily limit is reached. */
export async function useCheck(id: number, day: string): Promise<boolean> {
  const rows = await sql()`
    update users set
      checks_count = case when checks_day = ${day}::date then checks_count + 1 else 1 end,
      checks_day = ${day}::date
    where id = ${id}
      and (checks_day is distinct from ${day}::date or checks_count < ${config.maxChecksPerDay})
    returning id`;
  return rows.length > 0;
}

/** Active users with the stages (of `stages`) they have not received for `day` yet, in order. */
export async function usersMissing(day: string, stages: readonly Stage[]): Promise<{ user: User; missing: Stage[] }[]> {
  const rows = await sql()`
    select u.*, coalesce(array_agg(d.stage) filter (where d.stage is not null), '{}') as got
    from users u
    left join deliveries d on d.user_id = u.id and d.day = ${day}::date
    where u.status = 'active'
    group by u.id
    order by u.id`;
  return rows
    .map((r) => ({ user: toUser(r), missing: stages.filter((s) => !(r.got as string[]).includes(s)) }))
    .filter((r) => r.missing.length);
}

export async function countActiveUsers(): Promise<number> {
  const [row] = await sql()`select count(*)::int as n from users where status = 'active'`;
  return row?.n ?? 0;
}

/** Pauses users who have been silent for `days` days and returns them (to say goodbye once). */
export async function pauseInactiveUsers(days: number): Promise<User[]> {
  const rows = await sql()`
    update users set status = 'paused'
    where status = 'active' and last_active_at < now() - make_interval(days => ${days})
    returning *`;
  return rows.map(toUser);
}

// ---- deliveries ----------------------------------------------------------

/** True if this call is the one that gets to send `stage` to the user today. */
export async function claimDelivery(userId: number, day: string, stage: Delivery): Promise<boolean> {
  const rows = await sql()`
    insert into deliveries (user_id, day, stage) values (${userId}, ${day}::date, ${stage})
    on conflict do nothing returning user_id`;
  return rows.length > 0;
}

export async function hasDelivery(userId: number, day: string, stage: Delivery): Promise<boolean> {
  const rows = await sql()`
    select 1 from deliveries where user_id = ${userId} and day = ${day}::date and stage = ${stage}`;
  return rows.length > 0;
}

// ---- tasks ---------------------------------------------------------------

export async function saveTaskMessage(userId: number, messageId: number, day: string, taskId: string) {
  await sql()`
    insert into task_messages (user_id, message_id, day, task_id)
    values (${userId}, ${messageId}, ${day}::date, ${taskId}) on conflict do nothing`;
}

/** The last bot message that showed this task, if any (to point at it instead of sending it again). */
export async function taskMessageId(userId: number, day: string, taskId: string): Promise<number | null> {
  const [row] = await sql()`
    select max(message_id) as id from task_messages
    where user_id = ${userId} and day = ${day}::date and task_id = ${taskId}`;
  return row?.id == null ? null : Number(row.id);
}

/** The task shown in a bot message the learner replied to. */
export async function taskForMessage(userId: number, messageId: number): Promise<{ day: string; taskId: string } | null> {
  const [row] = await sql()`
    select to_char(day, 'YYYY-MM-DD') as day, task_id from task_messages
    where user_id = ${userId} and message_id = ${messageId}`;
  return row ? { day: row.day as string, taskId: row.task_id as string } : null;
}

/** Lesson tasks of `day` the learner has answered or skipped. */
export async function doneTasks(userId: number, day: string): Promise<Set<string>> {
  const rows = await sql()`
    select distinct task from answers where user_id = ${userId} and day = ${day}::date and task not in ('chat', 'news')`;
  return new Set(rows.map((r) => r.task as string));
}

export async function recordSkip(userId: number, day: string, taskId: string) {
  await sql()`
    insert into answers (user_id, day, task, kind, feedback) values (${userId}, ${day}::date, ${taskId}, 'skip', '{}'::jsonb)`;
}

// ---- lessons -------------------------------------------------------------

export async function getLesson(day: string): Promise<Lesson | null> {
  const [row] = await sql()`select content from lessons where day = ${day}::date`;
  return row ? (row.content as Lesson) : null;
}

/** Most recent lessons before `day`, newest first. */
export async function getRecentLessons(day: string, limit: number): Promise<Lesson[]> {
  const rows = await sql()`select content from lessons where day < ${day}::date order by day desc limit ${limit}`;
  return rows.map((r) => r.content as Lesson);
}

export async function getUsedWords(): Promise<string[]> {
  const rows = await sql()`select word from used_words`;
  return rows.map((r) => r.word as string);
}

/** Stores the lesson and marks its words as used. If another run saved this day first, keeps that one. */
export async function saveLesson(lesson: Lesson): Promise<boolean> {
  const inserted = await sql()`
    insert into lessons (day, theme, content)
    values (${lesson.day}::date, ${lesson.theme.topic}, ${JSON.stringify(lesson)}::jsonb)
    on conflict do nothing returning day`;
  if (inserted.length === 0) return false;
  const words = lesson.words.map((w) => w.word.toLowerCase());
  await sql()`
    insert into used_words (word, day)
    select w, ${lesson.day}::date from unnest(${words}::text[]) as w
    on conflict do nothing`;
  return true;
}

// ---- news ----------------------------------------------------------------

export async function getNews(day: string): Promise<NewsDigest | null> {
  const [row] = await sql()`select content from news where day = ${day}::date`;
  return row ? (row.content as NewsDigest) : null;
}

export async function saveNews(digest: NewsDigest): Promise<void> {
  await sql()`
    insert into news (day, content) values (${digest.day}::date, ${JSON.stringify(digest)}::jsonb)
    on conflict do nothing`;
}

// ---- media ---------------------------------------------------------------

export async function getMediaFileId(key: string): Promise<string | null> {
  const [row] = await sql()`select file_id from media where key = ${key}`;
  return row ? (row.file_id as string) : null;
}

export async function saveMediaFileId(key: string, fileId: string) {
  await sql()`insert into media (key, file_id) values (${key}, ${fileId}) on conflict (key) do nothing`;
}

// ---- spaced repetition ---------------------------------------------------

/** `lessonDay`: the day of the lesson that taught the word (null if unknown). */
export type CardRow = { word: string; info: unknown; card: unknown; dueAt: Date; lessonDay?: string | null };

export async function addCards(userId: number, cards: { word: string; info: unknown; card: unknown; dueAt: Date }[]) {
  for (const c of cards) {
    await sql()`
      insert into cards (user_id, word, info, card, due_at)
      values (${userId}, ${c.word}, ${JSON.stringify(c.info)}::jsonb, ${JSON.stringify(c.card)}::jsonb, ${c.dueAt.toISOString()})
      on conflict do nothing`;
  }
}

export async function dueCards(userId: number, now: Date, limit: number): Promise<CardRow[]> {
  const rows = await sql()`
    select c.word, c.info, c.card, c.due_at, to_char(w.day, 'YYYY-MM-DD') as lesson_day
    from cards c left join used_words w on w.word = lower(c.word)
    where c.user_id = ${userId} and c.due_at <= ${now.toISOString()}
    order by c.due_at limit ${limit}`;
  return rows.map((r) => ({ word: r.word, info: r.info, card: r.card, dueAt: new Date(r.due_at), lessonDay: r.lesson_day ?? null }));
}

/**
 * Moves cards that were asked but are still due (the poll was not answered) to `until`,
 * so tomorrow's review gets to other words. Answered cards are already rescheduled
 * (their due date is in the future) and stay as they are.
 */
export async function postponeCards(userId: number, words: string[], now: Date, until: Date) {
  if (!words.length) return;
  await sql()`
    update cards set due_at = ${until.toISOString()}
    where user_id = ${userId} and word = any(${words}::text[]) and due_at <= ${now.toISOString()}`;
}

export async function getCard(userId: number, word: string): Promise<CardRow | null> {
  const [r] = await sql()`select word, info, card, due_at from cards where user_id = ${userId} and word = ${word}`;
  return r ? { word: r.word, info: r.info, card: r.card, dueAt: new Date(r.due_at) } : null;
}

export async function updateCard(userId: number, word: string, card: unknown, dueAt: Date, rating: number, log: unknown) {
  await sql()`
    update cards set card = ${JSON.stringify(card)}::jsonb, due_at = ${dueAt.toISOString()}
    where user_id = ${userId} and word = ${word}`;
  await sql()`
    insert into review_log (user_id, word, rating, log) values (${userId}, ${word}, ${rating}, ${JSON.stringify(log)}::jsonb)`;
}

export async function cardStats(userId: number, now: Date): Promise<{ total: number; due: number; mature: number }> {
  const [r] = await sql()`
    select count(*)::int as total,
      count(*) filter (where due_at <= ${now.toISOString()})::int as due,
      count(*) filter (where (card->>'scheduledDays')::float >= 21)::int as mature
    from cards where user_id = ${userId}`;
  return { total: r?.total ?? 0, due: r?.due ?? 0, mature: r?.mature ?? 0 };
}

// ---- polls ---------------------------------------------------------------

export type PollKind = 'review' | 'reading' | 'grammar' | 'listening';

export async function savePoll(p: { pollId: string; userId: number; day: string; kind: PollKind; ref: string; correct: number[] }) {
  await sql()`
    insert into polls (poll_id, user_id, day, kind, ref, correct)
    values (${p.pollId}, ${p.userId}, ${p.day}::date, ${p.kind}, ${p.ref}, ${p.correct}::int[])
    on conflict do nothing`;
}

/** Records the answer once; returns the poll if this was its first answer. */
export async function answerPoll(pollId: string, userId: number, chosen: number[]) {
  const [row] = await sql()`
    update polls set answered = (correct = ${chosen}::int[])
    where poll_id = ${pollId} and user_id = ${userId} and answered is null
    returning kind, ref, answered, day`;
  return row ? { kind: row.kind as PollKind, ref: row.ref as string, correct: Boolean(row.answered), day: String(row.day) } : null;
}

/** Share of correct quiz answers per exam skill over the last `days` days. */
export async function pollStats(userId: number, days: number) {
  const rows = await sql()`
    select kind, count(*)::int as total, count(*) filter (where answered)::int as right_answers
    from polls where user_id = ${userId} and answered is not null and created_at > now() - make_interval(days => ${days})
    group by kind`;
  return rows.map((r) => ({ kind: r.kind as PollKind, total: r.total as number, right: r.right_answers as number }));
}

// ---- answers -------------------------------------------------------------

export async function saveAnswer(a: {
  userId: number;
  day: string;
  task: string;
  kind: 'voice' | 'text' | 'photo';
  answerText: string;
  feedback: unknown;
}): Promise<number> {
  const [row] = await sql()`
    insert into answers (user_id, day, task, kind, answer_text, feedback)
    values (${a.userId}, ${a.day}::date, ${a.task}, ${a.kind}, ${a.answerText}, ${JSON.stringify(a.feedback)}::jsonb)
    returning id`;
  return Number(row!.id);
}

export async function getAnswer(id: number, userId: number): Promise<{ task: string; answerText: string; feedback: any } | null> {
  const [row] = await sql()`select task, answer_text, feedback from answers where id = ${id} and user_id = ${userId}`;
  return row ? { task: row.task, answerText: row.answer_text ?? '', feedback: row.feedback } : null;
}

export async function answerStats(userId: number, days: number) {
  const [row] = await sql()`
    select count(*)::int as total, count(distinct day)::int as days
    from answers where user_id = ${userId} and task <> 'chat' and kind <> 'skip' and created_at > now() - make_interval(days => ${days})`;
  return { total: row?.total ?? 0, days: row?.days ?? 0 };
}

/** Average score (0–1) and count per task id ('grammar', 'writing', 'speaking', 'news'). */
export async function scoresByTask(userId: number, days: number): Promise<Map<string, { avg: number; n: number }>> {
  const rows = await sql()`
    select task, avg((feedback->>'score')::float) as avg, count(*)::int as n
    from answers
    where user_id = ${userId} and created_at > now() - make_interval(days => ${days})
      and jsonb_typeof(feedback->'score') = 'number'
    group by task`;
  return new Map(rows.map((r) => [r.task as string, { avg: Number(r.avg), n: r.n as number }]));
}

/** Recent error categories, to tailor tips (“your frequent mistakes”). */
export async function recentErrorTypes(userId: number, days: number): Promise<{ type: string; n: number }[]> {
  const rows = await sql()`
    select c->>'type' as type, count(*)::int as n
    from answers, jsonb_array_elements(coalesce(feedback->'corrections', '[]'::jsonb)) as c
    where user_id = ${userId} and created_at > now() - make_interval(days => ${days}) and c ? 'type'
    group by 1 order by 2 desc limit 5`;
  return rows.map((r) => ({ type: r.type as string, n: r.n as number }));
}

/** Everything the learner did on `day`, for the daily summary. */
export async function dayActivity(userId: number, day: string) {
  const answers = await sql()`
    select task, kind, feedback from answers
    where user_id = ${userId} and day = ${day}::date and task <> 'chat' and kind <> 'skip'
    order by id`;
  const polls = await sql()`
    select kind, count(*)::int as total, count(*) filter (where answered)::int as right_answers
    from polls where user_id = ${userId} and day = ${day}::date and answered is not null
    group by kind`;
  const [chat] = await sql()`
    select count(*)::int as n from answers where user_id = ${userId} and day = ${day}::date and task = 'chat'`;
  return {
    answers: answers.map((r) => ({ task: r.task as string, kind: r.kind as string, feedback: r.feedback as any })),
    polls: polls.map((r) => ({ kind: r.kind as PollKind, total: r.total as number, right: r.right_answers as number })),
    chats: (chat?.n as number) ?? 0,
  };
}

// ---- chat memory ---------------------------------------------------------

export async function addChatMessage(userId: number, role: 'user' | 'model', text: string) {
  await sql()`insert into chat_messages (user_id, role, text) values (${userId}, ${role}, ${text.slice(0, 4000)})`;
}

/** The last `limit` turns, oldest first, from the last 6 hours (older talk is a new conversation). */
export async function recentChat(userId: number, limit: number): Promise<{ role: 'user' | 'model'; text: string }[]> {
  const rows = await sql()`
    select role, text from chat_messages
    where user_id = ${userId} and created_at > now() - interval '6 hours'
    order by id desc limit ${limit}`;
  return rows.reverse().map((r) => ({ role: r.role, text: r.text }));
}
