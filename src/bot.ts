import { autoRetry } from '@grammyjs/auto-retry';
import { Bot, InlineKeyboard, type Context } from 'grammy';
import type { Update } from 'grammy/types';
import { chat } from './chat.js';
import { config } from './config.js';
import { EXAM_PARTS } from './content/exam.js';
import {
  answerPoll,
  answerStats,
  cardStats,
  claimDelivery,
  claimUpdate,
  createUser,
  getAnswer,
  getLesson,
  getNews,
  getUser,
  pollStats,
  recentErrorTypes,
  saveAnswer,
  scoresByTask,
  setPending,
  setStatus,
  taskForMessage,
  touchUser,
  useCheck,
  type Stage,
  type User,
} from './db.js';
import {
  busyLaterText,
  busySorryText,
  busyText,
  chatMessage,
  esc,
  feedbackMessage,
  progressMessage,
  TEXT,
  transcriptMessage,
  type PartStat,
} from './format.js';
import { ModelsBusyError } from './gemini.js';
import { addDays, ensureLesson, findTask, today } from './lesson.js';
import type { Lesson, OpenTask } from './lesson-types.js';
import { enqueue, type Job } from './queue.js';
import { explainFeedback, reviewAnswer, type Feedback, type Incoming } from './review.js';
import { rateCard } from './srs.js';
import {
  advanceTask,
  canActivate,
  ensureNews,
  humanDay,
  nextOpenTask,
  sendHtml,
  sendModelAnswerVoice,
  sendReviews,
  sendStage,
  sendSummary,
} from './stages.js';

type Ctx = Context & { user?: User };

const MAX_VOICE_SECONDS = 180;
/** An open task stays answerable for this many days (yesterday's homework is fine). */
const PENDING_DAYS = 2;

const todayKeyboard = () =>
  new InlineKeyboard()
    .text('🐓 Słowa i gramatyka', 'open:morning')
    .row()
    .text('🐙 Wiadomości', 'open:news')
    .text('🐘 Powtórka', 'reviews')
    .row()
    .text('🐛 Czytanie i pisanie', 'open:reading')
    .row()
    .text('🦇 Słuchanie i mówienie', 'open:evening')
    .row()
    .text('🦉 Podsumowanie dnia', 'summary');

/** Gets today's content for a stage, telling the learner to wait if it has to be generated first. */
async function contentFor(ctx: Ctx, stage: Stage): Promise<{ lesson?: Lesson; news?: Awaited<ReturnType<typeof ensureNews>> } | null> {
  const day = today();
  if (stage === 'news') {
    const existing = await getNews(day);
    if (existing) return { news: existing };
  } else {
    const existing = await getLesson(day);
    if (existing) return { lesson: existing };
  }
  const note = await ctx.reply(stage === 'news' ? TEXT.preparingNews : TEXT.preparing);
  try {
    return stage === 'news' ? { news: await ensureNews(day) } : { lesson: await ensureLesson(day) };
  } catch (error) {
    console.error(`${stage} content failed`, error);
    await ctx.reply(stage === 'news' ? TEXT.newsFailed : TEXT.lessonFailed);
    return null;
  } finally {
    await ctx.api.deleteMessage(note.chat.id, note.message_id).catch(() => {});
  }
}

async function openStage(ctx: Ctx, user: User, stage: Stage) {
  const content = await contentFor(ctx, stage);
  if (!content) return;
  await claimDelivery(user.id, today(), stage); // so the scheduled run doesn't send it again
  await sendStage(ctx.api, user, stage, content);
}

async function downloadFile(ctx: Ctx, fileId: string): Promise<Uint8Array> {
  const file = await ctx.api.getFile(fileId);
  const res = await fetch(`https://api.telegram.org/file/bot${config.telegramToken}/${file.file_path}`);
  if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

type Raw =
  | { kind: 'text'; text: string }
  | { kind: 'voice' | 'photo'; fileId: string; mimeType: string; caption?: string };

type Target = { task: OpenTask; lesson: Lesson | null; day: string; viaReply: boolean };

type TaskRef = { day: string; taskId: string; viaReply: boolean };

async function resolveTask(ref: TaskRef | null): Promise<Target | null> {
  const lesson = ref && (await getLesson(ref.day));
  const task = lesson ? findTask(lesson, ref.taskId) : undefined;
  return ref && task && lesson ? { task, lesson, day: ref.day, viaReply: ref.viaReply } : null;
}

/**
 * The task a message answers: the task message it replies to (any task of the last
 * days, so tasks can be done later or all in the evening), else the open task.
 */
async function targetRef(ctx: Ctx, user: User): Promise<TaskRef | null> {
  const repliedTo = ctx.msg?.reply_to_message;
  if (repliedTo && repliedTo.from?.id === ctx.me.id) {
    const ref = await taskForMessage(user.id, repliedTo.message_id);
    if (ref) return { ...ref, viaReply: true };
  }
  const p = user.pending;
  if (!p || p.day < addDays(today(), -PENDING_DAYS + 1)) return null;
  return { ...p, viaReply: false };
}

function feedbackKeyboard(answerId: number, fb: Feedback | null, next: { day: string; taskId: string; last: boolean } | null) {
  const kb = new InlineKeyboard();
  if (fb?.improved && !fb.items.length) kb.text('🦜 Posłuchaj', `say:${answerId}`);
  if (fb && (fb.corrections.length || fb.items.some((i) => !i.ok))) kb.text('🦉 Wyjaśnij', `explain:${answerId}`);
  if (next) kb.row().text(next.last ? 'Koniec 🦖' : 'Dalej 🐾', `next:${next.day}:${next.taskId}`);
  return kb;
}

/** After this long without a result the learner is told that the bot is busy. */
const BUSY_NOTE_MS = 25_000;
/** How long the models are tried: right away, and in the second try from the queue. */
const FIRST_TRY_MS = 120_000;
const SECOND_TRY_MS = 240_000;
const SECOND_TRY_DELAY_S = 5 * 60;
/** Someone is waiting: ask the next model soon if one is slow. */
const ANSWER_HEDGE_MS = 20_000;

/** Updates that come back from the queue for a second try. */
const secondTries = new WeakMap<Update, Extract<Job, { type: 'answer' }>>();

/** The second try of a message that the models could not check (see handleMessage). */
export async function retryAnswer(bot: Bot<Ctx>, job: Extract<Job, { type: 'answer' }>) {
  secondTries.set(job.update, job);
  await bot.handleUpdate(job.update);
}

/** The “I'm busy” message: sent only if the result takes long, removed when it is there. */
function busyNote(ctx: Ctx, existing: number | null) {
  const reply_parameters = { message_id: ctx.msg!.message_id, allow_sending_without_reply: true };
  let id: Promise<number | null> = Promise.resolve(existing);
  const send = (text: string) =>
    ctx.reply(text, { reply_parameters }).then(
      (m) => m.message_id,
      () => null,
    );
  const timer = existing ? undefined : setTimeout(() => (id = send(busyText())), BUSY_NOTE_MS);
  return {
    async remove() {
      clearTimeout(timer);
      const noteId = await id;
      if (noteId) await ctx.api.deleteMessage(ctx.chat!.id, noteId).catch(() => {});
    },
    /** Says that the second try comes in a few minutes; returns the message id. */
    async later(): Promise<number | null> {
      await this.remove();
      return send(busyLaterText());
    },
  };
}

/**
 * The core loop: an answer (or a free message) → Gemini → feedback with next-step buttons.
 * If the models are overloaded, the learner is told so, the message is tried again from the
 * queue after 5 minutes, and only then does the bot give up and ask to send it again later.
 */
async function handleMessage(ctx: Ctx, user: User, raw: Raw) {
  const day = today();
  const second = secondTries.get(ctx.update);
  if (!second) {
    if (!(await useCheck(user.id, day))) {
      await ctx.reply(TEXT.limitReached);
      return;
    }
    await ctx.react('👀').catch(() => {});
  }
  await ctx.replyWithChatAction('typing').catch(() => {});
  const replyTo = { message_id: ctx.msg!.message_id, allow_sending_without_reply: true };
  const note = busyNote(ctx, second?.noteId ?? null);
  // The queue may deliver a job twice; only one delivery gets to answer. (Update ids are positive, so the negative one is free.)
  let claimed = !second;
  const claim = async () => (claimed ||= await claimUpdate(-ctx.update.update_id));
  // The open task may change while the message waits, so the second try keeps the first one's target.
  const ref = second ? second.target : await targetRef(ctx, user);

  try {
    const incoming: Incoming =
      raw.kind === 'text'
        ? { kind: 'text', text: raw.text.normalize('NFC') }
        : { kind: raw.kind, data: await downloadFile(ctx, raw.fileId), mimeType: raw.mimeType };
    const caption = raw.kind === 'text' ? undefined : raw.caption;
    const fallback = { hedgeMs: ANSWER_HEDGE_MS, deadline: Date.now() + (second ? SECOND_TRY_MS : FIRST_TRY_MS) };

    const pending = await resolveTask(ref);
    if (pending) {
      const fb = await reviewAnswer({ task: pending.task, lesson: pending.lesson, incoming, fallback });
      if (fb.isAnswer) {
        if (!(await claim())) return;
        const answerId = await saveAnswer({
          userId: user.id,
          day: pending.day,
          task: pending.task.id,
          kind: incoming.kind,
          answerText: fb.transcript,
          feedback: fb,
        });
        // A task answered by replying becomes the open one, unless an earlier task is still waiting.
        if (pending.viaReply && user.pending?.taskId !== pending.task.id && (await canActivate(user))) {
          await setPending(user.id, { day: pending.day, taskId: pending.task.id });
        }
        const nextOpen = pending.lesson ? await nextOpenTask(pending.lesson, user.id) : null;
        let text = feedbackMessage(fb, incoming.kind, pending.task);
        if (pending.task.voice && incoming.kind !== 'voice') text += `\n\n${TEXT.speakingByText}`;
        text += `\n\n${TEXT.skipHint}`;
        const next = { day: pending.day, taskId: pending.task.id, last: !nextOpen };
        await note.remove();
        await ctx.reply(text, { parse_mode: 'HTML', reply_markup: feedbackKeyboard(answerId, fb, next), reply_parameters: replyTo, link_preview_options: { is_disabled: true } });
        return;
      }
      // Not an attempt at the task (e.g. a question): answer it as free chat; the task stays open.
    }

    const lesson = await getLesson(day);
    const reply = await chat({ userId: user.id, incoming, caption, lesson, todayHuman: humanDay(day), fallback });
    if (!(await claim())) return;
    const answerId = await saveAnswer({
      userId: user.id,
      day,
      task: 'chat',
      kind: incoming.kind,
      answerText: incoming.kind === 'text' ? incoming.text : reply.transcript,
      feedback: { improved: reply.reply, corrections: reply.corrections, items: [] },
    });
    const kb = new InlineKeyboard().text('🦜 Posłuchaj', `say:${answerId}`);
    await note.remove();
    await ctx.reply(chatMessage(reply, incoming.kind), {
      parse_mode: 'HTML',
      reply_markup: kb,
      reply_parameters: replyTo,
      link_preview_options: { is_disabled: true },
    });
  } catch (error) {
    console.error('handling message failed', error);
    if (error instanceof ModelsBusyError && !second) {
      const noteId = await note.later();
      const job: Job = { type: 'answer', update: ctx.update, target: ref, noteId };
      if (await enqueue(job, SECOND_TRY_DELAY_S, `answer:${ctx.update.update_id}`)) return;
      if (noteId) await ctx.api.deleteMessage(user.id, noteId).catch(() => {});
    }
    if (!(await claim())) return;
    await note.remove();
    await ctx.reply(error instanceof ModelsBusyError ? busySorryText() : TEXT.reviewFailed, { reply_parameters: replyTo });
  }
}

/** The day's summary on request (it is also sent after the last task and, if missed, next morning). */
async function summaryNow(ctx: Ctx, user: User) {
  const day = today();
  if (!(await useCheck(user.id, day))) {
    await ctx.reply(TEXT.limitReached);
    return;
  }
  await claimDelivery(user.id, day, 'summary'); // the morning run won't repeat it
  if (!(await sendSummary(ctx.api, user, day, await getLesson(day), { force: true }))) await ctx.reply(TEXT.noSummary);
}

async function progress(user: User): Promise<string> {
  const [polls, scores, cards, answers, errors] = await Promise.all([
    pollStats(user.id, 30),
    scoresByTask(user.id, 30),
    cardStats(user.id, new Date()),
    answerStats(user.id, 30),
    recentErrorTypes(user.id, 30),
  ]);
  const poll = (kind: string) => polls.find((p) => p.kind === kind);
  const combine = (pollKind: string | null, tasks: string[]): { share: number | null; n: number } => {
    let right = 0;
    let n = 0;
    const p = pollKind ? poll(pollKind) : undefined;
    if (p) {
      right += p.right;
      n += p.total;
    }
    for (const t of tasks) {
      const s = scores.get(t);
      if (s) {
        right += s.avg * s.n;
        n += s.n;
      }
    }
    return { share: n ? right / n : null, n };
  };
  const byPart: Record<string, { share: number | null; n: number }> = {
    listening: combine('listening', []),
    reading: combine('reading', []),
    grammar: combine('grammar', ['grammar']),
    writing: combine(null, ['writing']),
    speaking: combine(null, ['speaking', 'news']),
  };
  const parts: PartStat[] = EXAM_PARTS.map((p) => ({ name: p.name, ...byPart[p.id]! }));
  return progressMessage({ parts, cards, answers, errors });
}

export function createBot() {
  const bot = new Bot<Ctx>(config.telegramToken);
  bot.api.config.use(autoRetry({ maxRetryAttempts: 3, maxDelaySeconds: 30 }));

  // Quiz answers arrive as poll_answer updates (not tied to a chat).
  bot.on('poll_answer', async (ctx) => {
    const userId = ctx.pollAnswer.user?.id;
    if (!userId || !ctx.pollAnswer.option_ids.length) return; // an empty list = vote retracted
    await touchUser(userId); // answering quizzes counts as being active (no automatic pause)
    const result = await answerPoll(ctx.pollAnswer.poll_id, userId, ctx.pollAnswer.option_ids);
    if (result?.kind === 'review') await rateCard(userId, result.ref, result.correct);
  });

  // Only private chats: every learner gets their own feedback loop.
  const pm = bot.chatType('private');

  pm.command('start', async (ctx) => {
    const existing = await getUser(ctx.from.id);
    if (!existing && config.inviteCode && ctx.match.trim() !== config.inviteCode) {
      await ctx.reply(TEXT.inviteRequired);
      return;
    }
    await createUser(ctx.from.id, ctx.from.first_name);
    await ctx.reply(TEXT.welcome(ctx.from.first_name), { parse_mode: 'HTML', reply_markup: todayKeyboard() });
  });

  // Everything below needs a registered user.
  pm.use(async (ctx, next) => {
    const user = await getUser(ctx.from.id);
    if (!user) {
      await ctx.reply(config.inviteCode ? TEXT.inviteRequired : TEXT.startFirst);
      return;
    }
    ctx.user = user;
    await touchUser(user.id);
    await next();
  });

  pm.command(['pomoc', 'help'], (ctx) => ctx.reply(TEXT.help, { parse_mode: 'HTML' }));
  pm.command(['dzis', 'today'], (ctx) => ctx.reply(TEXT.todayMenu, { reply_markup: todayKeyboard() }));
  pm.command('egzamin', (ctx) => ctx.reply(TEXT.exam, { parse_mode: 'HTML' }));
  pm.command('postepy', async (ctx) => ctx.reply(await progress(ctx.user!), { parse_mode: 'HTML' }));
  pm.command('powtorka', async (ctx) => {
    const n = await sendReviews(ctx.api, ctx.user!, await getLesson(today()));
    if (!n) await ctx.reply(TEXT.noReviews);
  });
  pm.command('podsumowanie', (ctx) => summaryNow(ctx, ctx.user!));
  pm.command('pauza', async (ctx) => {
    await setStatus(ctx.user!.id, 'paused');
    await ctx.reply(TEXT.paused);
  });
  pm.command('wznow', async (ctx) => {
    await setStatus(ctx.user!.id, 'active');
    await ctx.reply(TEXT.resumed);
  });

  pm.callbackQuery(/^open:(morning|news|reading|evening)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await openStage(ctx, ctx.user!, ctx.match[1] as Stage);
  });

  pm.callbackQuery('reviews', async (ctx) => {
    await ctx.answerCallbackQuery();
    const n = await sendReviews(ctx.api, ctx.user!, await getLesson(today()));
    if (!n) await ctx.reply(TEXT.noReviews);
  });

  pm.callbackQuery('summary', async (ctx) => {
    await ctx.answerCallbackQuery();
    await summaryNow(ctx, ctx.user!);
  });

  // next:<day>:<taskId> — “Next”/“Finish” after an answer; skip:<day>:<taskId> — “Skip” on a task.
  pm.callbackQuery(/^(next|skip):(\d{4}-\d{2}-\d{2}):(\w+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => {}); // one tap only
    await advanceTask(ctx.api, ctx.user!, ctx.match[2]!, ctx.match[3]!, ctx.match[1] === 'skip');
  });

  // "Pomiń" under the old opinion question after the news (no longer sent): just clear it.
  pm.callbackQuery('skipnews', async (ctx) => {
    await ctx.answerCallbackQuery({ text: '🐌 OK' });
    await ctx.editMessageReplyMarkup().catch(() => {});
    if (ctx.user!.pending?.taskId === 'news') await setPending(ctx.user!.id, null);
  });

  pm.callbackQuery(/^transcript:(\d{4}-\d{2}-\d{2})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const lesson = await getLesson(ctx.match[1]!);
    if (lesson) await sendHtml(ctx.api, ctx.user!.id, transcriptMessage(lesson));
  });

  pm.callbackQuery(/^say:(\d+)$/, async (ctx) => {
    const user = ctx.user!;
    const answer = await getAnswer(Number(ctx.match[1]), user.id);
    const text: string | undefined = answer?.feedback?.improved;
    if (!text) return ctx.answerCallbackQuery();
    if (!(await useCheck(user.id, today()))) return ctx.answerCallbackQuery({ text: TEXT.limitReached, show_alert: true });
    await ctx.answerCallbackQuery({ text: '🦜 Chwileczkę…' });
    await ctx.replyWithChatAction('record_voice').catch(() => {});
    try {
      await sendModelAnswerVoice(ctx.api, user.id, text.slice(0, 3000), ctx.callbackQuery.message?.message_id);
    } catch (error) {
      console.error('model answer TTS failed', error);
      await ctx.reply(TEXT.reviewFailed);
    }
  });

  pm.callbackQuery(/^explain:(\d+)$/, async (ctx) => {
    const user = ctx.user!;
    const answer = await getAnswer(Number(ctx.match[1]), user.id);
    if (!answer?.feedback) return ctx.answerCallbackQuery();
    if (!(await useCheck(user.id, today()))) return ctx.answerCallbackQuery({ text: TEXT.limitReached, show_alert: true });
    await ctx.answerCallbackQuery({ text: '🦉 Już wyjaśniam…' });
    await ctx.replyWithChatAction('typing').catch(() => {});
    try {
      const fb = answer.feedback as Feedback;
      const itemNotes = (fb.items ?? []).filter((i) => !i.ok).map((i) => ({ original: i.given || '(brak)', better: i.correct, why: 'punkt ' + i.n, type: 'inne' }));
      const text = await explainFeedback(answer.answerText, { ...fb, corrections: [...(fb.corrections ?? []), ...itemNotes] });
      await sendHtml(ctx.api, user.id, `🦉 <b>Wyjaśnienie</b>\n\n${esc(text)}`);
    } catch (error) {
      console.error('explain failed', error);
      await ctx.reply(TEXT.reviewFailed);
    }
  });

  pm.callbackQuery('resume', async (ctx) => {
    await setStatus(ctx.user!.id, 'active');
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => {});
    await ctx.reply(TEXT.resumed);
  });

  pm.on(['message:voice', 'message:audio', 'message:video_note'], async (ctx) => {
    const media = ctx.msg.voice ?? ctx.msg.audio ?? ctx.msg.video_note!;
    if (media.duration > MAX_VOICE_SECONDS) {
      await ctx.reply(TEXT.tooLong);
      return;
    }
    const mimeType = ctx.msg.video_note ? 'video/mp4' : ((media as { mime_type?: string }).mime_type ?? 'audio/ogg');
    await handleMessage(ctx, ctx.user!, { kind: 'voice', fileId: media.file_id, mimeType, caption: ctx.msg.caption });
  });

  pm.on('message:photo', async (ctx) => {
    const photo = ctx.msg.photo.at(-1)!; // the largest size
    await handleMessage(ctx, ctx.user!, { kind: 'photo', fileId: photo.file_id, mimeType: 'image/jpeg', caption: ctx.msg.caption });
  });

  pm.on('message:document', async (ctx) => {
    const doc = ctx.msg.document;
    if (!doc.mime_type?.startsWith('image/') || (doc.file_size ?? 0) > 15_000_000) {
      await ctx.reply(TEXT.unsupported);
      return;
    }
    await handleMessage(ctx, ctx.user!, { kind: 'photo', fileId: doc.file_id, mimeType: doc.mime_type, caption: ctx.msg.caption });
  });

  pm.on('message:text', async (ctx) => {
    const text = ctx.msg.text.trim();
    if (text.startsWith('/')) {
      await ctx.reply(TEXT.help, { parse_mode: 'HTML' });
      return;
    }
    await handleMessage(ctx, ctx.user!, { kind: 'text', text: text.slice(0, 4000) });
  });

  pm.on('message', (ctx) => ctx.reply(TEXT.unsupported));

  bot.catch((err) => console.error(`update ${err.ctx.update.update_id} failed`, err.error));
  return bot;
}

export const BOT_COMMANDS = [
  { command: 'dzis', description: 'Dzisiejsza lekcja' },
  { command: 'powtorka', description: 'Powtórka słówek' },
  { command: 'podsumowanie', description: 'Podsumowanie dnia' },
  { command: 'postepy', description: 'Moje wyniki' },
  { command: 'egzamin', description: 'Jak wygląda egzamin B1' },
  { command: 'pauza', description: 'Wstrzymaj codzienne wiadomości' },
  { command: 'wznow', description: 'Wznów codzienne wiadomości' },
  { command: 'pomoc', description: 'Pomoc' },
];

export const ALLOWED_UPDATES = ['message', 'callback_query', 'poll_answer'] as const;
