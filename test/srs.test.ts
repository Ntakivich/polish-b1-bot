import { describe, expect, it } from 'vitest';
import type { CardRow } from '../src/db.js';
import { buildReviewQuiz, pickDue, REVIEW_SIZE } from '../src/srs.js';

describe('review quiz', () => {
  it('puts the right answer in every position, not always last', () => {
    const pool = 'abcdefghij'.split('').map((w) => ({ word: w, info: { definition: `def ${w}`, pos: 'rzeczownik', example: '' } }));
    const due = pool.slice(0, 8).map((p) => ({ word: p.word, info: p.info, card: {}, dueAt: new Date() }));
    const positions = [0, 0, 0, 0];
    // Real seeds: days since 1970 + Telegram user ids (large numbers broke the old shuffle).
    for (const userId of [42, 123456789, 5512345678]) {
      for (let day = 20400; day < 20440; day++) {
        for (const q of buildReviewQuiz(due, pool, day + userId)) {
          expect(q.options[q.correct]).toBe(q.question.includes('definicji') ? q.word : `def ${q.word}`);
          positions[q.correct]!++;
        }
      }
    }
    const total = positions.reduce((a, b) => a + b, 0);
    for (const n of positions) expect(n / total).toBeGreaterThan(0.18);
  });
});

describe('choosing due words', () => {
  // A backlog: 10 lessons × 8 words, all due, the oldest lesson most overdue.
  const backlog: CardRow[] = Array.from({ length: 80 }, (_, i) => ({
    word: `w${i}`,
    info: {},
    card: {},
    dueAt: new Date(2026, 11, 8 + Math.floor(i / 8)),
    lessonDay: `2026-12-${String(8 + Math.floor(i / 8)).padStart(2, '0')}`,
  }));

  it('takes words from many lessons, not only the oldest ones', () => {
    const picked = pickDue(backlog, REVIEW_SIZE, 20444);
    expect(picked).toHaveLength(12);
    expect(new Set(picked.map((c) => c.lessonDay)).size).toBe(10); // every lesson, then two more
    expect(new Set(picked.map((c) => c.word)).size).toBe(12);
  });

  it('asks different words on different days', () => {
    const a = pickDue(backlog, REVIEW_SIZE, 1).map((c) => c.word);
    const b = pickDue(backlog, REVIEW_SIZE, 2).map((c) => c.word);
    expect(a).not.toEqual(b);
  });

  it('returns everything when fewer words are due', () => {
    expect(pickDue(backlog.slice(0, 5), REVIEW_SIZE, 3)).toHaveLength(5);
  });
});
