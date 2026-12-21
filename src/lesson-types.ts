import type { ExamPartId, GrammarTaskType, ListeningFormat, SpeakingKind } from './content/exam.js';
import type { DayTheme } from './content/topics.js';
import type { Turn } from './gemini.js';

export type WordCard = {
  /** Dictionary form: nominative singular / infinitive (with "się" if reflexive). */
  word: string;
  /** e.g. "rzeczownik, r. ż." or "czasownik ndk". */
  pos: string;
  /** Key forms: "D. lm. spraw" or the aspect pair "kupować (ndk) / kupić (dk)". */
  forms: string;
  /** Short Polish definition, as in a monolingual learner's dictionary (≤ 90 chars). */
  definition: string;
  examples: string[];
  collocations: string[];
  /** Case government, e.g. "bać się + D. (kogo? czego?)", or "". */
  government: string;
  /** A typical learner mistake or usage note, or "". */
  tip: string;
};

/** A grammar example: the form the rule is about (bolded) and why it is that form. */
export type GrammarExample = { sentence: string; form: string; why: string };

/** A closed question, sent as a Telegram quiz poll and checked instantly. */
export type QuizItem = {
  id: string;
  question: string;
  options: string[];
  correct: number;
  /** Shown after answering (≤ 200 chars). */
  explanation: string;
};

/** An open task: the learner answers by text, voice or a photo of handwriting. */
export type OpenTask = {
  id: string;
  part: ExamPartId;
  /** Short heading, e.g. "Pisanie: zaproszenie". */
  title: string;
  /** The official-style instruction. */
  instruction: string;
  /** The task itself (situation, items to transform, topic…). */
  prompt: string;
  /** Model answers for grammar items, one per item. */
  key?: string[];
  minWords?: number;
  maxWords?: number;
  /** Speaking tasks prefer voice answers. */
  voice?: boolean;
};

export type Lesson = {
  day: string; // YYYY-MM-DD in config.timezone
  theme: DayTheme;
  title: string;
  words: WordCard[];
  /** Words from earlier lessons woven into today's texts. */
  reviewWords: string[];
  grammar: {
    id: string;
    title: string;
    rule: string;
    /** Example sentences: today's explained ones, or the stored examples of the rule. */
    examples: string[];
    /** Examples on today's topic, each with why it is that form (lessons from before 2026-12-22 have none). */
    explained?: GrammarExample[];
    /** Exam-style closed items (grammar tasks I, II, III, VII, VIII). */
    task: GrammarTaskType;
    quiz: QuizItem[];
  };
  /** `highlights`: the exact forms of today's words used in the text, to bold them. */
  reading: { title: string; text: string; highlights: string[]; quiz: QuizItem[] };
  listening: { format: ListeningFormat; title: string; intro: string; turns: Turn[]; quiz: QuizItem[] };
  speakingKind: SpeakingKind;
  tasks: OpenTask[];
};

/** Which open tasks come with which part of the day. */
export const TASKS_BY_STAGE = {
  reading: ['grammar', 'writing'] as ExamPartId[],
  evening: ['speaking'] as ExamPartId[],
};
