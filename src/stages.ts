import { GrammyError, InlineKeyboard, InputFile, type Api } from 'grammy';
import type { VoiceClip } from './audio.js';
import { config } from './config.js';
import {
  claimDelivery,
  cleanupOldRows,
  doneTasks,
  getLesson,
  getMediaFileId,
  getNews,
  hasDelivery,
  pauseInactiveUsers,
  recordSkip,
  saveMediaFileId,
  saveNews,
  savePoll,
  saveTaskMessage,
  setPending,
  setStatus,
  STAGES,
  taskMessageId,
  usersMissing,
  type Pending,
  type PollKind,
  type Stage,
  type User,
} from './db.js';
import {
  grammarMessage,
  grammarQuizIntro,
  listeningMessage,
  newsMessage,
  newsScript,
  nowOpenNote,
  queuedNote,
  readingMessage,
  readingQuizIntro,
  reviewIntro,
  summaryMessage,
  taskMessage,
  TEXT,
  wordsMessage,
  wordsScript,
} from './format.js';
import { speak, speakDialogue } from './gemini.js';
import { addDays, ensureLesson, findTask, today } from './lesson.js';
import { TASKS_BY_STAGE, type Lesson, type OpenTask, type QuizItem } from './lesson-types.js';
import { generateDigest, type NewsDigest } from './news.js';
import { enqueue } from './queue.js';
import { addLessonWords, dueReviewQuiz, postponeAsked } from './srs.js';
import { daySummary } from './summary.js';

// Delivery-style hints for the TTS models (sustained style; the text itself is read verbatim).
const STYLE = {
  words: 'wyraźnie i powoli, jak lektor w kursie językowym, z pauzami',
  reading: 'spokojnie, wyraźnie, trochę wolniej niż zwykle, jak lektor audiobooka',
  dialogue: 'naturalna rozmowa w normalnym tempie, jak w nagraniu egzaminacyjnym',
  news: 'jak spiker radiowy, spokojnie i wyraźnie, trochę wolniej niż zwykle',
  model: 'naturalnie i wyraźnie, trochę wolniej niż zwykle',
};

export function humanDay(day: string): string {
  return new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${day}T12:00:00Z`),
  );
}

/** Sends HTML (split if long); returns the id of the last message. */
export async function sendHtml(api: Api, chatId: number, html: string, reply_markup?: InlineKeyboard): Promise<number> {
  const pieces = splitMessage(html);
  let last = 0;
  for (const [i, piece] of pieces.entries()) {
    const msg = await api.sendMessage(chatId, piece, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: i === pieces.length - 1 ? reply_markup : undefined,
    });
    last = msg.message_id;
  }
  return last;
}

/** Splits a long HTML message on blank lines (never inside a tag pair) so each piece fits Telegram's 4096 chars. */
export function splitMessage(html: string, max = 4000): string[] {
  if (html.length <= max) return [html];
  const out: string[] = [];
  let cur = '';
  for (const block of html.split('\n\n')) {
    const next = cur ? `${cur}\n\n${block}` : block;
    if (next.length > max && cur) {
      out.push(cur);
      cur = block;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out.flatMap((piece) => cutLong(piece, max));
}

/** Cuts an oversized block at the last line break before `max` (or hard at `max` if there is none). */
function cutLong(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const nl = rest.lastIndexOf('\n', max);
    const cut = nl > 0 ? nl : max;
    out.push(rest.slice(0, cut));
    rest = rest.slice(nl > 0 ? cut + 1 : cut);
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Sends a generated voice clip. TTS runs once per clip: after the first upload the
 * Telegram file_id is stored and reused for every other learner. Returns false if TTS failed.
 */
export async function sendClip(
  api: Api,
  chatId: number,
  key: string,
  make: () => Promise<VoiceClip>,
  extra: { caption?: string; reply_markup?: InlineKeyboard } = {},
): Promise<boolean> {
  const other = { ...extra, parse_mode: 'HTML' as const };
  const cached = await getMediaFileId(key);
  if (cached) {
    await api.sendVoice(chatId, cached, other);
    return true;
  }
  await api.sendChatAction(chatId, 'record_voice').catch(() => {});
  let clip: VoiceClip;
  try {
    clip = await make();
  } catch (error) {
    console.warn(`TTS failed for ${key}`, String(error).slice(0, 300));
    return false;
  }
  const msg = await api.sendVoice(chatId, new InputFile(clip.bytes, clip.filename), { ...other, duration: clip.seconds });
  const fileId = msg.voice?.file_id ?? (msg as { audio?: { file_id: string } }).audio?.file_id;
  if (fileId) await saveMediaFileId(key, fileId);
  return true;
}

/** A one-off clip that is not cached (the corrected version of an answer). */
export async function sendModelAnswerVoice(api: Api, chatId: number, text: string, replyTo?: number) {
  const clip = await speak(text, STYLE.model, 'poprawna-wersja');
  await api.sendVoice(chatId, new InputFile(clip.bytes, clip.filename), {
    duration: clip.seconds,
    reply_parameters: replyTo ? { message_id: replyTo, allow_sending_without_reply: true } : undefined,
  });
}

/** Sends quiz polls (checked instantly by Telegram) and remembers them to score the answers. */
export async function sendQuiz(api: Api, user: User, day: string, kind: PollKind, items: (QuizItem & { word?: string })[]) {
  for (const q of items) {
    const msg = await api.sendPoll(user.id, q.question, q.options, {
      type: 'quiz',
      is_anonymous: false, // needed to receive poll_answer updates
      correct_option_ids: [q.correct],
      explanation: q.explanation || undefined,
    });
    await savePoll({ pollId: msg.poll.id, userId: user.id, day, kind, ref: q.word ?? q.id, correct: [q.correct] });
  }
}

// ---- open tasks ------------------------------------------------------------
//
// Tasks of a day run in order (grammar → writing → speaking). Each is answerable as
// long as it is open: the learner can do them all in the evening. A task arriving
// while an earlier one is still open does not take its place — it waits in line, and
// the learner can still answer it right away by replying to its message.

export function stageOfTask(task: OpenTask): Stage {
  return TASKS_BY_STAGE.evening.includes(task.part) ? 'evening' : 'reading';
}

/** The first task of the day that is delivered and neither answered nor skipped. */
export async function nextOpenTask(lesson: Lesson, userId: number): Promise<OpenTask | null> {
  const done = await doneTasks(userId, lesson.day);
  const delivered = new Map<Stage, boolean>();
  for (const task of lesson.tasks) {
    if (done.has(task.id)) continue;
    const stage = stageOfTask(task);
    if (!delivered.has(stage)) delivered.set(stage, await hasDelivery(userId, lesson.day, stage));
    if (delivered.get(stage)) return task;
  }
  return null;
}

/** The open lesson task that the learner's plain messages currently answer, if it is still open. */
async function openPendingTask(pending: Pending | null, userId: number): Promise<OpenTask | null> {
  if (!pending) return null;
  const lesson = await getLesson(pending.day);
  const task = lesson && findTask(lesson, pending.taskId);
  if (!task || pending.day < addDays(today(), -1)) return null;
  return (await doneTasks(userId, pending.day)).has(task.id) ? null : task;
}

/** Whether a new task may become the open one (no earlier lesson task is still waiting). */
export async function canActivate(user: User): Promise<boolean> {
  return !(await openPendingTask(user.pending, user.id));
}

export function taskKeyboard(day: string, taskId: string) {
  return new InlineKeyboard().text('Pomiń', `skip:${day}:${taskId}`);
}

/**
 * Shows a task. With `activate` it becomes the one plain messages answer;
 * otherwise (an earlier task is still open) it is shown as queued.
 */
export async function startTask(api: Api, user: User, lesson: Lesson, taskId: string, opts: { activate: boolean; note?: string }) {
  const task = findTask(lesson, taskId);
  if (!task) return;
  const messageId = await sendHtml(api, user.id, taskMessage(task, opts.note), taskKeyboard(lesson.day, taskId));
  await saveTaskMessage(user.id, messageId, lesson.day, taskId);
  if (opts.activate) {
    await setPending(user.id, { day: lesson.day, taskId });
    user.pending = { day: lesson.day, taskId };
  }
}

/**
 * Shows all open tasks of a stage at once (the writing task right under the grammar one,
 * not hidden until grammar is done). The first becomes the open one unless an earlier
 * task of the day is still waiting; the others are queued and answerable by reply.
 */
async function offerStageTasks(api: Api, user: User, lesson: Lesson, stage: 'reading' | 'evening') {
  const done = await doneTasks(user.id, lesson.day);
  const tasks = lesson.tasks.filter((t) => TASKS_BY_STAGE[stage].includes(t.part) && !done.has(t.id));
  const open = await openPendingTask(user.pending, user.id);
  let ahead = open && user.pending?.day === lesson.day && stageOfTask(open) !== stage ? open : null;
  for (const task of tasks) {
    if (ahead) await startTask(api, user, lesson, task.id, { activate: false, note: queuedNote(ahead.title) });
    else await startTask(api, user, lesson, task.id, { activate: true });
    ahead = task;
  }
}

/** Makes a task the open one: points at its message if it was already shown, else shows it. */
async function openTask(api: Api, user: User, lesson: Lesson, task: OpenTask) {
  const shown = await taskMessageId(user.id, lesson.day, task.id);
  if (!shown) {
    await startTask(api, user, lesson, task.id, { activate: true });
    return;
  }
  await setPending(user.id, { day: lesson.day, taskId: task.id });
  user.pending = { day: lesson.day, taskId: task.id };
  await api.sendMessage(user.id, nowOpenNote(task.title), {
    parse_mode: 'HTML',
    reply_parameters: { message_id: shown, allow_sending_without_reply: true },
    reply_markup: taskKeyboard(lesson.day, task.id),
  });
}

/** Moves on after a task (answered → “Next”, or skipped). Ends the day with a summary. */
export async function advanceTask(api: Api, user: User, day: string, taskId: string, skipped: boolean) {
  if (skipped) await recordSkip(user.id, day, taskId);
  const lesson = await getLesson(day);
  const next = lesson ? await nextOpenTask(lesson, user.id) : null;
  if (lesson && next) {
    await openTask(api, user, lesson, next);
    return;
  }
  await setPending(user.id, null);
  const allDone = lesson ? (await doneTasks(user.id, day)).size >= lesson.tasks.length : true;
  if (!allDone) {
    await sendHtml(api, user.id, TEXT.tasksDone);
    return;
  }
  await sendHtml(api, user.id, TEXT.eveningDone);
  await sendSummary(api, user, day, lesson);
}

// ---- summary ---------------------------------------------------------------

/** The end-of-day summary, once per day (the morning run sends yesterday's if it was missed). */
export async function sendSummary(api: Api, user: User, day: string, lesson: Lesson | null, opts: { force?: boolean } = {}): Promise<boolean> {
  if (!opts.force && !(await claimDelivery(user.id, day, 'summary'))) return false;
  await api.sendChatAction(user.id, 'typing').catch(() => {});
  try {
    const summary = await daySummary(user.id, day, lesson);
    if (!summary) return false;
    await sendHtml(api, user.id, summaryMessage(summary.facts, summary.text));
    return true;
  } catch (error) {
    console.warn(`summary for ${user.id} failed`, String(error).slice(0, 300));
    return false;
  }
}

// ---- news ------------------------------------------------------------------

export async function ensureNews(day: string, deadline?: number): Promise<NewsDigest> {
  const existing = await getNews(day);
  if (existing) return existing;
  const digest = await generateDigest(day, deadline);
  await saveNews(digest);
  return (await getNews(day)) ?? digest;
}

// ---- stages ----------------------------------------------------------------

/** Midnight in Warsaw is 22:00–23:00 UTC the day before; 2 h before UTC midnight is safely “tomorrow”. */
function startOfDay(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 2 * 3600_000);
}

export async function sendReviews(api: Api, user: User, lesson: Lesson | null, now = new Date()): Promise<number> {
  const quiz = await dueReviewQuiz(user.id, lesson?.words ?? [], now);
  if (!quiz.length) return 0;
  await sendHtml(api, user.id, reviewIntro(quiz.length));
  await sendQuiz(api, user, today(now), 'review', quiz);
  await postponeAsked(user.id, quiz.map((q) => q.word), now);
  return quiz.length;
}

export async function sendMorning(api: Api, user: User, lesson: Lesson) {
  await sendHtml(api, user.id, wordsMessage(lesson));
  await sendClip(api, user.id, `${lesson.day}:words`, () => speak(wordsScript(lesson), STYLE.words, 'slowa-dnia'), {
    caption: '🦜 Powtarzaj za lektorem',
  });
  await sendHtml(api, user.id, grammarMessage(lesson));
  await sendReviews(api, user, lesson);
  await addLessonWords(user.id, lesson.words, startOfDay(addDays(lesson.day, 1)));
}

export async function sendNews(api: Api, user: User, digest: NewsDigest) {
  await sendHtml(api, user.id, newsMessage(digest, humanDay(digest.day)));
  await sendClip(api, user.id, `${digest.day}:news`, () => speak(newsScript(digest), STYLE.news, 'wiadomosci'), {
    caption: '🦜 Czytaj wiadomości razem z lektorem',
  });
}

export async function sendReading(api: Api, user: User, lesson: Lesson) {
  await sendHtml(api, user.id, readingMessage(lesson));
  await sendClip(
    api,
    user.id,
    `${lesson.day}:reading`,
    () => speak(`${lesson.reading.title}. <long pause> ${lesson.reading.text}`, STYLE.reading, 'czytanie'),
    { caption: '🦜 Czytaj razem z lektorem' },
  );
  if (lesson.reading.quiz.length) {
    await sendHtml(api, user.id, readingQuizIntro(lesson.reading.quiz.length));
    await sendQuiz(api, user, lesson.day, 'reading', lesson.reading.quiz);
  }
  if (lesson.grammar.quiz.length) {
    await sendHtml(api, user.id, grammarQuizIntro(lesson));
    await sendQuiz(api, user, lesson.day, 'grammar', lesson.grammar.quiz);
  }
  await offerStageTasks(api, user, lesson, 'reading');
}

export async function sendEvening(api: Api, user: User, lesson: Lesson) {
  await sendHtml(api, user.id, listeningMessage(lesson));
  // The transcript button sits right under the player, so it is easy to find for the second listen.
  const transcript = new InlineKeyboard().text('🦜 Pokaż transkrypcję', `transcript:${lesson.day}`);
  const ok = await sendClip(
    api,
    user.id,
    `${lesson.day}:listening`,
    () => speakDialogue(lesson.listening.turns, STYLE.dialogue, 'sluchanie'),
    { caption: 'Najpierw bez tekstu. Potem transkrypcja 🦜 i słuchamy razem.', reply_markup: transcript },
  );
  if (!ok) {
    await sendHtml(api, user.id, '👾 Nie udało się przygotować nagrania. Przeczytaj transkrypcję i odpowiedz na pytania.', transcript);
  }
  if (lesson.listening.quiz.length) await sendQuiz(api, user, lesson.day, 'listening', lesson.listening.quiz);
  await offerStageTasks(api, user, lesson, 'evening');
}

export async function sendStage(api: Api, user: User, stage: Stage, content: { lesson?: Lesson; news?: NewsDigest }) {
  if (stage === 'news') {
    if (content.news) await sendNews(api, user, content.news);
    return;
  }
  const lesson = content.lesson;
  if (!lesson) return;
  if (stage === 'morning') await sendMorning(api, user, lesson);
  else if (stage === 'reading') await sendReading(api, user, lesson);
  else await sendEvening(api, user, lesson);
}

/** What a cron job does: one part of the day, a late catch-up of all parts, or tomorrow's lesson. */
export type CronRun = Stage | 'catchup' | 'prepare';

/**
 * Time a lesson generation may need (usually 1–4 minutes). Content that is not the run's
 * own (an earlier missed part, tomorrow's lesson) is only made with this much time left,
 * so it never cuts off today's sends: a later run makes it instead.
 */
const GENERATION_MS = 200_000;

type Content = { lesson?: Lesson; news?: NewsDigest };
const contentKind = (stage: Stage) => (stage === 'news' ? 'news' : 'lesson');

/**
 * Cron entry point. A run sends its part of the day to every active learner who hasn't had
 * it, and also any earlier part of the day that is still missing: a run that failed or was
 * cut off by the time limit (a slow generation) is made up by the next one, and the late
 * `catchup` run sends whatever is left. Deliveries are claimed per learner and part, so
 * runs can repeat safely.
 */
export async function runScheduledStage(api: Api, run: CronRun, deadline: number) {
  const day = today();
  const report = { day, run, sent: 0, failed: 0, skipped: 0, paused: 0, summaries: 0, missing: [] as string[], prepared: false };

  if (run === 'prepare') {
    report.prepared = await prepareLesson(addDays(day, 1), deadline);
    return report;
  }

  if (run === 'morning') {
    await cleanupOldRows();
    for (const user of await pauseInactiveUsers(config.inactiveDaysBeforePause)) {
      report.paused++;
      await api
        .sendMessage(user.id, TEXT.inactivePause, { reply_markup: new InlineKeyboard().text('🐻 Wracam', 'resume') })
        .catch((e) => console.warn(`pause notice to ${user.id} failed`, e));
    }
  }

  const due = run === 'catchup' ? STAGES : STAGES.slice(0, STAGES.indexOf(run) + 1);
  const own = run === 'news' ? 'news' : 'lesson';
  const content: Content = {};
  const load = async (kind: 'lesson' | 'news', generate: boolean) => {
    if (content[kind]) return;
    try {
      if (kind === 'news') content.news = (generate ? await ensureNews(day, deadline) : await getNews(day)) ?? undefined;
      else content.lesson = (generate ? await ensureLesson(day, deadline) : await getLesson(day)) ?? undefined;
    } catch (error) {
      console.error(`${kind} content for ${day} failed`, error);
    }
  };

  // Yesterday's summary for those who didn't finish the day (it goes before the new words).
  const yesterday = addDays(day, -1);
  let yesterdayLesson: Lesson | null | undefined;

  const deliver = async () => {
    for (const { user, missing } of await usersMissing(day, due)) {
      for (const stage of missing) {
        if (!content[contentKind(stage)]) continue;
        if (Date.now() > deadline) {
          report.skipped++;
          continue;
        }
        if (!(await claimDelivery(user.id, day, stage))) continue;
        try {
          if (stage === 'morning') {
            yesterdayLesson ??= await getLesson(yesterday);
            if (await sendSummary(api, user, yesterday, yesterdayLesson)) report.summaries++;
          }
          await sendStage(api, user, stage, content);
          report.sent++;
        } catch (error) {
          report.failed++;
          if (error instanceof GrammyError && error.error_code === 403) {
            await setStatus(user.id, 'blocked');
            break;
          }
          console.error(`sending ${stage} to ${user.id} failed`, error);
        }
      }
    }
  };

  const waiting = await usersMissing(day, due);
  const needs = new Set(waiting.flatMap((w) => w.missing.map(contentKind)));
  if (needs.size) {
    // 1. This run's own part, generated now if no earlier run made it; earlier parts whose content exists.
    if (needs.has(own)) await load(own, true);
    for (const kind of needs) await load(kind, false);
    await deliver();
    // 2. Content an earlier run failed to make, if there is still time; then those parts too.
    //    (Not this run's own content: it was just tried, and the next run tries again.)
    const late = [...needs].filter((kind) => kind !== own && !content[kind]);
    for (const kind of late) if (Date.now() < deadline - GENERATION_MS) await load(kind, true);
    if (late.some((kind) => content[kind])) await deliver();
    report.missing = [...needs].filter((kind) => !content[kind]);
  }

  if (report.skipped) console.warn('time budget reached, the next run sends the rest', report);
  if (run === 'evening' || run === 'catchup') {
    // A second and third chance for tomorrow's lesson (the `prepare` run makes it first).
    report.prepared = await prepareLesson(addDays(day, 1), deadline);
  }
  return report;
}

/** Makes `day`'s lesson ahead of time, so the morning run only has to send it. */
async function prepareLesson(day: string, deadline: number): Promise<boolean> {
  if (await getLesson(day)) return true;
  if (Date.now() > deadline - GENERATION_MS) return false;
  try {
    await ensureLesson(day, deadline);
    return true;
  } catch (error) {
    console.error(`preparing the lesson for ${day} failed`, error);
    return false;
  }
}

// ---- trying again between the cron runs --------------------------------------
//
// Each cron job runs once a day (Hobby), so a run that could not finish queues another
// try: every hour for a lesson nobody is waiting for yet, sooner for parts of today.

const LESSON_RETRY_S = 60 * 60;
const TODAY_RETRY_S = 15 * 60;
/** Learners who did not fit into the time limit: go on right away. */
const CONTINUE_S = 60;

/** The UTC hour from which each part of the day may be sent (the cron hours in vercel.json). */
const STAGE_HOURS: Record<Stage, number> = { morning: 6, news: 11, reading: 14, evening: 18 };
/** After this UTC hour nothing more is sent today. */
const LAST_SEND_HOUR = 21;

type RunReport = Awaited<ReturnType<typeof runScheduledStage>>;

/** Queues another try for what a run left undone. */
export async function planRetries(report: RunReport, now = new Date()) {
  if (report.skipped) await queueDay(report.day, CONTINUE_S, now);
  else if (report.missing.length) await queueDay(report.day, TODAY_RETRY_S, now);
  const preparing = report.run === 'prepare' || report.run === 'evening' || report.run === 'catchup';
  if (preparing && !report.prepared) await queueDay(addDays(report.day, 1), LESSON_RETRY_S, now);
}

/** The key has the time slot of the try, so several runs asking for the same day make one try, not many. */
async function queueDay(day: string, delay: number, now: Date) {
  const slot = Math.floor((now.getTime() / 1000 + delay) / delay);
  await enqueue({ type: 'day', day }, delay, `day:${day}:${delay}:${slot}`);
}

/** A queued try: makes the day's lesson and, once the day has begun, sends the parts that are due. */
export async function retryDay(api: Api, day: string, deadline: number, now = new Date()) {
  // UTC like the cron hours: just after midnight in Warsaw it is still the evening before.
  const utcDay = now.toISOString().slice(0, 10);
  const hour = now.getUTCHours();
  if (day < utcDay || (day === utcDay && hour >= LAST_SEND_HOUR)) return; // too late for that day
  const due = day === utcDay ? STAGES.filter((s) => STAGE_HOURS[s] <= hour).at(-1) : undefined;
  if (!due) {
    if (!(await prepareLesson(day, deadline))) await queueDay(day, LESSON_RETRY_S, now);
    return;
  }
  const report = await runScheduledStage(api, due, deadline);
  await planRetries(report, now);
  console.log('retry done', report);
}
