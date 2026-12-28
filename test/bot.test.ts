import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lessonFor } from './fixtures.js';

// ---- in-memory fakes for the database, Gemini and the news feed ------------

const state = vi.hoisted(() => ({
  users: new Map<number, any>(),
  lessons: new Map<string, any>(),
  news: new Map<string, any>(),
  media: new Map<string, string>(),
  deliveries: new Set<string>(),
  answers: [] as any[],
  cards: new Map<string, any>(),
  polls: new Map<string, any>(),
  reviews: [] as any[],
  chat: [] as any[],
  touched: [] as number[],
  claimed: new Set<number>(),
  taskMessages: new Map<string, { day: string; taskId: string }>(),
}));

vi.mock('../src/db.js', () => ({
  STAGES: ['morning', 'news', 'reading', 'evening'],
  claimUpdate: async (id: number) => !state.claimed.has(id) && !!state.claimed.add(id),
  cleanupOldRows: async () => {},
  getUser: async (id: number) => (state.users.has(id) ? { ...state.users.get(id) } : null),
  createUser: async (id: number, firstName: string) => {
    const user = { id, firstName, status: 'active', pending: null };
    state.users.set(id, user);
    return user;
  },
  touchUser: async (id: number) => void state.touched.push(id),
  setStatus: async (id: number, status: string) => void (state.users.get(id).status = status),
  setPending: async (id: number, pending: unknown) => void (state.users.get(id).pending = pending),
  useCheck: async () => true,
  usersMissing: async (day: string, stages: string[]) =>
    [...state.users.values()]
      .filter((u) => u.status === 'active')
      .map((u) => ({ user: { ...u }, missing: stages.filter((st) => !state.deliveries.has(`${u.id}|${day}|${st}`)) }))
      .filter((r) => r.missing.length),
  pauseInactiveUsers: async () => [],
  claimDelivery: async (id: number, day: string, stage: string) => {
    const key = `${id}|${day}|${stage}`;
    if (state.deliveries.has(key)) return false;
    state.deliveries.add(key);
    return true;
  },
  hasDelivery: async (id: number, day: string, stage: string) => state.deliveries.has(`${id}|${day}|${stage}`),
  saveTaskMessage: async (id: number, messageId: number, day: string, taskId: string) =>
    void state.taskMessages.set(`${id}|${messageId}`, { day, taskId }),
  taskMessageId: async (id: number, day: string, taskId: string) => {
    const ids = [...state.taskMessages.entries()]
      .filter(([k, v]) => k.startsWith(`${id}|`) && v.day === day && v.taskId === taskId)
      .map(([k]) => Number(k.split('|')[1]));
    return ids.length ? Math.max(...ids) : null;
  },
  taskForMessage: async (id: number, messageId: number) => state.taskMessages.get(`${id}|${messageId}`) ?? null,
  doneTasks: async (id: number, day: string) =>
    new Set(state.answers.filter((a) => a.userId === id && a.day === day && !['chat', 'news'].includes(a.task)).map((a) => a.task)),
  recordSkip: async (userId: number, day: string, task: string) => void state.answers.push({ userId, day, task, kind: 'skip', feedback: {} }),
  dayActivity: async (id: number, day: string) => ({
    answers: state.answers.filter((a) => a.userId === id && a.day === day && a.task !== 'chat' && a.kind !== 'skip'),
    polls: [...state.polls.values()]
      .filter((p) => p.userId === id && p.day === day && p.answered !== null)
      .map((p) => ({ kind: p.kind, total: 1, right: p.answered ? 1 : 0 })),
    chats: state.answers.filter((a) => a.userId === id && a.task === 'chat').length,
  }),
  getLesson: async (day: string) => state.lessons.get(day) ?? null,
  getRecentLessons: async () => [],
  getUsedWords: async () => [],
  saveLesson: async (l: any) => (state.lessons.set(l.day, l), true),
  getNews: async (day: string) => state.news.get(day) ?? null,
  saveNews: async (d: any) => void state.news.set(d.day, d),
  getMediaFileId: async (key: string) => state.media.get(key) ?? null,
  saveMediaFileId: async (key: string, id: string) => void state.media.set(key, id),
  addCards: async (userId: number, cards: any[]) => {
    for (const c of cards) if (!state.cards.has(`${userId}|${c.word}`)) state.cards.set(`${userId}|${c.word}`, { ...c, card: JSON.parse(JSON.stringify(c.card)) });
  },
  dueCards: async (userId: number, now: Date, limit: number) =>
    [...state.cards.entries()]
      .filter(([k, c]) => k.startsWith(`${userId}|`) && c.dueAt <= now)
      .slice(0, limit)
      .map(([, c]) => c),
  postponeCards: async (userId: number, words: string[], now: Date, until: Date) => {
    for (const w of words) {
      const c = state.cards.get(`${userId}|${w}`);
      if (c && c.dueAt <= now) c.dueAt = until;
    }
  },
  getCard: async (userId: number, word: string) => state.cards.get(`${userId}|${word}`) ?? null,
  updateCard: async (userId: number, word: string, card: any, dueAt: Date, rating: number) => {
    Object.assign(state.cards.get(`${userId}|${word}`), { card: JSON.parse(JSON.stringify(card)), dueAt });
    state.reviews.push({ userId, word, rating });
  },
  cardStats: async () => ({ total: state.cards.size, due: 0, mature: 0 }),
  savePoll: async (p: any) => void state.polls.set(p.pollId, { ...p, answered: null }),
  answerPoll: async (pollId: string, userId: number, chosen: number[]) => {
    const p = state.polls.get(pollId);
    if (!p || p.userId !== userId || p.answered !== null) return null;
    p.answered = p.correct.join() === chosen.join();
    return { kind: p.kind, ref: p.ref, correct: p.answered, day: p.day };
  },
  pollStats: async () => [{ kind: 'reading', total: 4, right: 3 }],
  saveAnswer: async (a: any) => state.answers.push(a),
  getAnswer: async (id: number) => state.answers[id - 1] ?? null,
  answerStats: async () => ({ total: state.answers.length, days: 1 }),
  scoresByTask: async () => new Map([['writing', { avg: 0.4, n: 2 }]]),
  recentErrorTypes: async () => [{ type: 'przypadek', n: 3 }],
  addChatMessage: async (userId: number, role: string, text: string) => void state.chat.push({ userId, role, text }),
  recentChat: async () => [],
}));

const clip = { bytes: new Uint8Array([0x4f, 0x67, 0x67, 0x53]), filename: 'x.ogg', seconds: 3 };
const gemini = vi.hoisted(() => ({
  ModelsBusyError: class ModelsBusyError extends Error {},
  HEDGE_MS: 45_000,
  generateJson: vi.fn(),
  generateJsonWithSources: vi.fn(),
  generateText: vi.fn(async () => ({ text: 'Wyjaśnienie <reguła>.', sources: [] })),
  speak: vi.fn(),
  speakDialogue: vi.fn(),
}));
vi.mock('../src/gemini.js', () => gemini);
const queue = vi.hoisted(() => ({ enqueue: vi.fn() }));
vi.mock('../src/queue.js', () => queue);
const news = vi.hoisted(() => ({ generateDigest: vi.fn() }));
vi.mock('../src/news.js', () => news);

process.env.TELEGRAM_BOT_TOKEN = '123:TEST';
process.env.INVITE_CODE = 'tajne';

const { createBot, retryAnswer } = await import('../src/bot.js');
const { planRetries, retryDay, runScheduledStage } = await import('../src/stages.js');
const { today, addDays } = await import('../src/lesson.js');

// ---- fake Telegram API ------------------------------------------------------

type Call = { method: string; payload: any; result?: any };
let calls: Call[] = [];
let nextId = 100;

function fakeResult(method: string, payload: any) {
  const base = { message_id: nextId++, date: 0, chat: { id: payload.chat_id, type: 'private' } };
  if (method === 'getMe') return { id: 1, is_bot: true, first_name: 'Bot', username: 'test_bot' };
  if (method === 'getFile') return { file_id: payload.file_id, file_unique_id: 'u', file_path: 'voice/file.oga' };
  if (method === 'sendVoice') return { ...base, voice: { file_id: `voice-${nextId}`, file_unique_id: 'u', duration: 3 } };
  if (method === 'sendPoll') return { ...base, poll: { id: `poll-${nextId}` } };
  if (method.startsWith('send')) return { ...base, text: payload.text };
  return true;
}

async function makeBot() {
  const bot = createBot();
  bot.api.config.use(async (_prev, method, payload: any) => {
    const result = fakeResult(method, payload);
    calls.push({ method, payload, result });
    return { ok: true, result: result as any };
  });
  await bot.init();
  calls = [];
  return bot;
}

const USER = { id: 42, is_bot: false, first_name: 'Olena' };
const chat = { id: USER.id, type: 'private' as const, first_name: 'Olena' };
let updateId = 1;
const message = (extra: object) => ({ update_id: updateId++, message: { message_id: updateId, date: 0, chat, from: USER, ...extra } });
const command = (text: string) => message({ text, entities: [{ type: 'bot_command', offset: 0, length: text.split(' ')[0]!.length }] });
const callback = (data: string) => ({
  update_id: updateId++,
  callback_query: { id: `cb${updateId}`, from: USER, chat_instance: 'c', data, message: { message_id: 7, date: 0, chat, text: 'x' } },
});
const pollAnswer = (pollId: string, option: number) => ({ update_id: updateId++, poll_answer: { poll_id: pollId, user: USER, option_ids: [option], option_persistent_ids: [String(option)] } });

const texts = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.payload.text as string);
const sent = (method: string) => calls.filter((c) => c.method === method);

const reviewRaw = (over: object = {}) => ({
  is_answer: true,
  transcript: '',
  understood: true,
  items: [],
  rubric: [],
  praise: 'Dobrze!',
  corrections: [],
  improved: '',
  tip: '',
  used_words: [],
  ...over,
});

let day: string;
beforeEach(() => {
  for (const v of Object.values(state)) (v as any).clear?.() ?? ((v as any).length = 0);
  calls = [];
  vi.clearAllMocks();
  gemini.speak.mockResolvedValue(clip);
  gemini.speakDialogue.mockResolvedValue(clip);
  day = today();
  state.lessons.set(day, lessonFor(day));
  state.users.set(USER.id, { id: USER.id, firstName: 'Olena', status: 'active', pending: null });
});

describe('onboarding', () => {
  it('requires the invite code from the link', async () => {
    state.users.clear();
    const bot = await makeBot();
    await bot.handleUpdate(command('/start'));
    expect(texts()[0]).toContain('prywatny');
    await bot.handleUpdate(command('/start tajne'));
    expect(texts()[1]).toContain('egzaminu z języka polskiego na poziomie B1');
    expect(state.users.has(USER.id)).toBe(true);
  });
});

describe('the four parts of the day', () => {
  it('morning: words, a cached voice clip, grammar, and new SRS cards for tomorrow', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:morning'));
    expect(texts()[0]).toContain('Słowa dnia');
    expect(texts()[1]).toContain('Gramatyka dnia');
    expect(sent('sendVoice')).toHaveLength(1);
    expect(gemini.speak).toHaveBeenCalledTimes(1);
    expect(state.media.get(`${day}:words`)).toBeDefined();
    expect(state.cards.size).toBe(8);
    const due = [...state.cards.values()][0].dueAt as Date;
    expect(due.getTime()).toBeGreaterThan(Date.now());

    // Another learner gets the cached clip, no new TTS.
    state.users.set(7, { id: 7, firstName: 'B', status: 'active', pending: null });
    await runScheduledStage(bot.api, 'morning', Date.now() + 60_000);
    expect(gemini.speak).toHaveBeenCalledTimes(1);
    expect(sent('sendVoice').at(-1)!.payload.voice).toBe(state.media.get(`${day}:words`));
  });

  it('reading: text, quiz polls that report answers, then both written tasks at once', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:reading'));
    const polls = sent('sendPoll');
    expect(polls).toHaveLength(4); // 2 reading + 2 grammar
    expect(polls[0]!.payload).toMatchObject({ type: 'quiz', is_anonymous: false, correct_option_ids: [0] });
    const all = texts();
    const grammar = all.findIndex((t) => t.includes('Poprawność gramatyczna · zadanie IV'));
    const writing = all.findIndex((t) => t.includes('Pisanie · zaproszenie'));
    expect(grammar).toBeGreaterThan(-1);
    expect(writing).toBeGreaterThan(grammar); // shown right away, not after the grammar task
    expect(all[writing]).toContain('Odpowiedz');
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'grammar' });
  });

  it('news: a short digest without links and audio to read along, no task after it', async () => {
    news.generateDigest.mockResolvedValue({
      day,
      items: [1, 2, 3].map((i) => ({ title: `Temat ${i}`, text: 'Tekst.', glossary: [], sources: [{ name: 'BBC', url: `https://bbc.co.uk/${i}` }] })),
    });
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:news'));
    const digest = texts().find((t) => t.includes('Wiadomości ze świata'))!;
    expect(digest).not.toContain('<a href');
    expect(digest).toContain('Na podstawie: BBC.');
    expect(sent('sendVoice')).toHaveLength(1);
    expect(texts().filter((t) => !t.includes('Zbieram'))).toHaveLength(1);
    expect(state.users.get(USER.id).pending).toBeNull();
  });

  it('evening: dialogue audio, polls, transcript button and the speaking task', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:evening'));
    expect(gemini.speakDialogue).toHaveBeenCalledWith(lessonFor(day).listening.turns, expect.any(String), 'sluchanie');
    expect(sent('sendPoll')).toHaveLength(1);
    // The transcript button sits right under the player.
    const player = sent('sendVoice')[0]!.payload;
    expect(player.reply_markup.inline_keyboard[0][0].callback_data).toBe(`transcript:${day}`);
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'speaking' });
    calls = [];
    await bot.handleUpdate(callback(`transcript:${day}`));
    expect(texts()[0]).toContain('<b>Ewa:</b> Dzień dobry');
  });

  it('scheduled runs are idempotent', async () => {
    const bot = await makeBot();
    const first = await runScheduledStage(bot.api, 'reading', Date.now() + 60_000);
    const second = await runScheduledStage(bot.api, 'reading', Date.now() + 60_000);
    expect(first.sent).toBe(2); // the missed morning, then the reading
    expect(second.sent).toBe(0);
  });
});

describe('missed parts of the day', () => {
  const digest = () => ({
    day,
    items: [1, 2, 3].map((i) => ({ title: `Temat ${i}`, text: 'Tekst.', glossary: [], sources: [{ name: 'BBC', url: `https://bbc.co.uk/${i}` }] })),
  });

  it('a later run sends a part an earlier run missed, in the order of the day', async () => {
    news.generateDigest.mockResolvedValue(digest());
    const bot = await makeBot();
    const report = await runScheduledStage(bot.api, 'news', Date.now() + 270_000);
    expect(report.sent).toBe(2);
    const all = texts();
    expect(all.findIndex((t) => t.includes('Słowa dnia'))).toBeLessThan(all.findIndex((t) => t.includes('Wiadomości ze świata')));
    expect(state.deliveries.has(`${USER.id}|${day}|morning`)).toBe(true);
    expect(state.deliveries.has(`${USER.id}|${day}|reading`)).toBe(false); // not due yet
  });

  it('makes the lesson a failed morning run could not, and sends both parts', async () => {
    state.lessons.delete(day);
    gemini.generateJson.mockRejectedValue(new Error('quota'));
    const bot = await makeBot();
    const morning = await runScheduledStage(bot.api, 'morning', Date.now() + 270_000);
    expect(morning).toMatchObject({ sent: 0, missing: ['lesson'] });
    expect(state.deliveries.has(`${USER.id}|${day}|morning`)).toBe(false);

    // By the afternoon the lesson exists (e.g. generated by /dzis): reading sends the morning too.
    state.lessons.set(day, lessonFor(day));
    state.news.set(day, digest());
    calls = [];
    const reading = await runScheduledStage(bot.api, 'reading', Date.now() + 270_000);
    expect(reading.sent).toBe(3);
    expect(texts()[0]).toContain('Słowa dnia');
    gemini.generateJson.mockReset();
  });

  it('the own part goes first; an earlier part waits if there is no time to make its content', async () => {
    const bot = await makeBot();
    // The news is missing and only 60 s are left: no generation, only the morning and reading.
    const report = await runScheduledStage(bot.api, 'reading', Date.now() + 60_000);
    expect(news.generateDigest).not.toHaveBeenCalled();
    expect(report).toMatchObject({ sent: 2, missing: ['news'] });

    // The late catch-up run has time: it makes the news and sends it and the evening.
    news.generateDigest.mockResolvedValue(digest());
    const late = await runScheduledStage(bot.api, 'catchup', Date.now() + 270_000);
    expect(late.sent).toBe(2);
    expect(state.deliveries.has(`${USER.id}|${day}|news`)).toBe(true);
    expect(state.deliveries.has(`${USER.id}|${day}|evening`)).toBe(true);
  });

  it('stops at the time limit and leaves the rest to the next run', async () => {
    const bot = await makeBot();
    const report = await runScheduledStage(bot.api, 'reading', Date.now() - 1);
    expect(report.sent).toBe(0);
    expect(report.skipped).toBe(2);
    expect(state.deliveries.size).toBe(0);
  });

  it('prepare makes tomorrow’s lesson ahead of time', async () => {
    const tomorrow = addDays(day, 1);
    const bot = await makeBot();
    gemini.generateJson.mockRejectedValue(new Error('quota'));
    expect((await runScheduledStage(bot.api, 'prepare', Date.now() + 270_000)).prepared).toBe(false);
    expect(gemini.generateJson).toHaveBeenCalled();
    gemini.generateJson.mockReset();

    state.lessons.set(tomorrow, lessonFor(tomorrow)); // already there: nothing to do
    const report = await runScheduledStage(bot.api, 'prepare', Date.now() + 270_000);
    expect(report).toMatchObject({ prepared: true, sent: 0 });
    expect(gemini.generateJson).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});

describe('answers', () => {
  beforeEach(() => {
    state.users.get(USER.id).pending = { day, taskId: 'grammar' };
    state.deliveries.add(`${USER.id}|${day}|reading`);
  });

  it('checks a typed grammar answer against the key and offers the next task', async () => {
    gemini.generateJson.mockResolvedValueOnce(
      reviewRaw({ items: [1, 2, 3, 4, 5].map((n) => ({ n, given: 'x', ok: n !== 2, correct: 'y' })) }),
    );
    const bot = await makeBot();
    await bot.handleUpdate(message({ text: '1. możemy 2. podjęłeś 3. … ' }));
    const call = gemini.generateJson.mock.calls[0]![0];
    expect(call.parts[0].text).toContain('KLUCZ');
    const reply = sent('sendMessage').at(-1)!.payload;
    expect(reply.text).toContain('Wynik: 4/5');
    const buttons = reply.reply_markup.inline_keyboard.flat().map((b: any) => b.callback_data);
    expect(buttons).toEqual(['explain:1', `next:${day}:grammar`]);
    expect(state.answers[0]).toMatchObject({ task: 'grammar', kind: 'text' });

    calls = [];
    await bot.handleUpdate(callback(`next:${day}:grammar`));
    expect(texts()[0]).toContain('Pisanie · zaproszenie');
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'writing' });

    calls = [];
    await bot.handleUpdate(callback('explain:1'));
    expect(texts()[0]).toContain('Wyjaśnienie &lt;reguła&gt;.');
  });

  it('reads a handwritten photo and shows what it read', async () => {
    state.users.get(USER.id).pending = { day, taskId: 'writing' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff]))));
    gemini.generateJson.mockResolvedValueOnce(
      reviewRaw({
        transcript: 'Zapraszam cie na urodziny.',
        rubric: [{ criterion: 'a', points: 4, comment: '' }, { criterion: 'b', points: 3, comment: '' }, { criterion: 'c', points: 3, comment: '' }],
        improved: 'Zapraszam cię na urodziny.',
      }),
    );
    const bot = await makeBot();
    await bot.handleUpdate(message({ photo: [{ file_id: 'small', file_unique_id: 's', width: 90, height: 90 }, { file_id: 'big', file_unique_id: 'b', width: 1280, height: 960 }] }));
    expect(sent('getFile')[0]!.payload.file_id).toBe('big');
    const parts = gemini.generateJson.mock.calls[0]![0].parts;
    expect(parts[0].inlineData).toMatchObject({ mimeType: 'image/jpeg' });
    const reply = texts().at(-1)!;
    expect(reply).toContain('Odczytałem:</i> „Zapraszam cie na urodziny.”');
    expect(reply).toContain('10/15');
    vi.unstubAllGlobals();
  });

  it('sends a question asked during a task to free chat and keeps the task open', async () => {
    gemini.generateJson.mockResolvedValueOnce(reviewRaw({ is_answer: false }));
    gemini.generateJsonWithSources.mockResolvedValueOnce({
      data: { transcript: '', reply: 'Jutro w Warszawie będzie padać śnieg.', corrections: [{ original: 'pogoda jutro', better: 'jaka będzie jutro pogoda', why: 'szyk', type: 'szyk' }] },
      sources: [{ title: 'IMGW', url: 'https://imgw.pl' }],
    });
    const bot = await makeBot();
    await bot.handleUpdate(message({ text: 'Jaka pogoda jutro w Warszawie?' }));
    const reply = texts().at(-1)!;
    expect(reply).toContain('Jutro w Warszawie będzie padać śnieg.');
    expect(reply).toContain('<a href="https://imgw.pl">IMGW</a>');
    expect(reply).toContain('Mała poprawka');
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'grammar' });
    expect(state.chat).toHaveLength(2);
  });

  it('transcribes a voice note in free chat', async () => {
    state.users.get(USER.id).pending = null;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
    gemini.generateJsonWithSources.mockResolvedValueOnce({
      data: { transcript: 'Dzisiaj byłem w kinie.', reply: 'Super! Na jakim filmie?', corrections: [] },
      sources: [],
    });
    const bot = await makeBot();
    await bot.handleUpdate(message({ voice: { file_id: 'v1', file_unique_id: 'u', duration: 5, mime_type: 'audio/ogg' } }));
    const call = gemini.generateJsonWithSources.mock.calls[0]![0];
    expect(call.parts[0].inlineData).toMatchObject({ mimeType: 'audio/ogg' });
    expect(texts().at(-1)).toContain('Usłyszałem:</i> „Dzisiaj byłem w kinie.”');
    vi.unstubAllGlobals();
  });
});

describe('when the models are overloaded', () => {
  const busy = () => new gemini.ModelsBusyError('503');
  const voice = () => message({ voice: { file_id: 'v1', file_unique_id: 'u', duration: 5, mime_type: 'audio/ogg' } });
  const deleted = () => sent('deleteMessage').map((c) => c.payload.message_id);

  beforeEach(() => {
    state.users.get(USER.id).pending = { day, taskId: 'speaking' };
    state.deliveries.add(`${USER.id}|${day}|evening`);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
    queue.enqueue.mockResolvedValue(true);
    return () => {
      vi.unstubAllGlobals();
      gemini.generateJson.mockReset();
    };
  });

  it('promises a second try, which checks the same task and removes the note', async () => {
    gemini.generateJson.mockRejectedValueOnce(busy());
    const bot = await makeBot();
    await bot.handleUpdate(voice());
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('5 minut');
    const noteId = sent('sendMessage')[0]!.result.message_id;
    const [job, delay] = queue.enqueue.mock.calls[0]!;
    expect(delay).toBe(300);
    expect(job).toMatchObject({ type: 'answer', target: { day, taskId: 'speaking' }, noteId });

    // Meanwhile another task was opened: the answer still belongs to the speaking task.
    state.users.get(USER.id).pending = { day, taskId: 'writing' };
    gemini.generateJson.mockResolvedValueOnce(reviewRaw({ transcript: 'Dzień dobry.', improved: 'Dzień dobry!' }));
    calls = [];
    const stored = JSON.parse(JSON.stringify(job)); // as it comes back from the queue
    await retryAnswer(bot, stored);
    expect(state.answers.at(-1)).toMatchObject({ task: 'speaking', kind: 'voice' });
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('Usłyszałem');
    expect(deleted()).toEqual([noteId]);

    // Delivered twice by the queue: no second answer.
    gemini.generateJson.mockResolvedValueOnce(reviewRaw({ transcript: 'Dzień dobry.' }));
    calls = [];
    await retryAnswer(bot, JSON.parse(JSON.stringify(job)));
    expect(texts()).toHaveLength(0);
    expect(state.answers).toHaveLength(1);
  });

  it('apologises when the second try fails too', async () => {
    gemini.generateJson.mockRejectedValue(busy());
    const bot = await makeBot();
    await bot.handleUpdate(voice());
    calls = [];
    await retryAnswer(bot, queue.enqueue.mock.calls[0]![0]);
    expect(queue.enqueue).toHaveBeenCalledTimes(1);
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatch(/Przepraszam.*prześlij mi tę wiadomość/s);
    expect(deleted()).toHaveLength(1);
    expect(state.answers).toHaveLength(0);
  });

  it('apologises at once if the second try cannot be queued', async () => {
    queue.enqueue.mockResolvedValue(false);
    gemini.generateJson.mockRejectedValueOnce(busy());
    const bot = await makeBot();
    await bot.handleUpdate(voice());
    expect(texts().at(-1)).toContain('Przepraszam');
    expect(deleted()).toHaveLength(1);
  });

  it('says it is busy when the result takes long, and removes that message', async () => {
    const bot = await makeBot();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    gemini.generateJson.mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(reviewRaw({ transcript: 'Tak.' })), 40_000)));
    const handling = bot.handleUpdate(voice());
    await vi.waitFor(() => expect(gemini.generateJson).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(41_000);
    await handling;
    vi.useRealTimers();
    expect(texts()).toHaveLength(2);
    expect(deleted()).toEqual([sent('sendMessage')[0]!.result.message_id]);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('does not queue a try for an error that would repeat', async () => {
    gemini.generateJson.mockRejectedValueOnce(new Error('bad schema'));
    const bot = await makeBot();
    await bot.handleUpdate(voice());
    expect(queue.enqueue).not.toHaveBeenCalled();
    expect(texts()[0]).toContain('zacięło');
  });
});

describe('trying again between the cron runs', () => {
  const at = (d: string, time: string) => new Date(`${d}T${time}:00Z`);
  const queued = () => queue.enqueue.mock.calls.map(([job, delay]) => [job.day, delay]);
  const report = (over: object) => ({ day, run: 'morning', sent: 0, failed: 0, skipped: 0, paused: 0, summaries: 0, missing: [], prepared: false, ...over }) as any;

  it('queues what is left: tomorrow hourly, today sooner, nothing after a full run', async () => {
    const now = at(day, '16:10');
    await planRetries(report({}), now);
    await planRetries(report({ run: 'prepare', prepared: true }), now);
    expect(queued()).toEqual([]);
    await planRetries(report({ run: 'prepare' }), now);
    await planRetries(report({ missing: ['news'] }), now);
    await planRetries(report({ skipped: 2, missing: ['news'] }), now);
    expect(queued()).toEqual([[addDays(day, 1), 3600], [day, 900], [day, 60]]);
  });

  it('keeps trying every hour through the night, until the lesson is there', async () => {
    const bot = await makeBot();
    const tomorrow = addDays(day, 1);
    gemini.generateJson.mockRejectedValue(new gemini.ModelsBusyError('503'));
    // 23:30 UTC is already “tomorrow” in Warsaw, and 05:00 UTC is before the first cron.
    for (const now of [at(day, '17:30'), at(day, '23:30'), at(tomorrow, '05:00')]) await retryDay(bot.api, tomorrow, Date.now() + 270_000, now);
    expect(queued()).toEqual([[tomorrow, 3600], [tomorrow, 3600], [tomorrow, 3600]]);
    expect(new Set(queue.enqueue.mock.calls.map((c) => c[2])).size).toBe(3);
    expect(calls).toHaveLength(0); // nobody gets messages at night

    state.lessons.set(tomorrow, lessonFor(tomorrow));
    await retryDay(bot.api, tomorrow, Date.now() + 270_000, at(tomorrow, '05:30'));
    expect(queued()).toHaveLength(3);
    gemini.generateJson.mockReset();
  });

  it('sends the due parts during the day and stops late in the evening', async () => {
    const bot = await makeBot();
    await retryDay(bot.api, day, Date.now() + 270_000, at(day, '21:30'));
    expect(state.deliveries.size).toBe(0);
    await retryDay(bot.api, day, Date.now() + 270_000, at(day, '07:15'));
    expect(state.deliveries.has(`${USER.id}|${day}|morning`)).toBe(true);
    expect(state.deliveries.has(`${USER.id}|${day}|reading`)).toBe(false);
    expect(queued()).toEqual([]);
  });
});

describe('task queue', () => {
  it('queues the evening task behind an open one, takes answers by reply, and skips', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:reading'));
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'grammar' });

    // Evening arrives while grammar is still open: speaking waits in line.
    calls = [];
    await bot.handleUpdate(callback('open:evening'));
    const speaking = sent('sendMessage').find((c) => c.payload.text.includes('Mówienie'))!;
    expect(speaking.payload.text).toContain('Poprawność gramatyczna');
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'grammar' });

    // Replying to the speaking message answers speaking, not grammar.
    gemini.generateJson.mockResolvedValueOnce(reviewRaw({ improved: 'Lubię góry.' }));
    const botUser = { id: 1, is_bot: true, first_name: 'Bot' };
    await bot.handleUpdate(message({ text: 'Lubie gory.', reply_to_message: { message_id: speaking.result.message_id, date: 0, chat, from: botUser, text: 'x' } }));
    expect(state.answers.at(-1)).toMatchObject({ task: 'speaking' });
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'grammar' });

    // Skip grammar → writing comes next: it is already on screen, so the bot points at it.
    const writingMsg = [...state.taskMessages.entries()].find(([, v]) => v.taskId === 'writing')![0].split('|')[1];
    calls = [];
    await bot.handleUpdate(callback(`skip:${day}:grammar`));
    expect(state.answers.at(-1)).toMatchObject({ task: 'grammar', kind: 'skip' });
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('Teraz zadanie „Pisanie · zaproszenie”');
    expect(sent('sendMessage')[0]!.payload.reply_parameters.message_id).toBe(Number(writingMsg));
    expect(state.users.get(USER.id).pending).toEqual({ day, taskId: 'writing' });

    // Skipping the last task ends the day with a summary.
    gemini.generateText.mockResolvedValueOnce({ text: 'Dobra robota z mówieniem! 🦔', sources: [] });
    calls = [];
    await bot.handleUpdate(callback(`skip:${day}:writing`));
    expect(texts()[0]).toContain('Wszystkie zadania na dziś');
    expect(texts()[1]).toContain('Podsumowanie dnia');
    expect(texts()[1]).toContain('Dobra robota z mówieniem!');
    expect(state.users.get(USER.id).pending).toBeNull();
    expect(state.deliveries.has(`${USER.id}|${day}|summary`)).toBe(true);
  });

  it('sends yesterday’s summary with the morning words if the day was not finished', async () => {
    const yesterday = addDays(day, -1);
    state.lessons.set(yesterday, lessonFor(yesterday));
    state.answers.push({ userId: USER.id, day: yesterday, task: 'grammar', kind: 'text', feedback: { score: 0.8, corrections: [] } });
    gemini.generateText.mockResolvedValueOnce({ text: 'Wczoraj było super.', sources: [] });
    const bot = await makeBot();
    const report = await runScheduledStage(bot.api, 'morning', Date.now() + 60_000);
    expect(report.summaries).toBe(1);
    expect(texts()[0]).toContain('Podsumowanie dnia');
    expect(texts()[1]).toContain('Słowa dnia');
  });

  it('says there is nothing to sum up yet', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(command('/podsumowanie'));
    expect(texts()[0]).toContain('jeszcze nic');
  });
});

describe('spaced repetition', () => {
  it('quizzes due words and reschedules them from poll answers', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(callback('open:morning')); // adds 8 cards due tomorrow
    for (const c of state.cards.values()) c.dueAt = new Date(Date.now() - 1000);
    calls = [];
    await bot.handleUpdate(command('/powtorka'));
    const polls = sent('sendPoll');
    expect(polls.length).toBe(8);
    const [pollId, poll] = [...state.polls.entries()][0]!;
    expect(poll.kind).toBe('review');
    // Asked words wait until tomorrow if not answered, so other words get their turn.
    for (const c of state.cards.values()) expect(c.dueAt.getTime()).toBeGreaterThan(Date.now() + 19 * 3600_000);

    state.touched.length = 0;
    await bot.handleUpdate(pollAnswer(pollId, poll.correct[0]));
    expect(state.touched).toEqual([USER.id]); // a quiz answer keeps the learner active
    expect(state.reviews).toEqual([{ userId: USER.id, word: poll.ref, rating: 3 }]); // Rating.Good
    expect(state.cards.get(`${USER.id}|${poll.ref}`).dueAt.getTime()).toBeGreaterThan(Date.now() + 86_400_000);

    // A second answer to the same poll is ignored.
    await bot.handleUpdate(pollAnswer(pollId, 0));
    expect(state.reviews).toHaveLength(1);
  });

  it('says so when nothing is due', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(command('/powtorka'));
    expect(texts()[0]).toContain('Nie masz teraz słów do powtórki');
  });
});

describe('progress', () => {
  it('reports each exam part against the 50% pass mark', async () => {
    const bot = await makeBot();
    await bot.handleUpdate(command('/postepy'));
    const text = texts()[0]!;
    expect(text).toContain('Rozumienie tekstów pisanych: ▰▰▰▰▰▰▰▰▱▱ <b>75%</b> ✓');
    expect(text).toContain('Pisanie: ▰▰▰▰▱▱▱▱▱▱ <b>40%</b> — poniżej progu');
    expect(text).toContain('Rozumienie ze słuchu: <i>brak danych</i>');
    expect(text).toContain('przypadek (3)');
    expect(addDays(day, 1)).not.toBe(day);
  });
});
