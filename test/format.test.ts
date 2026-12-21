import { describe, expect, it } from 'vitest';
import { countWords, feedbackMessage, grammarMessage, highlight, READ_ALONG, readingMessage, taskMessage, underline, wordsMessage } from '../src/format.js';
import type { Feedback } from '../src/review.js';
import { splitMessage } from '../src/stages.js';
import { lessonFor } from './fixtures.js';

const fb = (over: Partial<Feedback> = {}): Feedback => ({
  isAnswer: true,
  transcript: 'Zapraszam cię na urodziny w sobotę o siódmej.',
  understood: true,
  items: [],
  rubric: [],
  score: null,
  praise: 'Dobre zaproszenie.',
  corrections: [],
  improved: '',
  tip: '',
  usedWords: [],
  ...over,
});

describe('highlight', () => {
  it('bolds whole Polish word forms only', () => {
    expect(highlight('Czynszu nie płacę. Czynszowy?', ['czynszu'])).toBe('<b>Czynszu</b> nie płacę. Czynszowy?');
    expect(highlight('Mam umowę, a nie umowy.', ['umowę'])).toBe('Mam <b>umowę</b>, a nie umowy.');
    expect(highlight('żółw i żółwie', ['żółw'])).toBe('<b>żółw</b> i żółwie');
  });

  it('prefers longer forms', () => {
    expect(highlight('wynajmujemy', ['wynajmuje', 'wynajmujemy'])).toBe('<b>wynajmujemy</b>');
  });
});

describe('messages', () => {
  it('escapes model text and underlines task V parts', () => {
    expect(underline('Anna była _w teatrze_ wczoraj.')).toBe('Anna była <u>w teatrze</u> wczoraj.');
    const lesson = lessonFor('2026-12-08');
    const task = { ...lesson.tasks[0]!, prompt: '1. Anna była _z mężem_ <tam>.' };
    const html = taskMessage(task);
    expect(html).toContain('<u>z mężem</u>');
    expect(html).toContain('&lt;tam&gt;');
  });

  it('renders the words of the day', () => {
    const html = wordsMessage(lessonFor('2026-12-08'));
    expect(html).toContain('<b>1. wynajmować</b>');
    expect(html).toContain('<i>rekcja:</i> wynajmować + B. (co?)');
  });

  it('puts the read-along tip before the text, so the recording is started first', () => {
    const lesson = lessonFor('2026-12-08');
    const words = wordsMessage(lesson);
    expect(words.indexOf(READ_ALONG)).toBeGreaterThan(0);
    expect(words.indexOf(READ_ALONG)).toBeLessThan(words.indexOf('<b>1. '));
    const reading = readingMessage(lesson);
    const firstLine = 'Anna ';
    expect(reading.indexOf(READ_ALONG)).toBeGreaterThan(0);
    expect(reading.indexOf(READ_ALONG)).toBeLessThan(reading.indexOf(firstLine));
  });

  it('highlights the day words in the reading text', () => {
    const html = readingMessage(lessonFor('2026-12-08'));
    expect(html).toContain('<b>wynajmuje</b>');
    expect(html).toContain('<b>Czynszu</b>');
  });

  it('explains each grammar example: the form in bold and why it is that form', () => {
    const lesson = lessonFor('2026-12-22');
    lesson.grammar.explained = [
      { sentence: 'Nie kupiłem biletu.', form: 'biletu', why: 'kupić bilet (co?), ale: nie kupić biletu (czego?) <dopełniacz>' },
      { sentence: 'Pomagam mamie.', form: '', why: 'celownik się nie zmienia' },
    ];
    const msg = grammarMessage(lesson);
    expect(msg).toContain('Przykłady — i dlaczego właśnie tak');
    expect(msg).toContain('▸ Nie kupiłem <b>biletu</b>.\n<i>kupić bilet (co?), ale: nie kupić biletu (czego?) &lt;dopełniacz&gt;</i>');
    expect(msg).toContain('▸ Pomagam mamie.\n<i>celownik się nie zmienia</i>');
    // Lessons made before the change still show their plain examples.
    expect(grammarMessage(lessonFor('2026-12-20'))).toContain('<b>Przykłady</b>\n▸ Nie mam czasu.');
  });

  it('counts words', () => {
    expect(countWords('Ala ma kota — i psa, 2 razy!')).toBe(7);
  });
});

describe('feedbackMessage', () => {
  it('shows grammar items with the score', () => {
    const html = feedbackMessage(
      fb({ items: [{ n: 1, given: 'możemy', ok: true, correct: 'możemy' }, { n: 2, given: 'podjąłaś', ok: false, correct: 'podjąłeś' }], score: 0.5 }),
      'text',
      null,
    );
    expect(html).toContain('Wynik: 1/2');
    expect(html).toContain('<s>podjąłaś</s> → <b>podjąłeś</b>');
  });

  it('shows rubric points, the pass mark and the word count for writing', () => {
    const task = lessonFor('2026-12-08').tasks[1]!;
    const html = feedbackMessage(
      fb({
        rubric: [
          { criterion: 'Wykonanie zadania (treść, forma, objętość)', points: 3.5, max: 5, comment: 'ok' },
          { criterion: 'Środki językowe (leksyka, składnia, styl)', points: 3, max: 5, comment: '' },
          { criterion: 'Poprawność językowa (gramatyka, ortografia, interpunkcja)', points: 2, max: 5, comment: '' },
        ],
        score: 8.5 / 15,
        corrections: [{ original: 'w sobota', better: 'w sobotę', why: 'w + B.', type: 'przypadek' }],
        improved: 'Zapraszam cię…',
      }),
      'photo',
      task,
    );
    expect(html).toContain('<i>Odczytałem:</i> „Zapraszam');
    expect(html).toContain('8,5/15 (57%)</b> — zdane');
    expect(html).toContain('3,5/5');
    expect(html).toContain('Liczba słów: <b>8</b> — poza limitem');
    expect(html).toContain('<s>w sobota</s> → <b>w sobotę</b>');
    expect(html).toContain('<blockquote expandable>');
  });

  it('asks to retry when not understood', () => {
    expect(feedbackMessage(fb({ understood: false, tip: 'Nagraj jeszcze raz.' }), 'voice', null)).toBe('🙈 Nagraj jeszcze raz.');
  });
});

describe('splitMessage', () => {
  it('splits on blank lines under the limit', () => {
    const parts = splitMessage(['a'.repeat(3000), 'b'.repeat(3000)].join('\n\n'));
    expect(parts).toEqual(['a'.repeat(3000), 'b'.repeat(3000)]);
  });

  it('cuts a single oversized block at line ends', () => {
    const block = Array.from({ length: 200 }, (_, i) => `linia ${i} ${'x'.repeat(40)}`).join('\n');
    const parts = splitMessage(block);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 4000)).toBe(true);
    expect(parts.join('').replace(/\n/g, '')).toBe(block.replace(/\n/g, ''));
  });

  it('hard-cuts a line longer than the limit without losing text', () => {
    const parts = splitMessage('z'.repeat(9000));
    expect(parts.map((p) => p.length)).toEqual([4000, 4000, 1000]);
  });
});
