import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ lessons: new Map<string, any>(), used: [] as string[] }));
vi.mock('../src/db.js', () => ({
  getLesson: async (day: string) => state.lessons.get(day) ?? null,
  getRecentLessons: async () => [],
  getUsedWords: async () => state.used,
  saveLesson: async (l: any) => (state.lessons.set(l.day, l), true),
}));
const gemini = vi.hoisted(() => ({ generateJson: vi.fn() }));
vi.mock('../src/gemini.js', () => gemini);

const { cleanQuiz, cleanWords, ensureLesson } = await import('../src/lesson.js');

const word = (w: string) => ({
  word: w,
  pos: 'rzeczownik',
  forms: '',
  definition: `def ${w}`,
  examples: ['a', 'b'],
  collocations: ['c'],
  government: '',
  tip: '',
});
const q = (question: string, options: string[], correct: number, type?: string) => ({ type, question, options, correct, explanation: 'bo tak' });

function partA() {
  return {
    title: '🏠 Mieszkanie',
    words: ['czynsz', 'umowa', 'kaucja', 'sąsiad', 'właściciel', 'najemca', 'balkon', 'winda', 'piwnica', 'remont'].map(word),
    grammar_examples: ['Nie mam czasu.', 'Nie widzę go.', 'Nie ma windy.'],
    grammar_quiz: [0, 1, 2, 3, 4].map((i) => q(`Zdanie ${i} …`, ['a', 'b', 'c'], i % 3)),
    grammar_open: { prompt: 'PRZYKŁAD… 1.–5.', key: ['1', '2', '3', '4', '5'] },
    reading: {
      title: 'Tekst',
      text: Array.from({ length: 200 }, (_, i) => (i === 3 ? 'czynszu' : 'słowo')).join(' '),
      used_forms: ['czynszu', 'nieistniejąca'],
      quiz: [
        q('Z tekstu wynika…', ['x', 'y', 'z'], 0, 'choice'),
        q('Z tekstu wynika 2…', ['x', 'y', 'z'], 1, 'choice'),
        q('Twierdzenie 1', ['Tak', 'Nie'], 1, 'truefalse'),
        q('Twierdzenie 2', ['TAK', 'NIE'], 0, 'truefalse'),
        q('Twierdzenie 3', ['TAK', 'NIE'], 0, 'truefalse'),
        q('Luka …', ['k', 'l', 'm'], 2, 'cloze'),
        q('Luka 2 …', ['k', 'k', 'm'], 0, 'cloze'), // duplicate options → dropped
      ],
    },
    writing: 'Proszę napisać zaproszenie… (25–50 słów)',
  };
}

function partB() {
  return {
    listening: {
      title: 'Rozmowa',
      intro: 'Usłyszysz rozmowę.',
      turns: [
        { speaker: 'Ewa', text: 'Dzień dobry.' },
        { speaker: 'Marek', text: 'Dzień dobry, słucham.' },
        { speaker: 'Ewa', text: 'Dzwonię w sprawie mieszkania.' },
        { speaker: 'Marek', text: '' }, // empty → dropped
      ],
      quiz: [0, 1, 2, 3, 4, 5].map((i) => q(`Pytanie ${i}`, ['a', 'b', 'c'], i % 3)),
    },
    speaking: 'Dzwoni Pani/Pan do właściciela mieszkania…',
  };
}

/** The solver agrees with the key except for the given item ids. */
function solver(disagree: string[]) {
  return (opts: any) => {
    const text: string = opts.parts[0].text;
    const answers = [...text.matchAll(/\[([glr]\d+)\]/g)].map((m) => m[1]!);
    return { answers: answers.map((id) => ({ id, choice: disagree.includes(id) ? 9 : expectedKey(id) })) };
  };
}
const keys = new Map<string, number>();
const expectedKey = (id: string) => keys.get(id) ?? 0;

beforeEach(() => {
  state.lessons.clear();
  state.used = ['umowa'];
  gemini.generateJson.mockReset();
  keys.clear();
  partA().grammar_quiz.forEach((x, i) => keys.set(`g${i + 1}`, x.correct));
  partA().reading.quiz.forEach((x, i) => keys.set(`r${i + 1}`, x.type === 'truefalse' ? (['TAK', 'NIE'].indexOf(x.options[x.correct]!.toUpperCase())) : x.correct));
  partB().listening.quiz.forEach((x, i) => keys.set(`l${i + 1}`, x.correct));
});

describe('ensureLesson', () => {
  it('builds a validated lesson from two generations and a blind check', async () => {
    gemini.generateJson
      .mockResolvedValueOnce(partA())
      .mockResolvedValueOnce(partB())
      .mockImplementationOnce(async (opts: any) => solver(['g2', 'l6'])(opts));

    const lesson = await ensureLesson('2026-12-08');

    expect(lesson.words.map((w) => w.word)).toEqual(['czynsz', 'kaucja', 'sąsiad', 'właściciel', 'najemca', 'balkon', 'winda', 'piwnica']);
    expect(lesson.grammar.quiz.map((i) => i.id)).toEqual(['g1', 'g3', 'g4', 'g5']);
    expect(lesson.reading.quiz.map((i) => i.id)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
    expect(lesson.reading.quiz[2]).toMatchObject({ options: ['TAK', 'NIE'], correct: 1 });
    expect(lesson.reading.highlights).toEqual(['czynszu']);
    expect(lesson.listening.quiz).toHaveLength(5);
    expect(lesson.listening.turns).toHaveLength(3);
    expect(lesson.tasks.map((t) => t.id)).toEqual(['grammar', 'writing', 'speaking']);
    expect(lesson.tasks[1]).toMatchObject({ minWords: expect.any(Number), maxWords: expect.any(Number) });
    expect(state.lessons.get('2026-12-08')).toBe(lesson);

    // The prompt names the official topic and today's grammar.
    const prompt: string = gemini.generateJson.mock.calls[0]![0].parts[0].text;
    expect(prompt).toContain('TEMAT DNIA');
    expect(prompt).toContain('GRAMATYKA DNIA');
  });

  it('regenerates when the blind check rejects too much', async () => {
    gemini.generateJson
      .mockResolvedValueOnce(partA())
      .mockResolvedValueOnce(partB())
      .mockImplementationOnce(async (opts: any) => solver(['g1', 'g2', 'g3'])(opts))
      .mockResolvedValueOnce(partA())
      .mockResolvedValueOnce(partB())
      .mockImplementationOnce(async (opts: any) => solver([])(opts));

    const lesson = await ensureLesson('2026-12-09');
    expect(gemini.generateJson).toHaveBeenCalledTimes(6);
    expect(lesson.grammar.quiz).toHaveLength(5);
  });

  it('returns the stored lesson without generating', async () => {
    state.lessons.set('2026-12-10', { day: '2026-12-10' });
    expect(await ensureLesson('2026-12-10')).toEqual({ day: '2026-12-10' });
    expect(gemini.generateJson).not.toHaveBeenCalled();
  });
});

describe('cleanQuiz', () => {
  it('enforces Telegram limits and valid keys', () => {
    const items = cleanQuiz(
      [
        q('x'.repeat(400), ['a', 'b'], 0),
        q('ok', ['a', 'b', 'c'], 3),
        q('ok2', ['y'.repeat(150), 'b'], 1),
        q('tf', ['tak', 'nie'], 1, 'truefalse'),
      ],
      't',
    );
    expect(items.map((i) => i.id)).toEqual(['t1', 't3', 't4']);
    expect(items[0]!.question).toHaveLength(300);
    expect(items[1]!.options[0]).toHaveLength(100);
    expect(items[2]).toMatchObject({ options: ['TAK', 'NIE'], correct: 1 });
  });

  it('maps answers onto fixed options (who said it)', () => {
    const opts = ['Osoba 1', 'Osoba 2', 'Osoba 3', 'Osoba 4'];
    const [item] = cleanQuiz([q('Kto uważa…?', ['Osoba 3', 'Osoba 1'], 0)], 'l', opts);
    expect(item).toMatchObject({ options: opts, correct: 2 });
  });
});

describe('cleanWords', () => {
  it('skips used and duplicate words and keeps eight', () => {
    const words = cleanWords(['a', 'A', 'b', 'used', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map(word), new Set(['used']));
    expect(words.map((w) => w.word)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  });
});
