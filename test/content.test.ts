import { describe, expect, it } from 'vitest';
import { dailyFormats, GRAMMAR_TASKS, WRITING_LONG, WRITING_SHORT } from '../src/content/exam.js';
import { GRAMMAR } from '../src/content/grammar.js';
import { THEME_CYCLE, TOPIC_BLOCKS } from '../src/content/topics.js';
import { addDays, grammarPlan, themeFor } from '../src/lesson.js';

describe('official topic catalogue', () => {
  it('has the 16 blocks of Katalog B', () => {
    expect(TOPIC_BLOCKS).toHaveLength(16);
  });

  it('cycles through every subtopic exactly once', () => {
    const total = TOPIC_BLOCKS.reduce((n, b) => n + b.subtopics.length, 0);
    expect(THEME_CYCLE).toHaveLength(total);
    expect(new Set(THEME_CYCLE.map((t) => `${t.blockId}|${t.topic}`)).size).toBe(total);
  });

  it('changes the topic block every day, across the whole cycle', () => {
    let day = '2026-12-08';
    for (let i = 0; i < THEME_CYCLE.length + 5; i++) {
      const next = addDays(day, 1);
      expect(themeFor(next).blockId, `${day} → ${next}`).not.toBe(themeFor(day).blockId);
      day = next;
    }
  });
});

describe('grammar syllabus', () => {
  it('covers every task of the exam grammar module', () => {
    const tasks = new Set(GRAMMAR.map((g) => g.task));
    for (const t of Object.keys(GRAMMAR_TASKS)) expect(tasks.has(t as never), `task ${t}`).toBe(true);
  });

  it('has unique ids, rules and examples', () => {
    expect(new Set(GRAMMAR.map((g) => g.id)).size).toBe(GRAMMAR.length);
    for (const g of GRAMMAR) {
      expect(g.rule.length).toBeGreaterThan(50);
      expect(g.examples.length).toBeGreaterThanOrEqual(2);
      // Rules are sent as Telegram HTML: only <b>, <i> and <u> tags, balanced.
      const tags = g.rule.match(/<\/?([a-z]+)>/g) ?? [];
      for (const t of tags) expect(['<b>', '</b>', '<i>', '</i>', '<u>', '</u>']).toContain(t);
      for (const name of ['b', 'i']) {
        expect((g.rule.match(new RegExp(`<${name}>`, 'g')) ?? []).length, `${g.id} <${name}>`).toBe(
          (g.rule.match(new RegExp(`</${name}>`, 'g')) ?? []).length,
        );
      }
    }
  });

  it('pairs each day with a closed quiz task and an open written task', () => {
    let day = '2026-12-08';
    const open = new Set<string>();
    for (let i = 0; i < GRAMMAR.length * 2; i++) {
      const plan = grammarPlan(day);
      expect(GRAMMAR_TASKS[plan.quizPoint.task].mode).toBe('closed');
      expect(GRAMMAR_TASKS[plan.openTask].mode).toBe('open');
      open.add(plan.openTask);
      day = addDays(day, 1);
    }
    expect([...open].sort()).toEqual(['IV', 'V', 'VI']);
  });
});

describe('daily exam formats', () => {
  it('alternates short and long writing tasks with the official forms', () => {
    const a = dailyFormats('2026-12-08');
    const b = dailyFormats('2026-12-09');
    expect(a.writing.length).not.toBe(b.writing.length);
    for (const f of [a, b]) {
      expect([...WRITING_SHORT, ...WRITING_LONG]).toContain(f.writing.form);
    }
  });

  it('rotates through all listening formats within a week', () => {
    const seen = new Set<string>();
    let day = '2026-12-08';
    for (let i = 0; i < 7; i++) {
      seen.add(dailyFormats(day).listening);
      day = addDays(day, 1);
    }
    expect(seen).toEqual(new Set(['dialog', 'wywiad', 'komunikat', 'opinie']));
  });
});
