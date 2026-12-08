import { describe, expect, it } from 'vitest';
import { newsTask, normaliseFeedback } from '../src/review.js';
import { buildReviewQuiz } from '../src/srs.js';
import { lessonFor } from './fixtures.js';

const raw = (over: object = {}) => ({
  is_answer: true,
  transcript: '',
  understood: true,
  items: [],
  rubric: [],
  praise: 'Dobrze.',
  corrections: [],
  improved: '',
  tip: '',
  used_words: [],
  ...over,
});

describe('normaliseFeedback', () => {
  const lesson = lessonFor('2026-12-08');
  const [grammar, writing, speaking] = lesson.tasks as [any, any, any];

  it('scores grammar items against the key, filling gaps', () => {
    const fb = normaliseFeedback(
      raw({ items: [{ n: 1, given: 'możemy', ok: true, correct: 'możemy' }, { n: 3, given: 'zastanawiasz', ok: false, correct: '' }] }),
      grammar,
      { kind: 'text', text: '1. możemy 3. zastanawiasz' },
    );
    expect(fb.items).toHaveLength(5);
    expect(fb.items[2]).toEqual({ n: 3, given: 'zastanawiasz', ok: false, correct: 'zastanawiasz się' });
    expect(fb.items[1]!.ok).toBe(false);
    expect(fb.score).toBeCloseTo(0.2);
  });

  it('clamps rubric points to the official maximum in half points', () => {
    const fb = normaliseFeedback(
      raw({
        rubric: [
          { criterion: 'Wykonanie zadania (treść, forma, objętość)', points: 7, comment: '' },
          { criterion: 'x', points: 3.3, comment: '' },
          { criterion: 'y', points: -1, comment: '' },
        ],
      }),
      writing,
      { kind: 'text', text: 'tekst' },
    );
    expect(fb.rubric.map((r) => r.points)).toEqual([5, 3.5, 0]);
    expect(fb.score).toBeCloseTo(8.5 / 15);
    expect(fb.transcript).toBe('tekst');
  });

  it('uses the speaking rubric for the news opinion', () => {
    const fb = normaliseFeedback(raw({ rubric: [] }), newsTask('Co myślisz?'), { kind: 'voice', data: new Uint8Array(), mimeType: 'audio/ogg' });
    expect(fb.rubric).toHaveLength(4);
    expect(fb.score).toBe(0);
  });

  it('does not score unreadable answers and drops no-op corrections', () => {
    const fb = normaliseFeedback(
      raw({ understood: false, corrections: [{ original: 'a', better: 'a', why: '', type: 'inne' }] }),
      speaking,
      { kind: 'photo', data: new Uint8Array(), mimeType: 'image/jpeg' },
    );
    expect(fb.score).toBeNull();
    expect(fb.corrections).toEqual([]);
  });

  it('flags messages that are not answers', () => {
    expect(normaliseFeedback(raw({ is_answer: false }), writing, { kind: 'text', text: '?' }).isAnswer).toBe(false);
  });
});

describe('buildReviewQuiz', () => {
  const pool = lessonFor('2026-12-08').words.map((w) => ({ word: w.word, info: { definition: w.definition, pos: w.pos, example: w.examples[0]! } }));
  const due = pool.slice(0, 4).map((p) => ({ word: p.word, info: p.info, card: {}, dueAt: new Date() }));

  it('makes one valid poll per due card, alternating the direction', () => {
    const quiz = buildReviewQuiz(due, pool, 7);
    expect(quiz).toHaveLength(4);
    for (const q of quiz) {
      expect(q.options).toHaveLength(4);
      expect(new Set(q.options).size).toBe(4);
      const info = pool.find((p) => p.word === q.word)!.info;
      expect([q.word, info.definition]).toContain(q.options[q.correct]);
      expect(q.question.length).toBeLessThanOrEqual(300);
    }
    expect(new Set(quiz.map((q) => q.question.startsWith('🐘 Co znaczy'))).size).toBe(2);
  });

  it('skips cards without enough distractors', () => {
    expect(buildReviewQuiz(due.slice(0, 1), pool.slice(0, 2), 1)).toEqual([]);
  });
});
