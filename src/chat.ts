import { config } from './config.js';
import { addChatMessage, recentChat } from './db.js';
import { generateJsonWithSources, type FallbackOptions, type Source } from './gemini.js';
import type { Lesson } from './lesson-types.js';
import { answerParts, type Correction, type Incoming } from './review.js';

// Free conversation: anything the learner sends outside a task (a question, a photo of
// a street sign, a voice note about their day). The bot answers in Polish, may search
// the web (Google Search grounding — shown only to this user, as the terms require),
// and adds a few gentle corrections of the learner's Polish.

export type ChatReply = {
  /** What the learner said / what is on the photo (verbatim), for voice and photos. */
  transcript: string;
  reply: string;
  corrections: Correction[];
  sources: Source[];
};

const str = { type: 'string' };
const CHAT_SCHEMA = {
  type: 'object',
  properties: {
    transcript: str,
    reply: str,
    corrections: {
      type: 'array',
      maxItems: 3,
      items: {
        type: 'object',
        properties: { original: str, better: str, why: str, type: str },
        required: ['original', 'better', 'why', 'type'],
      },
    },
  },
  required: ['transcript', 'reply', 'corrections'],
};

function system(lesson: Lesson | null, todayHuman: string) {
  return `Jesteś przyjaznym polskim lektorem i rozmówcą w Telegramie. Twój uczeń to dorosły cudzoziemiec,
który przygotowuje się do egzaminu certyfikatowego z polskiego na poziomie B1. Dziś jest ${todayHuman}.
Zasady:
- Odpowiadasz ZAWSZE wyłącznie po polsku, nawet jeśli uczeń napisze w innym języku (wtedy odpowiedz po polsku
  bardzo prosto i zachęć go, żeby spróbował napisać po polsku).
- Mówisz językiem na poziomie B1: krótkie zdania, częste słowa; trudniejsze słowo objaśnij w nawiasie po polsku.
- Odpowiadasz rzeczowo i naturalnie, jak człowiek w czacie: zwykle 2–6 zdań, bez długich wykładów.
  Gdy pasuje, zadaj jedno pytanie, żeby podtrzymać rozmowę.
- Pytania o fakty, wydarzenia, pogodę, ceny, przepisy itp.: sprawdź aktualne informacje w internecie i podaj je
  krótko. Pytania o polską gramatykę i słownictwo: wyjaśnij prosto, z 1–2 przykładami.
- Zdjęcie: opisz lub przeczytaj, co jest na nim (np. tekst, znak, menu), i odpowiedz na pytanie ucznia.
  Jeśli to odręczne ćwiczenie, przepisz tekst do transcript i omów błędy.
- transcript: dla głosówki lub zdjęcia z tekstem — dokładnie to, co uczeń powiedział / co jest napisane,
  z błędami; dla zwykłej wiadomości tekstowej — "".
- corrections: maks. 3 najważniejsze błędy w polszczyźnie UCZNIA (nie w tekście na zdjęciu, jeśli to nie jego
  tekst): original, better, why (krótka reguła), type. Jeśli nie ma błędów — pusta lista. Nie poprawiaj stylu.
- reply: zwykły tekst, bez Markdownu i bez gwiazdek. Emoji raczej bez; najwyżej jedno, i to zabawne
  zwierzątko lub potworek (np. 🦔🐙🦖👾), gdy pasuje do żartu lub pochwały.${
    lesson
      ? `\nKontekst dzisiejszej lekcji (uczeń może o nią pytać): temat „${lesson.theme.topic}”, słowa: ${lesson.words
          .map((w) => w.word)
          .join(', ')}; gramatyka: ${lesson.grammar.title}.`
      : ''
  }`;
}

export async function chat(opts: {
  userId: number;
  incoming: Incoming;
  caption?: string;
  lesson: Lesson | null;
  todayHuman: string;
  fallback?: FallbackOptions;
}): Promise<ChatReply> {
  const { userId, incoming, caption, lesson, todayHuman } = opts;
  const history = await recentChat(userId, 10);
  const historyText = history.length
    ? `Wcześniejsza rozmowa (od najstarszej):\n${history.map((m) => `${m.role === 'user' ? 'Uczeń' : 'Ty'}: ${m.text}`).join('\n')}\n\n`
    : '';
  const intro =
    incoming.kind === 'text'
      ? historyText.trim()
      : `${historyText}${caption ? `Podpis ucznia pod wiadomością: "${caption}"` : 'Uczeń nie dodał podpisu.'}`;

  const parts =
    incoming.kind === 'text'
      ? [{ text: `${intro}\n\nNOWA WIADOMOŚĆ UCZNIA:\n"""${incoming.text}"""` }]
      : answerParts(intro, incoming);

  const { data, sources } = await generateJsonWithSources<{ transcript: string; reply: string; corrections: Correction[] }>({
    models: config.chatModels,
    system: system(lesson, todayHuman),
    parts,
    schema: CHAT_SCHEMA,
    thinking: 'low',
    search: config.chatSearch,
    fallback: opts.fallback,
  });

  const reply = String(data.reply ?? '').trim();
  if (!reply) throw new Error('Empty chat reply');
  const transcript = incoming.kind === 'text' ? '' : String(data.transcript ?? '').trim();
  const said = incoming.kind === 'text' ? incoming.text : [caption, transcript].filter(Boolean).join(' — ') || '[zdjęcie / nagranie]';
  await addChatMessage(userId, 'user', said);
  await addChatMessage(userId, 'model', reply);

  return {
    transcript,
    reply,
    corrections: (data.corrections ?? []).filter((c) => c.original?.trim() && c.better?.trim()).slice(0, 3),
    sources: sources.slice(0, 4),
  };
}
