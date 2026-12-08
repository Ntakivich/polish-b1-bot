import type { Part } from '@google/genai';
import { config } from './config.js';
import { SPEAKING_RUBRIC, WRITING_RUBRIC } from './content/exam.js';
import { generateJson, generateText } from './gemini.js';
import type { Lesson, OpenTask } from './lesson-types.js';

// Feedback policy (see README → research): explicit correction with a one-line rule,
// at most 5 corrections, the learner's meaning kept (LLMs tend to over-edit), the
// day's target grammar first, scores per official exam criteria. Voice and photo
// answers are transcribed verbatim first and the transcript is shown back to the
// learner, because speech recognition and OCR silently "fix" endings and diacritics.

export const ERROR_TYPES = [
  'przypadek',
  'odmiana czasownika',
  'aspekt',
  'rodzaj i liczba',
  'przyimek',
  'szyk zdania',
  'słownictwo',
  'styl',
  'ortografia',
  'interpunkcja',
  'inne',
] as const;

export type Correction = { original: string; better: string; why: string; type: string };
export type RubricScore = { criterion: string; points: number; max: number; comment: string };
export type ItemCheck = { n: number; given: string; ok: boolean; correct: string };

export type Feedback = {
  /** False when the message is clearly not an attempt at the task (e.g. a question) — it goes to free chat. */
  isAnswer: boolean;
  /** What the learner wrote/said, verbatim (errors kept). */
  transcript: string;
  /** False if the audio/photo was unreadable or the text is not a real attempt. */
  understood: boolean;
  items: ItemCheck[];
  rubric: RubricScore[];
  /** 0–1: share of grammar items right, or rubric points / max. */
  score: number | null;
  praise: string;
  corrections: Correction[];
  /** A corrected, natural version of the whole answer, keeping the learner's ideas. */
  improved: string;
  tip: string;
  usedWords: string[];
};

export type Incoming =
  | { kind: 'text'; text: string }
  | { kind: 'voice'; data: Uint8Array; mimeType: string }
  | { kind: 'photo'; data: Uint8Array; mimeType: string };

/** A task that is not part of the lesson: the opinion question under the news digest. */
export function newsTask(question: string): OpenTask {
  return {
    id: 'news',
    part: 'speaking',
    title: 'Opinia o wiadomościach',
    instruction: 'Proszę wyrazić swoją opinię i ją uzasadnić.',
    prompt: question,
  };
}

const str = { type: 'string' };
const FEEDBACK_SCHEMA = {
  type: 'object',
  properties: {
    is_answer: { type: 'boolean' },
    transcript: str,
    understood: { type: 'boolean' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { n: { type: 'integer' }, given: str, ok: { type: 'boolean' }, correct: str },
        required: ['n', 'given', 'ok', 'correct'],
      },
    },
    rubric: {
      type: 'array',
      items: {
        type: 'object',
        properties: { criterion: str, points: { type: 'number' }, comment: str },
        required: ['criterion', 'points', 'comment'],
      },
    },
    praise: str,
    corrections: {
      type: 'array',
      maxItems: 5,
      items: {
        type: 'object',
        properties: { original: str, better: str, why: str, type: { type: 'string', enum: [...ERROR_TYPES] } },
        required: ['original', 'better', 'why', 'type'],
      },
    },
    improved: str,
    tip: str,
    used_words: { type: 'array', items: str },
  },
  required: ['is_answer', 'transcript', 'understood', 'items', 'rubric', 'praise', 'corrections', 'improved', 'tip', 'used_words'],
};

const SYSTEM = `Jesteś życzliwym, ale wymagającym egzaminatorem i lektorem języka polskiego jako obcego.
Sprawdzasz odpowiedź dorosłego cudzoziemca, który przygotowuje się do państwowego egzaminu certyfikatowego B1.
Piszesz wyłącznie po polsku, prostym językiem (poziom B1), zwracasz się do ucznia na „ty”.
Zasady:
- is_answer: false TYLKO wtedy, gdy wiadomość wyraźnie nie jest próbą wykonania zadania (np. pytanie o coś
  innego, prośba, rozmowa na inny temat). Wtedy pozostałe pola mogą być puste. Słaba lub krótka odpowiedź
  to nadal odpowiedź (is_answer: true).
- transcript: dla głosówki i zdjęcia — DOKŁADNIE to, co uczeń powiedział / napisał, ze wszystkimi błędami,
  bez poprawiania końcówek ani polskich znaków; dla tekstu — "" (tekst już znamy).
- understood: false, jeśli nagranie jest ciche/niezrozumiałe, zdjęcie nieczytelne albo tekst nie jest prawdziwą
  próbą; wtedy w tip poproś uprzejmie o ponowienie.
- Poprawiaj maksymalnie 5 rzeczy, od najważniejszych: błędy utrudniające zrozumienie, błędy w gramatyce dnia,
  przypadki, odmiana czasowników i aspekt, potem reszta. Nie poprawiaj rzeczy poprawnych i nie zmieniaj stylu
  na „ładniejszy”. "original" — dokładny fragment ucznia, "better" — poprawiony fragment, "why" — jedna krótka
  reguła (np. „po «nie» dopełniacz: nie mam czasu”), "type" — kategoria błędu.
- Brak polskich znaków (np. „zle” zamiast „źle”) to błąd ortograficzny — wspomnij o nim raz, łagodnie.
- improved: cała odpowiedź poprawiona i naturalna, z zachowaniem myśli ucznia (bez dopisywania nowych treści).
- praise: jedna konkretna, szczera pochwała (co dokładnie było dobrze).
- tip: jedna praktyczna rada na następny raz (może dotyczyć egzaminu).
- Przy głosówkach nie oceniaj pojedynczych głosek — model mowy nie robi tego wiarygodnie. Jeśli jakieś słowa
  były trudne do zrozumienia, wspomnij o tym delikatnie w tip.
- used_words: słowa dnia, których uczeń użył (w dowolnej formie).
- Bez emoji w polach tekstowych (najwyżej jedno zabawne zwierzątko w praise, np. 🦔 albo 🦖).`;

function rubricFor(task: OpenTask) {
  if (task.part === 'writing') return WRITING_RUBRIC;
  if (task.part === 'speaking') return SPEAKING_RUBRIC;
  return [];
}

function taskBrief(task: OpenTask, lesson: Lesson | null, incoming: Incoming): string {
  const lines = [`ZADANIE: ${task.title}`, `Polecenie: ${task.instruction}`, task.prompt];
  if (task.key?.length) {
    lines.push(
      '',
      `KLUCZ (poprawne odpowiedzi w kolejności punktów): ${task.key.map((k, i) => `${i + 1}) ${k}`).join('; ')}`,
      'W polu items oceń KAŻDY punkt 1–5: given (co napisał uczeń, "" jeśli brak), ok (czy poprawne — akceptuj też',
      'inne w pełni poprawne warianty, np. inny szyk), correct (poprawna odpowiedź). rubric zostaw puste.',
    );
  }
  const rubric = rubricFor(task);
  if (rubric.length) {
    lines.push(
      '',
      'Oceń według kryteriów egzaminu (punkty co 0,5; bądź realistyczny, jak egzaminator B1):',
      ...rubric.map((r) => `- ${r.criterion}: 0–${r.max}`),
      'items zostaw puste.',
    );
  }
  if (task.minWords && incoming.kind === 'text') {
    const n = incoming.text.split(/\s+/).filter(Boolean).length;
    lines.push(`Wymagana długość: ${task.minWords}–${task.maxWords} słów. Tekst ucznia ma ${n} słów — uwzględnij to w ocenie objętości.`);
  } else if (task.minWords) {
    lines.push(`Wymagana długość: ${task.minWords}–${task.maxWords} słów — policz słowa w transkrypcji i uwzględnij to w ocenie objętości.`);
  }
  if (task.voice && incoming.kind !== 'voice') lines.push('To zadanie ustne, ale uczeń odpowiedział pisemnie — oceń treść i język normalnie.');
  if (lesson) {
    lines.push('', `Słowa dnia: ${lesson.words.map((w) => w.word).join(', ')}`, `Gramatyka dnia: ${lesson.grammar.title}`);
  }
  return lines.join('\n');
}

type RawFeedback = {
  is_answer: boolean;
  transcript: string;
  understood: boolean;
  items: ItemCheck[];
  rubric: { criterion: string; points: number; comment: string }[];
  praise: string;
  corrections: Correction[];
  improved: string;
  tip: string;
  used_words: string[];
};

export function mediaPart(incoming: Exclude<Incoming, { kind: 'text' }>): Part {
  return { inlineData: { mimeType: incoming.mimeType, data: Buffer.from(incoming.data).toString('base64') } };
}

export function answerParts(intro: string, incoming: Incoming): Part[] {
  if (incoming.kind === 'text') return [{ text: `${intro}\n\nODPOWIEDŹ UCZNIA (tekst):\n"""${incoming.text}"""` }];
  const what = incoming.kind === 'voice' ? 'nagranie głosowe' : 'zdjęcie odręcznie napisanego tekstu';
  // For images the docs recommend the media part first, then the text.
  return [mediaPart(incoming), { text: `${intro}\n\nODPOWIEDŹ UCZNIA: ${what} (w załączniku).` }];
}

/** Normalises the model output against the rubric; computes the score in code. */
export function normaliseFeedback(raw: RawFeedback, task: OpenTask, incoming: Incoming): Feedback {
  const rubricDef = rubricFor(task);
  const rubric: RubricScore[] = rubricDef.map((def, i) => {
    const got = raw.rubric?.find((r) => r.criterion?.trim() === def.criterion) ?? raw.rubric?.[i];
    const points = Math.max(0, Math.min(def.max, Math.round((Number(got?.points) || 0) * 2) / 2));
    return { criterion: def.criterion, points, max: def.max, comment: String(got?.comment ?? '').trim() };
  });
  const items: ItemCheck[] = task.key?.length
    ? task.key.map((correct, i) => {
        const got = raw.items?.find((it) => it.n === i + 1) ?? raw.items?.[i];
        return { n: i + 1, given: String(got?.given ?? '').trim(), ok: Boolean(got?.ok), correct: String(got?.correct || correct).trim() };
      })
    : [];
  const understood = raw.understood !== false;
  let score: number | null = null;
  if (understood && items.length) score = items.filter((i) => i.ok).length / items.length;
  else if (understood && rubric.length) score = rubric.reduce((a, r) => a + r.points, 0) / rubric.reduce((a, r) => a + r.max, 0);

  return {
    isAnswer: raw.is_answer !== false,
    transcript: incoming.kind === 'text' ? incoming.text : String(raw.transcript ?? '').trim(),
    understood,
    items,
    rubric,
    score,
    praise: String(raw.praise ?? '').trim(),
    corrections: (raw.corrections ?? [])
      .filter((c) => c.original?.trim() && c.better?.trim() && c.original.trim() !== c.better.trim())
      .slice(0, 5),
    improved: String(raw.improved ?? '').trim(),
    tip: String(raw.tip ?? '').trim(),
    usedWords: raw.used_words ?? [],
  };
}

export async function reviewAnswer(opts: { task: OpenTask; lesson: Lesson | null; incoming: Incoming }): Promise<Feedback> {
  const { task, lesson, incoming } = opts;
  const raw = await generateJson<RawFeedback>({
    models: config.reviewModels,
    system: SYSTEM,
    parts: answerParts(taskBrief(task, lesson, incoming), incoming),
    schema: FEEDBACK_SCHEMA,
    thinking: 'low',
  });
  return normaliseFeedback(raw, task, incoming);
}

/** “Explain more”: a longer explanation of the corrections, on request (the Duolingo “Explain my answer” pattern). */
export async function explainFeedback(answerText: string, feedback: Feedback): Promise<string> {
  const corrections = feedback.corrections.map((c) => `„${c.original}” → „${c.better}” (${c.why})`).join('\n');
  const res = await generateText({
    models: config.reviewModels,
    system:
      'Jesteś cierpliwym lektorem języka polskiego. Objaśniasz błędy ucznia na poziomie B1, wyłącznie po polsku, na „ty”. Dla każdego błędu: reguła prostymi słowami, 2 dodatkowe przykłady poprawnych zdań, jak zapamiętać. Bez wstępów, maks. 1200 znaków. Formatowanie: tylko zwykły tekst, akapity i myślniki.',
    parts: [{ text: `Odpowiedź ucznia:\n${answerText}\n\nPoprawki:\n${corrections || '(brak — wyjaśnij, co było dobrze i jak mówić jeszcze naturalniej)'}` }],
    thinking: 'low',
  });
  return res.text;
}
