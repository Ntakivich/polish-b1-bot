// Generates a day's content with the real Gemini API — no Telegram, no database —
// so you can judge quality before deploying. Needs only GEMINI_API_KEY in .env.local.
//
//   npm run preview                 # today's lesson + news + audio → ./preview/<day>/
//   npm run preview -- 2026-12-24   # another day (topic and formats depend on the date)
//   npm run preview -- today --no-audio
import { mkdirSync, writeFileSync } from 'node:fs';
import { newsMessage, readingMessage, transcriptMessage, wordsMessage, grammarMessage, taskMessage } from '../src/format.js';
import { speak, speakDialogue } from '../src/gemini.js';
import { generateLesson, today } from '../src/lesson.js';
import { generateDigest } from '../src/news.js';
import { humanDay } from '../src/stages.js';

const arg = process.argv[2];
const day = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : today();
const audio = !process.argv.includes('--no-audio');
const dir = new URL(`../preview/${day}/`, import.meta.url);
mkdirSync(dir, { recursive: true });
const out = (name: string, data: string | Uint8Array) => writeFileSync(new URL(name, dir), data);
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

console.time('lesson');
const lesson = await generateLesson(day, { usedWords: [], recent: [] });
console.timeEnd('lesson');
out('lesson.json', JSON.stringify(lesson, null, 2));
const quiz = (title: string, items: typeof lesson.reading.quiz) =>
  `${title}\n${items.map((q) => `• ${q.question}\n${q.options.map((o, i) => `   ${i === q.correct ? '✔' : ' '} ${o}`).join('\n')}\n   → ${q.explanation}`).join('\n')}`;
out(
  'lesson.txt',
  [
    wordsMessage(lesson),
    grammarMessage(lesson),
    readingMessage(lesson),
    quiz('QUIZ: czytanie', lesson.reading.quiz),
    quiz(`QUIZ: gramatyka (${lesson.grammar.task})`, lesson.grammar.quiz),
    ...lesson.tasks.map((t) => `${taskMessage(t)}${t.key ? `\nKLUCZ: ${t.key.join(' | ')}` : ''}`),
    transcriptMessage(lesson),
    quiz('QUIZ: słuchanie', lesson.listening.quiz),
  ]
    .map(plain)
    .join('\n\n────────\n\n'),
);
console.log(`✅ lesson: ${lesson.title} — ${lesson.theme.block} → ${lesson.theme.topic}`);

try {
  console.time('news');
  const digest = await generateDigest(day);
  console.timeEnd('news');
  out('news.txt', plain(newsMessage(digest, humanDay(day))) + `\n\n💬 ${digest.question}`);
  console.log(`✅ news: ${digest.items.map((i) => i.title).join(' | ')}`);
} catch (error) {
  console.error('❌ news failed', error);
}

if (audio) {
  console.time('audio');
  const words = await speak(lesson.words.map((w) => `${w.word}. <short pause> ${w.examples[0] ?? ''}`).join(' <long pause>\n'), 'wyraźnie i powoli, jak lektor', 'slowa');
  out(words.filename, words.bytes);
  const listening = await speakDialogue(lesson.listening.turns, 'naturalna rozmowa w normalnym tempie', 'sluchanie');
  out(listening.filename, listening.bytes);
  console.timeEnd('audio');
  console.log(`✅ audio: ${words.filename} (${words.seconds}s), ${listening.filename} (${listening.seconds}s)`);
}
console.log(`📁 ${dir.pathname}`);
