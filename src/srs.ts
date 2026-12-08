import { DefaultScheduler, Rating } from 'ts-fsrs';
import { addCards, dueCards, getCard, updateCard, type CardRow } from './db.js';
import type { QuizItem, WordCard } from './lesson-types.js';

// Spaced repetition with FSRS (ts-fsrs v6, FSRS-7 model). Every taught word becomes a
// card per learner; reviews are quiz polls, and the poll answer rates the card
// (right → Good, wrong → Again). Cards are scheduled in whole days: a daily bot has
// no use for FSRS's minute-level learning steps.

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler>>;
let scheduler: Promise<Scheduler> | undefined;
function fsrs() {
  return (scheduler ??= DefaultScheduler({ desiredRetention: 0.9, enableShortTerm: false, enableFuzz: true, maximumInterval: 365 }));
}

export type CardInfo = { definition: string; pos: string; example: string };

/** ts-fsrs validates Date fields; JSON storage turns them into strings. */
function revive(card: any) {
  return { ...card, dueAt: new Date(card.dueAt), lastReviewAt: card.lastReviewAt ? new Date(card.lastReviewAt) : null };
}

/** The first review is tomorrow morning: today the words already come back in the texts. */
export async function addLessonWords(userId: number, words: WordCard[], firstReview: Date) {
  const s = await fsrs();
  await addCards(
    userId,
    words.map((w) => ({
      word: w.word,
      info: { definition: w.definition, pos: w.pos, example: w.examples[0] ?? '' } satisfies CardInfo,
      card: s.newCard({ now: firstReview }),
      dueAt: firstReview,
    })),
  );
}

/** Rates a card after a quiz answer. Returns the next due date. */
export async function rateCard(userId: number, word: string, correct: boolean, now = new Date()): Promise<Date | null> {
  const row = await getCard(userId, word);
  if (!row) return null;
  const s = await fsrs();
  const grade = correct ? Rating.Good : Rating.Again;
  const { card, revlog } = s.review({ card: revive(row.card), grade, now });
  // Again: see it again tomorrow, not in ten minutes.
  const dueAt = correct ? new Date(card.dueAt) : new Date(now.getTime() + 20 * 3600_000);
  await updateCard(userId, word, { ...card, dueAt }, dueAt, grade, revlog);
  return dueAt;
}

function shuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let x = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Builds review polls for due cards. Distractors come from the learner's other cards
 * (or today's lesson), preferring the same part of speech so the choice is not trivial.
 */
export function buildReviewQuiz(due: CardRow[], pool: { word: string; info: CardInfo }[], seed: number): (QuizItem & { word: string })[] {
  const out: (QuizItem & { word: string })[] = [];
  due.forEach((row, i) => {
    const info = row.info as CardInfo;
    const posHead = info.pos.split(/[ ,]/)[0];
    const others = pool.filter((p) => p.word.toLowerCase() !== row.word.toLowerCase());
    const samePos = others.filter((p) => p.info.pos.split(/[ ,]/)[0] === posHead);
    const candidates = shuffle(samePos.length >= 3 ? samePos : others, seed + i).slice(0, 3);
    if (candidates.length < 2) return;

    const askWord = (seed + i) % 2 === 0;
    const correctText = askWord ? row.word : info.definition;
    const options = shuffle([correctText, ...candidates.map((c) => (askWord ? c.word : c.info.definition))], seed * 31 + i).map((o) =>
      o.length > 100 ? `${o.slice(0, 99)}…` : o,
    );
    if (new Set(options).size !== options.length) return;
    const correct = options.indexOf(correctText.length > 100 ? `${correctText.slice(0, 99)}…` : correctText);
    const question = askWord ? `🐘 Które słowo pasuje do definicji?\n„${info.definition}”` : `🐘 Co znaczy słowo „${row.word}”?`;
    out.push({
      id: `review:${row.word}`,
      word: row.word,
      question: question.slice(0, 300),
      options,
      correct,
      explanation: (info.example ? `${row.word} — np. „${info.example}”` : `${row.word}: ${info.definition}`).slice(0, 200),
    });
  });
  return out;
}

export async function dueReviewQuiz(userId: number, lessonPool: WordCard[], now: Date, limit = 8) {
  const due = await dueCards(userId, now, limit);
  if (!due.length) return [];
  // Distractor pool: other due/recent cards plus the lesson words.
  const more = await dueCards(userId, new Date(now.getTime() + 60 * 86_400_000), 40);
  const pool = new Map<string, { word: string; info: CardInfo }>();
  for (const p of [
    ...more.map((r) => ({ word: r.word, info: r.info as CardInfo })),
    ...lessonPool.map((w) => ({ word: w.word, info: { definition: w.definition, pos: w.pos, example: w.examples[0] ?? '' } })),
  ]) {
    if (!pool.has(p.word.toLowerCase())) pool.set(p.word.toLowerCase(), p);
  }
  return buildReviewQuiz(due, [...pool.values()], Math.floor(now.getTime() / 86_400_000) + userId);
}
