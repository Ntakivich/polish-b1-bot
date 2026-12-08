import { config } from './config.js';
import { dayActivity } from './db.js';
import { generateText } from './gemini.js';
import type { Lesson } from './lesson-types.js';

// The end-of-day summary: what went well, what to watch, and a word of encouragement,
// written from what the learner actually did today. Numbers are computed here; the
// model only turns them (and its earlier feedback) into a short, warm message.

const POLL_LABELS: Record<string, string> = {
  review: 'powtórka słówek',
  reading: 'czytanie',
  grammar: 'gramatyka (quiz)',
  listening: 'słuchanie',
};
const TASK_LABELS: Record<string, string> = {
  grammar: 'zadanie gramatyczne',
  writing: 'pisanie',
  speaking: 'mówienie',
  news: 'opinia o wiadomościach',
};

export type DayFacts = { lines: string[]; details: string; active: boolean };

/** Plain facts about the day: a few lines for the learner, and details for the model. */
export function dayFacts(activity: Awaited<ReturnType<typeof dayActivity>>): DayFacts {
  const lines: string[] = [];
  const details: string[] = [];
  const quizTotal = activity.polls.reduce((n, p) => n + p.total, 0);
  const quizRight = activity.polls.reduce((n, p) => n + p.right, 0);
  if (quizTotal) {
    lines.push(`quizy: ${quizRight}/${quizTotal} (${Math.round((quizRight / quizTotal) * 100)}%)`);
    for (const p of activity.polls) details.push(`Quiz ${POLL_LABELS[p.kind] ?? p.kind}: ${p.right}/${p.total} poprawnie.`);
  }
  const tasks = activity.answers.filter((a) => TASK_LABELS[a.task]);
  if (tasks.length) lines.push(`zadania otwarte: ${new Set(tasks.map((t) => t.task)).size}`);
  for (const a of tasks) {
    const fb = a.feedback ?? {};
    const score = typeof fb.score === 'number' ? `${Math.round(fb.score * 100)}%` : 'bez oceny';
    const errors = (fb.corrections ?? []).map((c: any) => `${c.type}: „${c.original}” → „${c.better}”`).join('; ');
    details.push(
      `${TASK_LABELS[a.task]} (${a.kind === 'voice' ? 'głosówka' : a.kind === 'photo' ? 'zdjęcie kartki' : 'tekst'}): wynik ${score}.` +
        (fb.praise ? ` Pochwała: ${fb.praise}` : '') +
        (errors ? ` Błędy: ${errors}.` : ' Bez błędów.'),
    );
  }
  if (activity.chats) {
    lines.push(`rozmowy: ${activity.chats}`);
    details.push(`Wiadomości w swobodnej rozmowie po polsku: ${activity.chats}.`);
  }
  return { lines, details: details.join('\n'), active: quizTotal > 0 || tasks.length > 0 || activity.chats > 0 };
}

const SYSTEM = `Jesteś ciepłym, konkretnym trenerem języka polskiego. Piszesz krótkie podsumowanie dnia nauki
dla dorosłego cudzoziemca, który przygotowuje się do egzaminu certyfikatowego B1. Piszesz wyłącznie po polsku,
prostym językiem (B1), na „ty”. Struktura (zwykły tekst, bez Markdownu, bez nagłówków):
1) Co dziś wyszło dobrze — konkretnie, na podstawie danych (1–2 zdania).
2) Na co zwrócić uwagę — 1–2 konkretne rzeczy z błędów ucznia, każda z krótką wskazówką lub przykładem.
   Jeśli błędów nie było, zaproponuj jeden mały następny krok.
3) Motywujące zakończenie dopasowane do dnia (np. do tematu lekcji, wyniku, wysiłku) — szczere, bez przesady.
Maksymalnie 700 znaków. Emoji: najwyżej jedno, zabawne zwierzątko (np. 🦔🐙🦖🦦). Nie wymyślaj faktów,
których nie ma w danych. Jeśli uczeń zrobił niewiele, pochwal za to, że w ogóle ćwiczył, i zachęć bez presji.`;

export async function daySummary(userId: number, day: string, lesson: Lesson | null): Promise<{ facts: DayFacts; text: string } | null> {
  const facts = dayFacts(await dayActivity(userId, day));
  if (!facts.active) return null;
  const res = await generateText({
    models: config.reviewModels,
    system: SYSTEM,
    parts: [
      {
        text: `${lesson ? `Temat lekcji: ${lesson.theme.block} → ${lesson.theme.topic}. Gramatyka dnia: ${lesson.grammar.title}.\n` : ''}Dane z dzisiaj:\n${facts.details}`,
      },
    ],
    thinking: 'low',
  });
  return { facts, text: res.text };
}
