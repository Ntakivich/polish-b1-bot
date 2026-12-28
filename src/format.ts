import type { ChatReply } from './chat.js';
import { GRAMMAR_TASKS, LISTENING_FORMATS, PASS_SHARE, READING_INSTRUCTIONS } from './content/exam.js';
import type { Lesson, OpenTask } from './lesson-types.js';
import type { NewsDigest } from './news.js';
import type { Feedback, Incoming } from './review.js';
import type { DayFacts } from './summary.js';

// Everything the learner sees is Polish. All messages use Telegram HTML parse mode:
// only <, > and & need escaping, which is safe for model-written text.
//
// Emoji style: few, and when used — silly animals with a meaning (🦜 repeat after the
// narrator, 🐘 memory/review, 🦉 grammar, 🐞 mistakes, 🦇 listening, 🦑 writing ink…).

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Bolds exact word forms in an already-escaped text (Unicode-aware word boundaries). */
export function highlight(escapedText: string, forms: string[]): string {
  const list = [...new Set(forms.map((f) => esc(f.trim())).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return escapedText;
  const re = new RegExp(`(?<![\\p{L}])(${list.map(escapeRegex).join('|')})(?![\\p{L}])`, 'giu');
  return escapedText.replace(re, '<b>$1</b>');
}

/** `_text_` → underlined (grammar task V marks the part of the sentence to ask about). */
export function underline(escapedText: string): string {
  return escapedText.replace(/_([^_\n]+)_/g, '<u>$1</u>');
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\d]/u.test(w)).length;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const points = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace('.', ','));

/**
 * The read-along tip, shown at the top of a message (before reading it, not after):
 * reading and listening at the same time is how words stick best.
 */
export const READ_ALONG =
  '🦜 <b>Zanim zaczniesz czytać, włącz nagranie pod tą wiadomością</b> i czytaj razem z lektorem — na głos albo szeptem. Słyszysz, widzisz i mówisz jednocześnie, więc słowa i wymowa zostają w głowie dużo lepiej.';

const LATER = '🐌 Nie masz teraz czasu? Nic nie szkodzi — odpowiedz później, choćby wieczorem.';

// ---- morning ---------------------------------------------------------------

export function wordsMessage(lesson: Lesson): string {
  const cards = lesson.words.map((w, i) => {
    const lines = [`<b>${i + 1}. ${esc(w.word)}</b> · <i>${esc(w.pos)}</i>`];
    if (w.forms) lines.push(`<i>formy:</i> ${esc(w.forms)}`);
    lines.push(esc(w.definition));
    for (const ex of w.examples) lines.push(`▸ ${esc(ex)}`);
    if (w.collocations.length) lines.push(`<i>połączenia:</i> ${w.collocations.map(esc).join(' · ')}`);
    if (w.government) lines.push(`<i>rekcja:</i> ${esc(w.government)}`);
    if (w.tip) lines.push(`<i>uwaga:</i> ${esc(w.tip)}`);
    return lines.join('\n');
  });
  return [
    `🐓 <b>Dzień dobry!</b> Dzisiaj: <b>${esc(lesson.title)}</b>\n<i>${esc(lesson.theme.block)} · ${esc(lesson.theme.topic)}</i>`,
    `${READ_ALONG} Powtarzaj każde słowo i każde zdanie za lektorem.`,
    '<b>Słowa dnia</b>',
    ...cards,
    '<i>Po południu przeczytasz tekst z tymi słowami.</i>',
  ].join('\n\n');
}

/** What the morning voice clip says: each word, then its first example. */
export function wordsScript(lesson: Lesson): string {
  return lesson.words.map((w) => `${w.word}. <short pause> ${w.examples[0] ?? ''} <long pause>`).join('\n');
}

export function grammarMessage(lesson: Lesson): string {
  const g = lesson.grammar;
  const examples = g.explained?.length
    ? `<b>Przykłady — i dlaczego właśnie tak</b>\n\n${g.explained
        .map((e) => `▸ ${e.form ? highlight(esc(e.sentence), [e.form]) : esc(e.sentence)}\n<i>${esc(e.why)}</i>`)
        .join('\n\n')}`
    : `<b>Przykłady</b>\n${g.examples.map((e) => `▸ ${esc(e)}`).join('\n')}`;
  return [
    `🦉 <b>Gramatyka dnia: ${esc(g.title)}</b>`,
    g.rule, // stored HTML from our own syllabus
    examples,
    '<i>Ćwiczenia z tej gramatyki dostaniesz po południu, razem z tekstem. Jeśli w ciągu dnia nie masz czasu — wszystko możesz zrobić wieczorem, zadania poczekają.</i>',
  ].join('\n\n');
}

export function reviewIntro(n: number): string {
  return `🐘 <b>Powtórka</b> — ${n} ${n === 1 ? 'słowo' : n < 5 ? 'słowa' : 'słów'} z poprzednich dni. Słoń pamięta wszystko, Ty też dasz radę.`;
}

// ---- midday news -----------------------------------------------------------

export function newsMessage(d: NewsDigest, humanDay: string): string {
  const items = d.items.map((it, i) => {
    const lines = [`<b>${i + 1}. ${esc(it.title)}</b>`, esc(it.text)];
    if (it.glossary.length) lines.push(it.glossary.map((g) => `▸ <b>${esc(g.word)}</b> — ${esc(g.explanation)}`).join('\n'));
    return lines.join('\n');
  });
  const outlets = [...new Set(d.items.flatMap((it) => it.sources.map((s) => s.name)))];
  return [
    `🐙 <b>Wiadomości ze świata</b> · ${esc(humanDay)}\n<i>Pięć najważniejszych tematów dnia, prostym językiem — i słówka do każdego.</i>`,
    READ_ALONG,
    ...items,
    `<i>Na podstawie: ${esc(outlets.join(', '))}.</i>`,
  ].join('\n\n');
}

export function newsScript(d: NewsDigest): string {
  return d.items.map((it, i) => `Wiadomość ${i + 1}. ${it.title}. <short pause> ${it.text}`).join(' <long pause>\n');
}

// ---- afternoon reading -----------------------------------------------------

export function readingMessage(lesson: Lesson): string {
  const r = lesson.reading;
  const forms = [...r.highlights, ...lesson.words.map((w) => w.word)];
  const text = r.text
    .split(/\n\s*\n/)
    .map((p) => highlight(esc(p.trim()), forms))
    .join('\n\n');
  return `🐛 <b>Czytanie: ${esc(r.title)}</b>\n<i>${READING_INSTRUCTIONS.choice}</i>\n\n${READ_ALONG} Potem odpowiedz na pytania pod tekstem.\n\n${text}`;
}

export function readingQuizIntro(n: number): string {
  return `<b>Rozumienie tekstów pisanych</b> — ${n} pytań do tekstu.\n<i>Pytania TAK/NIE: ${esc(READING_INSTRUCTIONS.truefalse.replace(/^Proszę zaznaczyć: /, ''))}</i>`;
}

export function grammarQuizIntro(lesson: Lesson): string {
  return `🦉 <b>Poprawność gramatyczna · zadanie ${lesson.grammar.task}</b>\n<i>${esc(GRAMMAR_TASKS[lesson.grammar.task].instruction)}</i>`;
}

export function taskMessage(task: OpenTask, note?: string): string {
  const icon = task.part === 'speaking' ? '🦜' : task.part === 'writing' ? '🦑' : '🦉';
  const hint =
    task.part === 'speaking'
      ? 'Nagraj odpowiedź głosową (1–2 minuty), jak na egzaminie ustnym. Możesz też napisać.'
      : task.part === 'grammar'
        ? 'Odpowiedz w jednej wiadomości, np. „1. … 2. …”. Możesz też napisać na kartce i wysłać zdjęcie.'
        : 'Odpowiedz tutaj: napisz tekst, nagraj głosówkę albo napisz odręcznie na kartce i wyślij zdjęcie — przeczytam i sprawdzę.';
  const limits = task.minWords ? `\n<i>${task.minWords}–${task.maxWords} słów</i>` : '';
  return (
    `${icon} <b>${esc(task.title)}</b>\n<i>${esc(task.instruction)}</i>\n\n${underline(esc(task.prompt))}${limits}\n\n${hint}\n${LATER}` +
    (note ? `\n\n${note}` : '')
  );
}

/** Shown under a task that arrives while an earlier one is still open. */
export function queuedNote(openTitle: string): string {
  return `🐢 <i>To zadanie jest następne po „${esc(openTitle)}”. Chcesz zrobić je od razu? Przesuń tę wiadomość w lewo (Odpowiedz) i wyślij odpowiedź.</i>`;
}

/** Sent as a reply to a task shown earlier, when it becomes the open one. */
export function nowOpenNote(title: string): string {
  return `🐾 Teraz zadanie „${esc(title)}” — to powyżej. Po prostu wyślij odpowiedź.`;
}

// ---- evening listening -----------------------------------------------------

export function listeningMessage(lesson: Lesson): string {
  const l = lesson.listening;
  const f = LISTENING_FORMATS[l.format];
  return (
    `🦇 <b>Słuchanie: ${esc(l.title)}</b>\n<i>${esc(f.instruction)}</i>\n\n${esc(l.intro)}\n\n` +
    'Jak pracować z nagraniem:\n' +
    '1. Posłuchaj bez tekstu, jak na egzaminie (tam słyszysz je zwykle dwa razy), i odpowiedz na pytania.\n' +
    '2. Coś było niejasne? Pod nagraniem jest przycisk „Pokaż transkrypcję” — otwórz ją i przesłuchaj nagranie jeszcze raz, czytając razem z lektorem.\n' +
    '3. Na koniec posłuchaj jeszcze raz bez tekstu — zobaczysz, ile więcej rozumiesz.'
  );
}

export function transcriptMessage(lesson: Lesson): string {
  const body = lesson.listening.turns.map((t) => `<b>${esc(t.speaker)}:</b> ${esc(t.text)}`).join('\n');
  return `<b>Transkrypcja: ${esc(lesson.listening.title)}</b>\n\n${body}\n\n🦜 Teraz włącz nagranie jeszcze raz i czytaj razem z lektorem — zatrzymuj je, kiedy chcesz powtórzyć zdanie.`;
}

// ---- feedback --------------------------------------------------------------

export function feedbackMessage(fb: Feedback, incoming: Incoming['kind'], task: OpenTask | null): string {
  if (!fb.understood) {
    return `🙈 ${esc(fb.tip || 'Niestety nie udało mi się tego zrozumieć. Spróbuj jeszcze raz?')}`;
  }
  const parts: string[] = [];
  if (incoming === 'voice' && fb.transcript) parts.push(`<i>Usłyszałem:</i> „${esc(fb.transcript)}”`);
  if (incoming === 'photo' && fb.transcript) parts.push(`<i>Odczytałem:</i> „${esc(fb.transcript)}”`);

  if (fb.items.length) {
    const right = fb.items.filter((i) => i.ok).length;
    parts.push(
      `<b>Wynik: ${right}/${fb.items.length}</b>\n` +
        fb.items
          .map((i) =>
            i.ok
              ? `${i.n}. ✓ ${esc(i.given || i.correct)}`
              : `${i.n}. ✗ ${i.given ? `<s>${esc(i.given)}</s> → ` : ''}<b>${esc(i.correct)}</b>`,
          )
          .join('\n'),
    );
  } else if (fb.rubric.length && fb.score !== null) {
    const got = fb.rubric.reduce((a, r) => a + r.points, 0);
    const max = fb.rubric.reduce((a, r) => a + r.max, 0);
    const passed = fb.score >= PASS_SHARE;
    parts.push(
      `<b>Ocena jak na egzaminie: ${points(got)}/${max} (${pct(fb.score)})</b> — ${passed ? 'zdane 🦄' : 'jeszcze trochę 🐢'} <i>(próg: 50%)</i>\n` +
        fb.rubric.map((r) => `• ${esc(r.criterion)}: <b>${points(r.points)}/${r.max}</b>${r.comment ? ` — ${esc(r.comment)}` : ''}`).join('\n'),
    );
  }
  if (task?.minWords) {
    const n = countWords(fb.transcript);
    const ok = n >= task.minWords && n <= (task.maxWords ?? Infinity);
    parts.push(`Liczba słów: <b>${n}</b> ${ok ? '✓' : '— poza limitem'} <i>(wymagane ${task.minWords}–${task.maxWords})</i>`);
  }
  if (fb.praise) parts.push(esc(fb.praise));
  if (fb.corrections.length) {
    parts.push(
      '🐞 <b>Złapane robaczki</b>\n' +
        fb.corrections.map((c) => `• <s>${esc(c.original)}</s> → <b>${esc(c.better)}</b>\n   <i>${esc(c.why)}</i>`).join('\n'),
    );
  } else if (!fb.items.length) {
    parts.push('Bez błędów — świetnie!');
  }
  if (fb.improved && !fb.items.length) parts.push(`<b>Poprawna wersja</b>\n<blockquote expandable>${esc(fb.improved)}</blockquote>`);
  if (fb.tip) parts.push(`<i>Rada:</i> ${esc(fb.tip)}`);
  return parts.join('\n\n');
}

export function chatMessage(r: ChatReply, incoming: Incoming['kind']): string {
  const parts: string[] = [];
  if (incoming === 'voice' && r.transcript) parts.push(`<i>Usłyszałem:</i> „${esc(r.transcript)}”`);
  if (incoming === 'photo' && r.transcript) parts.push(`<i>Odczytałem:</i> „${esc(r.transcript)}”`);
  parts.push(esc(r.reply));
  if (r.corrections.length) {
    parts.push(
      '🐞 <i>Mała poprawka:</i>\n' + r.corrections.map((c) => `• <s>${esc(c.original)}</s> → <b>${esc(c.better)}</b> — <i>${esc(c.why)}</i>`).join('\n'),
    );
  }
  if (r.sources.length) parts.push(`<i>Źródła:</i> ${r.sources.map((s) => `<a href="${esc(s.url)}">${esc(s.title)}</a>`).join(' · ')}`);
  return parts.join('\n\n');
}

export function summaryMessage(facts: DayFacts, text: string): string {
  return `🦉 <b>Podsumowanie dnia</b>\n<i>${esc(facts.lines.join(' · '))}</i>\n\n${esc(text)}`;
}

// ---- progress --------------------------------------------------------------

export type PartStat = { name: string; share: number | null; n: number };

export function progressMessage(opts: {
  parts: PartStat[];
  cards: { total: number; due: number; mature: number };
  answers: { total: number; days: number };
  errors: { type: string; n: number }[];
}): string {
  const bar = (x: number) => '▰'.repeat(Math.round(x * 10)) + '▱'.repeat(10 - Math.round(x * 10));
  const lines = opts.parts.map((p) =>
    p.share === null
      ? `• ${esc(p.name)}: <i>brak danych</i>`
      : `• ${esc(p.name)}: ${bar(p.share)} <b>${pct(p.share)}</b> ${p.share >= PASS_SHARE ? '✓' : '— poniżej progu'} <i>(${p.n})</i>`,
  );
  const out = [
    '🐢 <b>Twoje postępy (ostatnie 30 dni)</b>\nNa egzaminie B1 trzeba zdobyć co najmniej <b>50% z każdej części</b>. Krok po kroku!',
    lines.join('\n'),
    `Słowa w powtórkach: <b>${opts.cards.total}</b> (dobrze utrwalone: ${opts.cards.mature}, do powtórki teraz: ${opts.cards.due})\nSprawdzone odpowiedzi: <b>${opts.answers.total}</b> w ciągu ${opts.answers.days} dni`,
  ];
  if (opts.errors.length) {
    out.push(`🐞 <b>Najczęstsze robaczki:</b> ${opts.errors.map((e) => `${esc(e.type)} (${e.n})`).join(', ')}`);
  }
  return out.join('\n\n');
}

// ---- fixed texts -----------------------------------------------------------

const HOW_TO_LEARN =
  '<b>Jak się uczyć, żeby działało</b>\n' +
  '🦜 Po każdym tekście, słówkach i wiadomościach jest nagranie. Czytaj razem z lektorem — to najlepszy sposób, żeby zapamiętać słowa i wymowę.\n' +
  '🦇 Nagranie do słuchania najpierw posłuchaj bez tekstu. Jeśli coś jest niejasne, otwórz transkrypcję i przejdź ją razem z lektorem.\n' +
  '🐌 Nie masz czasu w ciągu dnia? Nic się nie stanie — wszystkie zadania możesz zrobić później, np. wieczorem. Poczekają na Ciebie, a /dzis otwiera każdą część lekcji.';

/** Said when the models are overloaded and an answer has to wait. Any of them, for variety. */
const BUSY = [
  '🐌 Mam teraz małe urwanie głowy — wszyscy naraz uczą się polskiego! Twoja wiadomość jest u mnie, już się za nią zabieram.',
  '🐙 Osiem macek i wszystkie zajęte! Daj mi, proszę, chwilkę — pamiętam o Twojej wiadomości.',
  '🦔 Chwileczkę, w moim lesie zrobił się korek. Przeciskam się z Twoją wiadomością!',
];
const BUSY_LATER = [
  '🐢 Nadal tłok, więc robię krótką przerwę na herbatę i za jakieś 5 minut próbuję jeszcze raz. Nic nie musisz wysyłać ponownie — odezwę się.',
  '🦥 Kolejka stoi w miejscu… Za jakieś 5 minut spróbuję znowu. Twoja wiadomość jest bezpieczna, nie wysyłaj jej jeszcze raz.',
];
const BUSY_SORRY = [
  '🙈 Przepraszam! Wszystkie internety się dziś zmęczyły i poszły spać. Odpocznij i Ty, a później prześlij mi tę wiadomość jeszcze raz — wtedy na pewno się nią zajmę.',
  '🐻 Przepraszam, próbowałem dwa razy, ale internety zapadły w sen zimowy. Zrób sobie przerwę, a za jakiś czas prześlij mi tę wiadomość jeszcze raz.',
];
const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)]!;
export const busyText = () => pick(BUSY);
export const busyLaterText = () => pick(BUSY_LATER);
export const busySorryText = () => pick(BUSY_SORRY);

export const TEXT = {
  welcome: (name?: string) =>
    `🦔 Cześć${name ? `, ${esc(name)}` : ''}! Pomogę Ci przygotować się do <b>państwowego egzaminu z języka polskiego na poziomie B1</b>.\n\n` +
    'Codziennie jeden temat z oficjalnego katalogu egzaminu:\n' +
    '• <b>Rano</b> — 8 nowych słów z przykładami i nagraniem, gramatyka dnia, powtórka słówek\n' +
    '• <b>W południe</b> — 5 najważniejszych wiadomości ze świata prostym językiem, ze słówkami\n' +
    '• <b>Po południu</b> — tekst ze słowami dnia, zadania jak na egzaminie i zadanie pisemne\n' +
    '• <b>Wieczorem</b> — nagranie do słuchania z zadaniami i zadanie ustne\n' +
    '• <b>Na koniec dnia</b> — krótkie podsumowanie: co wyszło dobrze i nad czym popracować\n\n' +
    'Na zadania odpowiadasz <b>tekstem</b>, <b>głosówką</b> albo <b>zdjęciem kartki</b> z odręcznym tekstem — sprawdzę i ocenię jak egzaminator. ' +
    'Możesz też po prostu ze mną rozmawiać i pytać o wszystko, po polsku.\n\n' +
    `${HOW_TO_LEARN}\n\n` +
    'Zaczynamy! Dzisiejsza lekcja: /dzis',
  help:
    '<b>Co umiem</b>\n' +
    '/dzis — dzisiejsza lekcja (słowa, wiadomości, czytanie, słuchanie, podsumowanie)\n' +
    '/powtorka — powtórka słówek teraz\n' +
    '/podsumowanie — podsumowanie dnia\n' +
    '/postepy — Twoje wyniki w każdej części egzaminu\n' +
    '/egzamin — jak wygląda egzamin B1\n' +
    '/pauza — wstrzymaj codzienne wiadomości · /wznow — wznów\n\n' +
    'Na zadanie odpowiadasz tekstem, głosówką albo zdjęciem kartki. Na starsze zadanie odpowiesz, przesuwając wiadomość z nim w lewo (Odpowiedz).\n' +
    'Poza zadaniami po prostu pisz albo mów — odpowiem po polsku, a jeśli trzeba, sprawdzę informacje w internecie.\n\n' +
    HOW_TO_LEARN,
  exam:
    '🦉 <b>Egzamin certyfikatowy B1 (dorośli)</b>\n\n' +
    '<b>Część pisemna</b> (do 190 min):\n' +
    '1. Rozumienie ze słuchu — ok. 30 min, 30 p.\n' +
    '2. Rozumienie tekstów pisanych — 40 min, 30 p.\n' +
    '3. Poprawność gramatyczna — 45 min, 30 p. (8 zadań)\n' +
    '4. Pisanie — 75 min, 30 p.: dwa teksty z jednego zestawu (krótki ok. 25–50 słów i dłuższy ok. 150–175 słów, razem 200)\n\n' +
    '<b>Część ustna</b> (ok. 15 min), 40 p.: krótka rozmowa wstępna, opis zdjęcia, wypowiedź na temat, sytuacja komunikacyjna.\n\n' +
    'Żeby zdać, trzeba mieć <b>co najmniej 50% z każdej części</b>.\n\n' +
    '<i>Uwaga: projekt nowego rozporządzenia przewiduje od 2028 r. połączenie czytania i gramatyki w jedną część. W 2027 r. egzamin ma wyglądać tak jak teraz. Aktualne informacje: certyfikatpolski.pl</i>',
  todayMenu: 'Co otwieramy?',
  preparing: '🐝 Przygotowuję dzisiejszą lekcję… (to może potrwać minutę lub dwie)',
  preparingNews: '🐙 Zbieram dzisiejsze wiadomości…',
  lessonFailed: '👾 Nie udało mi się teraz przygotować lekcji. Spróbuj /dzis za kilka minut.',
  newsFailed: '👾 Nie udało mi się teraz zebrać wiadomości. Spróbuj później.',
  reviewFailed: '👾 Coś mi się zacięło i nie mogę teraz tego sprawdzić. Spróbuj za chwilę.',
  limitReached: '🐹 To dziś naprawdę dużo ćwiczeń — brawo! Więcej sprawdzę jutro.',
  tooLong: 'To długa wiadomość! Nagraj, proszę, odpowiedź krótszą niż 3 minuty.',
  inviteRequired: '🐲 To prywatny bot. Poproś o link z zaproszeniem.',
  startFirst: 'Naciśnij, proszę, /start',
  paused: '🐻 Zapadam w sen zimowy — nie będę wysyłać codziennych wiadomości. Obudzisz mnie komendą /wznow.',
  resumed: '🐻 Obudziłem się! Codzienne wiadomości są znowu włączone. Dzisiejsza lekcja: /dzis',
  inactivePause:
    '🐻 Dawno się nie widzieliśmy, więc na razie zapadam w sen zimowy i nie wysyłam codziennych wiadomości — bez presji.\nKiedy zechcesz wrócić, naciśnij przycisk poniżej.',
  noReviews: '🐘 Nie masz teraz słów do powtórki. Kolejne pojawią się jutro rano.',
  tasksDone: '🦖 To wszystkie zadania na teraz. Rrrewelacyjna robota! Wieczorem przyjdzie słuchanie i zadanie ustne.',
  eveningDone: '🦥 Wszystkie zadania na dziś zrobione. Czas odpocząć — jutro rano nowe słowa.',
  noSummary: '🐣 Dzisiaj jeszcze nic nie zrobiliśmy. Zacznij od /dzis — podsumowanie będzie po pierwszych zadaniach.',
  skipHint: '<i>Chcesz spróbować jeszcze raz? Po prostu wyślij nową odpowiedź.</i>',
  speakingByText: '🦜 <i>To zadanie ustne — następnym razem spróbuj nagrać głosówkę!</i>',
  unsupported: 'Rozumiem tekst, głosówki i zdjęcia.',
};
