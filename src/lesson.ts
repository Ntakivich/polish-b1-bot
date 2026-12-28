import { config } from './config.js';
import {
  dailyFormats,
  dayNumber,
  GRAMMAR_TASKS,
  LISTENING_FORMATS,
  READING_INSTRUCTIONS,
  SPEAKING,
  WRITING_LIMITS,
  type GrammarTaskType,
  type ListeningFormat,
} from './content/exam.js';
import { GRAMMAR, type GrammarPoint } from './content/grammar.js';
import { THEME_CYCLE, type DayTheme } from './content/topics.js';
import { getLesson, getRecentLessons, getUsedWords, saveLesson } from './db.js';
import { generateJson, HEDGE_MS } from './gemini.js';
import type { GrammarExample, Lesson, OpenTask, QuizItem, WordCard } from './lesson-types.js';
import { shuffle } from './srs.js';

export const NEW_WORDS_PER_DAY = 8;
/** Words from 1, 3, 7 and 14 lessons ago come back in today's texts (the per-user FSRS quiz does the rest). */
const REVIEW_INTERVALS = [1, 3, 7, 14];

// ---- dates -----------------------------------------------------------------

export function today(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---- the day's plan --------------------------------------------------------

export function themeFor(day: string): DayTheme {
  return THEME_CYCLE[dayNumber(day) % THEME_CYCLE.length]!;
}

const CLOSED_TASKS = new Set<GrammarTaskType>(['I', 'II', 'III', 'VII', 'VIII']);
const OPEN_ROTATION: GrammarTaskType[] = ['IV', 'V', 'VI'];

/**
 * The grammar point of the day, plus what the two grammar exercises practise:
 * the quiz polls (closed exam tasks) and the written task (open exam tasks).
 * If today's point is a closed-task topic, the written task cycles through IV/V/VI;
 * if it is an open-task topic, the polls revisit an earlier closed-task topic
 * (mixing grammar categories in review helps — interleaving).
 */
export function grammarPlan(day: string): { point: GrammarPoint; quizPoint: GrammarPoint; openTask: GrammarTaskType; openPoint: GrammarPoint | null } {
  const n = dayNumber(day);
  const point = GRAMMAR[n % GRAMMAR.length]!;
  const closed = GRAMMAR.filter((g) => CLOSED_TASKS.has(g.task));
  if (CLOSED_TASKS.has(point.task)) {
    return { point, quizPoint: point, openTask: OPEN_ROTATION[n % OPEN_ROTATION.length]!, openPoint: null };
  }
  return { point, quizPoint: closed[(n * 7) % closed.length]!, openTask: point.task, openPoint: point };
}

export function pickReviewWords(recent: Lesson[]): string[] {
  const out: string[] = [];
  for (const interval of REVIEW_INTERVALS) {
    const lesson = recent[interval - 1];
    if (!lesson?.words.length) continue;
    const take = interval <= 3 ? 2 : 1;
    for (let i = 0; i < Math.min(take, lesson.words.length); i++) out.push(lesson.words[i]!.word);
  }
  return [...new Set(out)];
}

// ---- schemas ---------------------------------------------------------------

const str = { type: 'string' };
const strList = (min: number, max: number) => ({ type: 'array', items: str, minItems: min, maxItems: max });
const quizSchema = (min: number, max: number, withType = false) => ({
  type: 'array',
  minItems: min,
  maxItems: max,
  items: {
    type: 'object',
    properties: {
      ...(withType ? { type: { type: 'string', enum: ['choice', 'truefalse', 'cloze'] } } : {}),
      question: str,
      options: strList(2, 4),
      correct: { type: 'integer' },
      explanation: str,
    },
    required: [...(withType ? ['type'] : []), 'question', 'options', 'correct', 'explanation'],
  },
});

const PART_A_SCHEMA = {
  type: 'object',
  properties: {
    title: str,
    words: {
      type: 'array',
      minItems: 10,
      maxItems: 10,
      items: {
        type: 'object',
        properties: {
          word: str,
          pos: str,
          forms: str,
          definition: str,
          examples: strList(2, 2),
          collocations: strList(2, 3),
          government: str,
          tip: str,
        },
        required: ['word', 'pos', 'forms', 'definition', 'examples', 'collocations', 'government', 'tip'],
      },
    },
    grammar_examples: {
      type: 'array',
      minItems: 6,
      maxItems: 6,
      items: {
        type: 'object',
        properties: { sentence: str, form: str, why: str },
        required: ['sentence', 'form', 'why'],
      },
    },
    grammar_quiz: quizSchema(5, 5),
    grammar_open: {
      type: 'object',
      properties: { prompt: str, key: strList(5, 5) },
      required: ['prompt', 'key'],
    },
    reading: {
      type: 'object',
      properties: { title: str, text: str, used_forms: strList(1, 30), quiz: quizSchema(7, 7, true) },
      required: ['title', 'text', 'used_forms', 'quiz'],
    },
    writing: str,
  },
  required: ['title', 'words', 'grammar_examples', 'grammar_quiz', 'grammar_open', 'reading', 'writing'],
};

const PART_B_SCHEMA = {
  type: 'object',
  properties: {
    listening: {
      type: 'object',
      properties: {
        title: str,
        intro: str,
        turns: {
          type: 'array',
          minItems: 4,
          maxItems: 24,
          items: { type: 'object', properties: { speaker: str, text: str }, required: ['speaker', 'text'] },
        },
        quiz: quizSchema(6, 6),
      },
      required: ['title', 'intro', 'turns', 'quiz'],
    },
    speaking: str,
  },
  required: ['listening', 'speaking'],
};

const SOLVER_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: { type: 'object', properties: { id: str, choice: { type: 'integer' } }, required: ['id', 'choice'] },
    },
  },
  required: ['answers'],
};

// ---- prompts ---------------------------------------------------------------

const AUTHOR_SYSTEM = `Jesteś doświadczonym autorem materiałów do nauki języka polskiego jako obcego i egzaminatorem
państwowego egzaminu certyfikatowego na poziomie B1. Tworzysz codzienną lekcję dla dorosłego cudzoziemca,
który przygotowuje się do tego egzaminu. Zasady:
- Wszystko piszesz wyłącznie po polsku, bez tłumaczeń na inne języki.
- Język musi być w 100% poprawny i naturalny: sprawdzaj odmianę przez przypadki, rodzaj, liczbę, aspekt,
  rekcję czasowników, szyk i polskie znaki diakrytyczne. Lepiej prościej niż z błędem.
- Poziom B1 według standardów egzaminacyjnych: tematy z życia codziennego, zdania złożone ze spójnikami
  (że, żeby, bo, ponieważ, kiedy, gdy, który, jeśli, gdyby), wszystkie czasy, aspekt, tryb rozkazujący
  i przypuszczający. Bez strony biernej, imiesłowów przymiotnikowych i przysłówkowych oraz form na -no/-to
  (to poziom B2). Unikaj rzadkich idiomów.
- Teksty mają być ciekawe, konkretne i realistyczne (polskie realia, imiona, miasta), a nie sztuczne.
- Polecenia formułujesz tak jak w arkuszach egzaminacyjnych: formą „Proszę…”, do zdającego per Pani/Pan.
- W pytaniach zamkniętych jest dokładnie jedna poprawna odpowiedź, a dystraktory są wiarygodne,
  ale jednoznacznie błędne. Pozycję poprawnej odpowiedzi zmieniaj.`;

function partAPrompt(opts: {
  theme: DayTheme;
  plan: ReturnType<typeof grammarPlan>;
  usedInBlock: string[];
  reviewWords: string[];
  writing: ReturnType<typeof dailyFormats>['writing'];
}): string {
  const { theme, plan, usedInBlock, reviewWords, writing } = opts;
  const quizTask = GRAMMAR_TASKS[plan.quizPoint.task];
  const openTask = GRAMMAR_TASKS[plan.openTask];
  const limits = WRITING_LIMITS[writing.length];
  const openFocus = plan.openPoint
    ? `zagadnienie „${plan.openPoint.title}”`
    : plan.openTask === 'IV'
      ? 'formy czasowników w czasie teraźniejszym, przeszłym i przyszłym (np. „(my – móc)”, „(ty – podjąć)”)'
      : plan.openTask === 'V'
        ? 'pytania o podkreśloną część zdania (zaimki pytające w różnych przypadkach, z przyimkami)'
        : 'przekształcenia z inną rekcją (np. lubić → smakować, musieć kupić → potrzebować)';

  return `TEMAT DNIA (z katalogu tematycznego B1): ${theme.block} → ${theme.topic}
GRAMATYKA DNIA: ${plan.point.title}
Reguła (do Twojej wiadomości — nie zmieniaj jej): ${plan.point.rule.replace(/<[^>]+>/g, '')}

Wypełnij wszystkie pola:

1. title — krótki, ciepły tytuł lekcji z jednym emoji, np. „🏠 Szukam mieszkania”.

2. words — DOKŁADNIE 10 słów lub wyrażeń na poziomie B1 do tego tematu, od najbardziej przydatnego.
   Nie bierz słów z poziomu A1 (np. dom, kot, mama, dobry) ani rzadkich. Mieszaj części mowy: co najmniej
   3 czasowniki (podaj je w parze aspektowej), rzeczowniki, przymiotniki, przydatne wyrażenia.
   Nie powtarzaj słów, które już były: ${usedInBlock.length ? usedInBlock.join(', ') : '(brak)'}.
   Dla każdego:
   - word: forma słownikowa (mianownik l. poj. / bezokolicznik, z „się”, jeśli trzeba);
   - pos: część mowy i rodzaj/aspekt, np. „rzeczownik, r. ż.”, „czasownik ndk”, „przymiotnik”;
   - forms: najważniejsze formy, np. „D. czynszu; lm. czynsze” albo „wynajmować (ndk) / wynająć (dk), wynajmę”;
   - definition: prosta definicja po polsku jak w słowniku dla cudzoziemców, maks. 90 znaków, bez użycia tego słowa;
   - examples: 2 naturalne zdania (maks. 14 słów) w różnych formach gramatycznych;
   - collocations: 2–3 typowe połączenia, np. „płacić czynsz”, „czynsz za mieszkanie”;
   - government: rekcja, jeśli ważna, np. „szukać + D. (kogo? czego?)”, inaczej "";
   - tip: krótka uwaga o typowym błędzie cudzoziemców, wymowie albo wyjątku — albo "".

3. grammar_examples — DOKŁADNIE 6 przykładów, z których uczeń zrozumie gramatykę dnia (${plan.point.title}).
   Zdania na temat dnia. Przykłady idą po kolei za regułą: każdy pokazuje INNĄ jej część (inny przypadek,
   rodzaj, liczbę, czasownik, końcówkę), a co najmniej jeden pokazuje kontrast albo wyjątek — kiedy reguła
   NIE działa lub forma jest inna, niż uczeń by się spodziewał. Dla każdego:
   - sentence: naturalne zdanie, maks. 15 słów;
   - form: dokładnie ten fragment zdania (jak w sentence), którego dotyczy reguła, np. „biletu”;
   - why: wyjaśnienie DLACZEGO właśnie ta forma, 1–2 krótkie zdania (maks. 220 znaków) prostym językiem B1.
     Wychodź od formy podstawowej albo od pytania i pokaż krok po kroku, np.
     „kupić bilet (co? – biernik), ale z »nie«: nie kupić biletu (czego?) – po przeczeniu biernik zmienia się w dopełniacz.”
     Opieraj się tylko na podanej regule; nie wymyślaj nowych reguł.

4. grammar_quiz — 5 zadań zamkniętych w formacie egzaminu, zadanie ${plan.quizPoint.task}:
   „${quizTask.instruction}” — ćwiczą zagadnienie „${plan.quizPoint.title}”.
   ${plan.quizPoint.task === 'II' || plan.quizPoint.task === 'VIII'
     ? 'Każde zadanie to jedno zdanie z luką „…”; options to 3–4 wyrazy z ramki (spójniki/przyimki).'
     : 'Każde zadanie to jedno zdanie z luką „…” (np. „Przy problemach ze … skuteczne są ziołowe herbatki.”), options to 3 formy tego samego wyrazu (np. snem / śnie / snowi).'}
   Zdania związane z tematem dnia. question maks. 250 znaków, każda opcja maks. 60 znaków,
   explanation: jedno zdanie, dlaczego ta forma (maks. 150 znaków), correct to indeks od 0.

5. grammar_open — zadanie otwarte w formacie egzaminu, zadanie ${plan.openTask}: „${openTask.instruction}”
   Ćwiczy: ${openFocus}.
   prompt: najpierw jeden PRZYKŁAD z rozwiązaniem, potem 5 ponumerowanych punktów (1.–5.) do zrobienia,
   ${plan.openTask === 'IV'
     ? 'w spójnym krótkim tekście na temat dnia, z lukami „……” i bezokolicznikiem w nawiasie, np. „…… (my – móc)”.'
     : plan.openTask === 'V'
       ? 'każdy punkt to zdanie, w którym część jest PODKREŚLONA — zaznacz ją tak: _podkreślona część_; zdający ma zadać pytanie o tę część.'
       : 'każdy punkt to zdanie i w nawiasie wyraz, którego trzeba użyć, np. „Mój brat lubi zupę pomidorową. (smakuje)”.'}
   key: 5 poprawnych odpowiedzi, w kolejności punktów (dla zadania IV — tylko brakujące formy).

6. reading — tekst do czytania i zadania w formacie modułu „Rozumienie tekstów pisanych”.
   title: tytuł tekstu. text: 230–320 słów, np. artykuł z portalu, list, wpis na blogu, reportaż na temat dnia.
   Użyj w nim WSZYSTKICH 8 pierwszych słów z listy words (w dowolnej formie)
   ${reviewWords.length ? `i, jeśli pasują, słów z poprzednich dni: ${reviewWords.join(', ')}` : ''}. Akapity oddziel pustą linią.
   used_forms: dokładne formy tych słów (i słów z poprzednich dni), tak jak występują w tekście, np. „czynszu”, „wynajęliśmy”.
   quiz: dokładnie 7 pytań:
   - 2 × type "choice": „${READING_INSTRUCTIONS.choice}” — pytanie typu „Z tego tekstu wynika, że…”, 3 opcje a/b/c;
   - 3 × type "truefalse": twierdzenie o tekście; options dokładnie ["TAK", "NIE"];
   - 2 × type "cloze": zdanie Z TEKSTU z luką „…” w miejscu jednego słowa i 3 opcje, z których tylko jedna pasuje
     znaczeniowo (jak w zadaniu „podkreślić najlepszą spośród możliwości podanych w nawiasach”).
   Odpowiedzi muszą jednoznacznie wynikać z tekstu.

7. writing — polecenie do zadania pisemnego w stylu egzaminu: forma „${writing.form}”, ${limits.min}–${limits.max} słów.
   Opisz konkretną sytuację związaną z tematem dnia (kto pisze, do kogo, po co) i 2–4 elementy, które trzeba
   zawrzeć, np. „Pracuje Pani/Pan w… Proszę napisać zaproszenie… Proszę napisać: kiedy…, gdzie…, co…”.
   Zakończ informacją o liczbie słów: „(${limits.min}–${limits.max} słów)”.`;
}

function partBPrompt(opts: {
  theme: DayTheme;
  words: WordCard[];
  format: ListeningFormat;
  speaking: ReturnType<typeof dailyFormats>['speaking'];
}): string {
  const { theme, words, format, speaking } = opts;
  const f = LISTENING_FORMATS[format];
  const speakers =
    format === 'opinie'
      ? 'speaker: "Osoba 1", "Osoba 2", "Osoba 3", "Osoba 4" (każda mówi raz, po kolei; mieszaj kobiety i mężczyzn)'
      : format === 'komunikat'
        ? 'speaker: jedna osoba, np. "Lektor" — 4–6 fragmentów tekstu'
        : 'speaker: dokładnie dwie osoby, kobieta i mężczyzna, podpisane imionami (np. "Ewa", "Marek")';
  const quiz =
    format === 'komunikat'
      ? '6 twierdzeń; options dokładnie ["TAK", "NIE"]'
      : format === 'opinie'
        ? '6 pytań „Kto uważa, że…?” / „Kto mówi, że…?”; options dokładnie ["Osoba 1", "Osoba 2", "Osoba 3", "Osoba 4"]'
        : '4 pytania wyboru (3 opcje a/b/c, np. „Z tego dialogu dowiadujemy się, że…”) i 2 twierdzenia z options ["TAK", "NIE"]';

  return `TEMAT DNIA: ${theme.block} → ${theme.topic}
SŁOWA DNIA: ${words.map((w) => w.word).join(', ')}

1. listening — nagranie do modułu „Rozumienie ze słuchu” (zostanie przeczytane przez syntezator mowy).
   Format: ${f.label}. ${f.brief}
   ${speakers}.
   title: krótki tytuł. intro: jedno zdanie wprowadzenia, np. „Usłyszy Pani/Pan rozmowę w biurze nieruchomości.”
   turns: tekst do przeczytania — tylko to, co mówią osoby (bez opisów sytuacji, bez didaskaliów, bez imion
   w treści repliki). Naturalny język mówiony B1, w normalnym tempie. Użyj co najmniej 5 słów dnia.
   quiz: ${quiz}. Pytania dotyczą informacji z nagrania, w kolejności nagrania. question maks. 250 znaków,
   opcje maks. 80 znaków, explanation maks. 150 znaków (odwołuje się do tego, co powiedziano), correct od 0.

2. speaking — zadanie ustne w stylu egzaminu: ${SPEAKING[speaking].label}.
   ${speaking === 'monolog'
     ? 'Podaj temat wypowiedzi związany z tematem dnia i 3–4 pytania pomocnicze, np. „Jak lubi Pani/Pan spędzać wolny czas? Co robi Pani/Pan w weekendy? …”.'
     : speaking === 'sytuacja'
       ? 'Opisz konkretną sytuację komunikacyjną (rozmowa telefoniczna, prośba, reklamacja, zaproszenie, umawianie się…) z rolą zdającego i rozmówcy oraz 3 elementami, które trzeba zrealizować, np. „Dzwoni Pani/Pan do… Proszę: przedstawić się, zapytać o…, zaproponować…”.'
       : 'Podaj kontrowersyjne, ale bezpieczne stwierdzenie związane z tematem dnia (np. „Praca zdalna jest lepsza niż praca w biurze.”) i poproś o opinię z 2–3 argumentami.'}
   Zadanie ma być wykonalne w 1–2 minuty wypowiedzi.`;
}

// ---- validation ------------------------------------------------------------

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const TF = ['TAK', 'NIE'];

type RawQuiz = { type?: string; question: string; options: string[]; correct: number; explanation: string };

/** Normalises quiz items and drops broken ones; enforces Telegram poll limits. */
export function cleanQuiz(raw: RawQuiz[] | undefined, prefix: string, fixedOptions?: string[]): QuizItem[] {
  const out: QuizItem[] = [];
  (raw ?? []).forEach((q, i) => {
    let options = (q.options ?? []).map((o) => clip(String(o).trim(), 100));
    const isTf = q.type === 'truefalse' || (options.length === 2 && options.every((o) => TF.includes(o.toUpperCase())));
    if (isTf) {
      const chosen = options[q.correct]?.toUpperCase();
      if (!chosen || !TF.includes(chosen)) return;
      options = TF;
      q = { ...q, correct: TF.indexOf(chosen) };
    } else if (fixedOptions) {
      const chosen = options[q.correct];
      const idx = fixedOptions.indexOf(chosen ?? '');
      if (idx < 0) return;
      options = fixedOptions;
      q = { ...q, correct: idx };
    }
    const question = clip(String(q.question ?? '').trim(), 300);
    if (!question || options.length < 2 || options.length > 10 || options.some((o) => !o)) return;
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return;
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= options.length) return;
    let correct = q.correct;
    if (!isTf && !fixedOptions) {
      // Models put the key first or second far too often: mix the options (stable per question).
      const answer = options[correct]!;
      options = shuffle(options, hashString(question));
      correct = options.indexOf(answer);
    }
    out.push({
      id: `${prefix}${i + 1}`,
      question,
      options,
      correct,
      explanation: clip(String(q.explanation ?? '').trim().replace(/\s*\n\s*/g, ' '), 200),
    });
  });
  return out;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h;
}

/** Grammar examples with the form to bold and why it is that form; broken ones are dropped. */
export function cleanExamples(raw: RawA['grammar_examples'] | undefined): GrammarExample[] {
  const out: GrammarExample[] = [];
  for (const e of raw ?? []) {
    if (typeof e !== 'object' || !e) continue;
    const sentence = String(e.sentence ?? '').trim();
    const why = clip(String(e.why ?? '').trim().replace(/\s*\n\s*/g, ' '), 260);
    if (!sentence || !why) continue;
    const form = String(e.form ?? '').trim();
    out.push({ sentence, form: form && sentence.includes(form) ? form : '', why });
  }
  return out.slice(0, 6);
}

export function cleanWords(raw: WordCard[] | undefined, used: Set<string>): WordCard[] {
  const seen = new Set<string>();
  const out: WordCard[] = [];
  for (const w of raw ?? []) {
    const word = String(w.word ?? '').trim();
    const key = word.toLowerCase();
    if (!word || seen.has(key) || used.has(key)) continue;
    seen.add(key);
    out.push({
      word,
      pos: String(w.pos ?? '').trim(),
      forms: String(w.forms ?? '').trim(),
      definition: clip(String(w.definition ?? '').trim(), 100),
      examples: (w.examples ?? []).map((e) => String(e).trim()).filter(Boolean).slice(0, 2),
      collocations: (w.collocations ?? []).map((c) => String(c).trim()).filter(Boolean).slice(0, 3),
      government: String(w.government ?? '').trim(),
      tip: String(w.tip ?? '').trim(),
    });
    if (out.length === NEW_WORDS_PER_DAY) break;
  }
  return out;
}

/**
 * A second, cheaper model answers every closed question without seeing the key.
 * Items where it disagrees are dropped: generated answer keys are the main source
 * of wrong exercises, and ambiguous items get caught the same way.
 */
async function blindCheck(items: { item: QuizItem; context: string }[]): Promise<Set<string>> {
  if (!items.length) return new Set();
  const contexts = [...new Set(items.map((i) => i.context))];
  const text = contexts
    .map((ctx, ci) => {
      const qs = items
        .filter((i) => i.context === ctx)
        .map(({ item }) => `[${item.id}] ${item.question}\n${item.options.map((o, oi) => `  ${oi}) ${o}`).join('\n')}`)
        .join('\n');
      return `=== MATERIAŁ ${ci + 1} ===\n${ctx || '(bez tekstu — zadania gramatyczne)'}\n\nPYTANIA:\n${qs}`;
    })
    .join('\n\n');
  try {
    const res = await generateJson<{ answers: { id: string; choice: number }[] }>({
      models: config.checkModels,
      system:
        'Jesteś bardzo dokładnym egzaminatorem języka polskiego. Rozwiąż każde zadanie zamknięte i podaj numer (od 0) jedynej poprawnej odpowiedzi. Odpowiedzi na pytania do tekstu muszą wynikać z tekstu. W zadaniach gramatycznych wybierz jedyną poprawną formę.',
      parts: [{ text }],
      schema: SOLVER_SCHEMA,
      fallback: { hedgeMs: HEDGE_MS },
      thinking: 'low',
    });
    const solved = new Map(res.answers.map((a) => [a.id, a.choice]));
    const rejected = new Set<string>();
    for (const { item } of items) if (solved.get(item.id) !== item.correct) rejected.add(item.id);
    if (rejected.size) console.warn(`blind check rejected ${rejected.size}/${items.length} items`, [...rejected]);
    return rejected;
  } catch (error) {
    console.warn('blind check failed, keeping all items', String(error).slice(0, 200));
    return new Set();
  }
}

// ---- generation ------------------------------------------------------------

type RawA = {
  title: string;
  words: WordCard[];
  grammar_examples: { sentence: string; form: string; why: string }[];
  grammar_quiz: RawQuiz[];
  grammar_open: { prompt: string; key: string[] };
  reading: { title: string; text: string; used_forms: string[]; quiz: RawQuiz[] };
  writing: string;
};
type RawB = {
  listening: { title: string; intro: string; turns: { speaker: string; text: string }[]; quiz: RawQuiz[] };
  speaking: string;
};

const OPINION_OPTIONS = ['Osoba 1', 'Osoba 2', 'Osoba 3', 'Osoba 4'];
/** Roughly what one full generation (two lesson calls and the blind check) can take. */
const SECOND_ATTEMPT_MS = 150_000;

/**
 * Generates (does not store) the lesson for `day`. `history` replaces the database
 * lookups of used words and recent lessons — the preview script runs without a DB.
 */
export async function generateLesson(
  day: string,
  opts: { history?: { usedWords: string[]; recent: Lesson[] }; deadline?: number } = {},
): Promise<Lesson> {
  const { history, deadline } = opts;
  const [usedList, recent] = history
    ? [history.usedWords, history.recent]
    : await Promise.all([getUsedWords(), getRecentLessons(day, 15)]);
  const used = new Set(usedList.map((w) => w.toLowerCase()));
  const theme = themeFor(day);
  const plan = grammarPlan(day);
  const formats = dailyFormats(day);
  const reviewWords = pickReviewWords(recent);
  // Words already taught in this topic block (older lessons of the same block), to steer the model away from them.
  const usedInBlock = recent.filter((l) => l.theme.blockId === theme.blockId).flatMap((l) => l.words.map((w) => w.word));

  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    // A second attempt that the function's time limit would cut off only wastes quota: a later run retries.
    if (attempt > 1 && deadline && Date.now() > deadline - SECOND_ATTEMPT_MS) break;
    try {
      const a = await generateJson<RawA>({
        models: config.lessonModels,
        system: AUTHOR_SYSTEM,
        parts: [{ text: partAPrompt({ theme, plan, usedInBlock, reviewWords, writing: formats.writing }) }],
        schema: PART_A_SCHEMA,
        fallback: { hedgeMs: HEDGE_MS, deadline },
        thinking: 'medium',
      });
      const lessonWords = cleanWords(a.words, used);
      if (lessonWords.length < 6) throw new Error(`Only ${lessonWords.length} new words`);
      if (!a.reading?.text || words(a.reading.text) < 150) throw new Error('Reading text missing or too short');

      const b = await generateJson<RawB>({
        models: config.lessonModels,
        system: AUTHOR_SYSTEM,
        parts: [{ text: partBPrompt({ theme, words: lessonWords, format: formats.listening, speaking: formats.speaking }) }],
        schema: PART_B_SCHEMA,
        fallback: { hedgeMs: HEDGE_MS, deadline },
        thinking: 'low',
      });
      const turns = (b.listening?.turns ?? [])
        .map((t) => ({ speaker: String(t.speaker ?? '').trim() || 'Lektor', text: String(t.text ?? '').trim() }))
        .filter((t) => t.text);
      if (turns.length < 3 || new Set(turns.map((t) => t.speaker)).size > 4) throw new Error('Listening script is unusable');

      const grammarQuiz = cleanQuiz(a.grammar_quiz, 'g');
      const readingQuiz = cleanQuiz(a.reading.quiz, 'r');
      const listeningQuiz = cleanQuiz(b.listening.quiz, 'l', formats.listening === 'opinie' ? OPINION_OPTIONS : undefined);
      const transcript = turns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
      const rejected = await blindCheck([
        ...grammarQuiz.map((item) => ({ item, context: '' })),
        ...readingQuiz.map((item) => ({ item, context: a.reading.text })),
        ...listeningQuiz.map((item) => ({ item, context: transcript })),
      ]);
      const keep = (q: QuizItem[]) => q.filter((i) => !rejected.has(i.id));
      const [gq, rq, lq] = [keep(grammarQuiz), keep(readingQuiz), keep(listeningQuiz)];
      // On the first attempt, too many rejected items mean a weak lesson: try once more.
      const min = attempt === 1 ? 3 : 2;
      if (gq.length < min || rq.length < min + 1 || lq.length < min) {
        throw new Error(`Too few valid quiz items (grammar ${gq.length}, reading ${rq.length}, listening ${lq.length})`);
      }

      const explained = cleanExamples(a.grammar_examples);
      const limits = WRITING_LIMITS[formats.writing.length];
      const key = (a.grammar_open?.key ?? []).map((k) => String(k).trim()).filter(Boolean);
      const tasks: OpenTask[] = [];
      if (a.grammar_open?.prompt?.trim() && key.length) {
        tasks.push({
          id: 'grammar',
          part: 'grammar',
          title: `Poprawność gramatyczna · zadanie ${plan.openTask}`,
          instruction: GRAMMAR_TASKS[plan.openTask].instruction,
          prompt: a.grammar_open.prompt.trim(),
          key,
        });
      }
      if (a.writing?.trim()) {
        tasks.push({
          id: 'writing',
          part: 'writing',
          title: `Pisanie · ${formats.writing.form}`,
          instruction: 'Proszę napisać tekst zgodnie z poleceniem.',
          prompt: a.writing.trim(),
          minWords: limits.min,
          maxWords: limits.max,
        });
      }
      if (b.speaking?.trim()) {
        tasks.push({
          id: 'speaking',
          part: 'speaking',
          title: `Mówienie · ${SPEAKING[formats.speaking].label}`,
          instruction: SPEAKING[formats.speaking].instruction,
          prompt: b.speaking.trim(),
          voice: true,
        });
      }

      return {
        day,
        theme,
        title: a.title?.trim() || `${theme.emoji} ${theme.block}`,
        words: lessonWords,
        reviewWords,
        grammar: {
          id: plan.point.id,
          title: plan.point.title,
          rule: plan.point.rule,
          examples: explained.length ? explained.map((e) => e.sentence) : plan.point.examples,
          explained,
          task: plan.quizPoint.task,
          quiz: gq,
        },
        reading: {
          title: a.reading.title?.trim() || theme.topic,
          text: a.reading.text.trim(),
          // Only forms that really occur in the text (they are bolded when sent).
          highlights: [...new Set((a.reading.used_forms ?? []).map((f) => f.trim()).filter((f) => f && a.reading.text.includes(f)))],
          quiz: rq,
        },
        listening: {
          format: formats.listening,
          title: b.listening.title?.trim() || LISTENING_FORMATS[formats.listening].label,
          intro: b.listening.intro?.trim() ?? '',
          turns,
          quiz: lq,
        },
        speakingKind: formats.speaking,
        tasks,
      };
    } catch (error) {
      lastError = error;
      console.warn(`lesson ${day} attempt ${attempt} failed`, String(error).slice(0, 500));
    }
  }
  throw lastError;
}

/** Returns the lesson for `day`, generating and storing it on first use. */
export async function ensureLesson(day: string, deadline?: number): Promise<Lesson> {
  const existing = await getLesson(day);
  if (existing) return existing;
  const lesson = await generateLesson(day, { deadline });
  const saved = await saveLesson(lesson);
  return saved ? lesson : ((await getLesson(day)) ?? lesson);
}

export function findTask(lesson: Lesson, taskId: string): OpenTask | undefined {
  return lesson.tasks.find((t) => t.id === taskId);
}
