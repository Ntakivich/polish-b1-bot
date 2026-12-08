// The B1 exam (egzamin certyfikatowy z języka polskiego jako obcego, adults), as it runs
// under Dz.U. 2025 poz. 217 and — per the draft regulation of 13.11.2026 — through 2027:
//
//   1. Rozumienie ze słuchu      ≤30 min  30 p.
//   2. Rozumienie tekstów pisanych 40 min  30 p.
//   3. Poprawność gramatyczna     45 min  30 p.   (8 tasks, I–VIII)
//   4. Pisanie                    75 min  30 p.   (one set: task a 25–50 words + task b 150–175, 200 together)
//   5. Mówienie                  ~15 min  40 p.   (A photo, B monologue, C role-play)
//
// Pass: at least 50% in EACH part. From 2028 the draft merges reading and grammar for B1;
// that is why the parts live here as data. Instruction wording below follows the official
// papers (sample test 2020, sessions of February and April 2024).

export const PASS_SHARE = 0.5;

export const EXAM_PARTS = [
  { id: 'listening', name: 'Rozumienie ze słuchu', points: 30 },
  { id: 'reading', name: 'Rozumienie tekstów pisanych', points: 30 },
  { id: 'grammar', name: 'Poprawność gramatyczna', points: 30 },
  { id: 'writing', name: 'Pisanie', points: 30 },
  { id: 'speaking', name: 'Mówienie', points: 40 },
] as const;
export type ExamPartId = (typeof EXAM_PARTS)[number]['id'];

// ---- grammar module (tasks I–VIII) ----------------------------------------

export type GrammarTaskType = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII';

export const GRAMMAR_TASKS: Record<
  GrammarTaskType,
  { instruction: string; /** closed = answered with quiz polls; open = written answer checked against a key */ mode: 'closed' | 'open' }
> = {
  I: {
    instruction: 'Proszę podkreślić poprawne formy wyrazów podanych w nawiasach (odmiana rzeczowników, przymiotników i zaimków).',
    mode: 'closed',
  },
  II: { instruction: 'Proszę uzupełnić zdania wyrazami z ramki (spójniki). Uwaga! Jeden wyraz w ramce jest niepotrzebny.', mode: 'closed' },
  III: {
    instruction: 'Proszę podkreślić poprawne formy wyrazów podanych w nawiasach (stopniowanie przymiotników i przysłówków).',
    mode: 'closed',
  },
  IV: { instruction: 'Proszę uzupełnić tekst poprawnymi formami wyrazów podanych w nawiasach.', mode: 'open' },
  V: { instruction: 'Proszę – zgodnie z przykładem – zapytać o podkreśloną część zdania.', mode: 'open' },
  VI: {
    instruction: 'Proszę – zgodnie z przykładem – użyć wyrazu w nawiasie i przekształcić zdanie tak, by miało ten sam sens.',
    mode: 'open',
  },
  VII: { instruction: 'Proszę podkreślić poprawną formę wyrazów podanych w nawiasach (aspekt i tryby).', mode: 'closed' },
  VIII: { instruction: 'Proszę uzupełnić zdania wyrazami z ramki (przyimki). Uwaga! Jeden wyraz w ramce jest niepotrzebny.', mode: 'closed' },
};

// ---- reading & listening ---------------------------------------------------

export const READING_INSTRUCTIONS = {
  choice: 'Proszę przeczytać tekst i zaznaczyć właściwą odpowiedź.',
  truefalse: 'Proszę zaznaczyć: TAK – gdy zdanie jest zgodne z tekstem; NIE – gdy nie jest zgodne z tekstem.',
  cloze: 'Proszę wybrać najlepszą spośród możliwości podanych w nawiasach.',
};

export type ListeningFormat = 'dialog' | 'wywiad' | 'komunikat' | 'opinie';

export const LISTENING_FORMATS: Record<ListeningFormat, { label: string; instruction: string; brief: string }> = {
  dialog: {
    label: 'Dialog',
    instruction: 'Proszę wysłuchać dialogu i zaznaczyć właściwe odpowiedzi.',
    brief:
      'Naturalna rozmowa dwóch osób (np. w sklepie, w urzędzie, przez telefon, między znajomymi), 12–18 replik, ok. 2 minut. Pytania zaczynają się np. od „Z tego dialogu dowiadujemy się, że…”.',
  },
  wywiad: {
    label: 'Wywiad',
    instruction: 'Proszę wysłuchać wywiadu i zaznaczyć właściwe odpowiedzi.',
    brief:
      'Wywiad radiowy: dziennikarz/dziennikarka rozmawia z gościem (ekspertem, sportowcem, artystą, zwykłą osobą z ciekawą historią), 10–14 replik, ok. 2,5 minuty.',
  },
  komunikat: {
    label: 'Informacja',
    instruction: 'Proszę posłuchać informacji i zaznaczyć: TAK – gdy zdanie jest zgodne z tekstem; NIE – gdy nie jest zgodne z tekstem.',
    brief:
      'Jedna osoba czyta tekst informacyjny: komunikat, zapowiedź radiową, ogłoszenie, krótki reportaż (ok. 220–280 słów). Pytania głównie typu TAK/NIE.',
  },
  opinie: {
    label: 'Opinie',
    instruction: 'Proszę wysłuchać wypowiedzi i dopasować osoby do ich opinii. Uwaga! Jedna osoba może wypowiadać więcej niż jedną opinię.',
    brief:
      'Ulica sonda: 4 różne osoby (Osoba 1–4) po kolei wypowiadają opinię na ten sam temat, każda 3–5 zdań. Pytania: „Kto uważa, że…?” z odpowiedziami Osoba 1–4.',
  },
};

// ---- writing ---------------------------------------------------------------

/** The 16 official text forms, split into the exam's short task (a) and long task (b). */
export const WRITING_SHORT = ['zaproszenie', 'pozdrowienia', 'życzenia', 'ogłoszenie', 'zawiadomienie', 'krótka wiadomość (SMS / e-mail)', 'opinia na portalu internetowym'];
export const WRITING_LONG = [
  'list prywatny nieformalny (e-mail do koleżanki / kolegi)',
  'list prywatny formalny',
  'opis miejsca',
  'opis osoby',
  'opis sytuacji',
  'charakterystyka osoby',
  'opowiadanie',
  'sprawozdanie (np. z wycieczki, z wakacji)',
  'recenzja (opinia o filmie lub książce)',
  'esej (wypowiedź z własnym zdaniem)',
];
export const WRITING_LIMITS = { short: { min: 25, max: 50 }, long: { min: 150, max: 175 } };

export const WRITING_RUBRIC = [
  { criterion: 'Wykonanie zadania (treść, forma, objętość)', max: 5 },
  { criterion: 'Środki językowe (leksyka, składnia, styl)', max: 5 },
  { criterion: 'Poprawność językowa (gramatyka, ortografia, interpunkcja)', max: 5 },
];

// ---- speaking --------------------------------------------------------------

export type SpeakingKind = 'monolog' | 'sytuacja' | 'opinia';

export const SPEAKING: Record<SpeakingKind, { label: string; instruction: string }> = {
  monolog: { label: 'Wypowiedź na temat (zadanie B)', instruction: 'Proszę wypowiedzieć się na podany temat.' },
  sytuacja: {
    label: 'Sytuacja komunikacyjna (zadanie C)',
    instruction: 'Proszę odegrać rolę w podanej sytuacji. Proszę zrealizować wszystkie elementy polecenia.',
  },
  opinia: { label: 'Opinia z uzasadnieniem', instruction: 'Proszę wyrazić swoją opinię i ją uzasadnić.' },
};

export const SPEAKING_RUBRIC = [
  { criterion: 'Wykonanie zadania i sposób prezentacji', max: 5 },
  { criterion: 'Sprawność komunikacyjna i płynność', max: 5 },
  { criterion: 'Poprawność gramatyczna', max: 5 },
  { criterion: 'Słownictwo i styl', max: 5 },
];

// ---- daily rotation --------------------------------------------------------

export function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

const LISTENING_ORDER: ListeningFormat[] = ['dialog', 'komunikat', 'wywiad', 'dialog', 'opinie'];
const SPEAKING_ORDER: SpeakingKind[] = ['monolog', 'sytuacja', 'opinia', 'sytuacja'];

/** What kind of exam practice each day brings; deterministic so it is easy to reason about. */
export function dailyFormats(day: string) {
  const n = dayNumber(day);
  const long = n % 2 === 1;
  const forms = long ? WRITING_LONG : WRITING_SHORT;
  return {
    listening: LISTENING_ORDER[n % LISTENING_ORDER.length]!,
    speaking: SPEAKING_ORDER[n % SPEAKING_ORDER.length]!,
    writing: { length: long ? ('long' as const) : ('short' as const), form: forms[Math.floor(n / 2) % forms.length]! },
  };
}
