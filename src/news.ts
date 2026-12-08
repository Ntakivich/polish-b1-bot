import { config } from './config.js';
import { generateJson } from './gemini.js';

// The midday digest: the five most important world stories, retold in B1 Polish.
//
// Why RSS and not Google Search grounding: grounded answers may only be shown to the
// user who asked, and must not be cached or redistributed (Gemini API terms), while
// this digest is made once a day and sent to everyone. So we read public RSS feeds
// of major outlets, let the model pick the stories that most outlets cover (= what
// the world talks about) and retell them briefly with a vocabulary list; the outlets are
// named at the end of the digest.

export const DEFAULT_FEEDS = [
  'https://feeds.bbci.co.uk/news/world/rss.xml',
  'https://www.aljazeera.com/xml/rss/all.xml',
  'https://rss.dw.com/xml/rss-en-world',
  'https://feeds.npr.org/1004/rss.xml',
  'https://www.france24.com/en/rss',
  'https://tvn24.pl/swiat.xml',
  'https://www.polsatnews.pl/rss/swiat.xml',
  'https://www.rmf24.pl/fakty/swiat/feed',
];

export type Headline = { source: string; title: string; summary: string; url: string; published: number };

export type NewsItem = {
  title: string;
  /** 2–3 short sentences of B1 Polish. */
  text: string;
  glossary: { word: string; explanation: string }[];
  sources: { name: string; url: string }[];
};

export type NewsDigest = {
  day: string;
  items: NewsItem[];
  /** An opinion question about one of the stories, like the exam's speaking/writing prompts. */
  question: string;
};

// ---- RSS -------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function tag(item: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(item);
  if (!m) return '';
  const raw = m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  // Descriptions often carry HTML (images, links): keep only the text.
  return decodeEntities(raw.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** Parses RSS 2.0 `<item>`s (and Atom `<entry>`s) with just enough XML for news feeds. */
export function parseFeed(xml: string, source: string): Headline[] {
  const items = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  return items
    .map((item) => {
      const atomLink = /<link[^>]*href="([^"]+)"/i.exec(item)?.[1];
      const date = Date.parse(tag(item, 'pubDate') || tag(item, 'published') || tag(item, 'updated'));
      return {
        source,
        title: tag(item, 'title'),
        summary: tag(item, 'description') || tag(item, 'summary'),
        url: decodeEntities(tag(item, 'link') || atomLink || ''),
        published: Number.isFinite(date) ? date : 0,
      };
    })
    .filter((h) => h.title && h.url.startsWith('http'));
}

function sourceName(url: string): string {
  const host = new URL(url).hostname.replace(/^(www|feeds|rss)\./, '');
  const known: Record<string, string> = {
    'bbci.co.uk': 'BBC',
    'aljazeera.com': 'Al Jazeera',
    'dw.com': 'DW',
    'npr.org': 'NPR',
    'france24.com': 'France 24',
    'tvn24.pl': 'TVN24',
    'polsatnews.pl': 'Polsat News',
    'rmf24.pl': 'RMF24',
  };
  return known[host] ?? host;
}

async function fetchFeed(url: string): Promise<Headline[]> {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; rss-reader)' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const charset = /encoding="([^"]+)"/i.exec(head)?.[1] ?? 'utf-8';
  let xml: string;
  try {
    xml = new TextDecoder(charset).decode(bytes);
  } catch {
    xml = new TextDecoder('utf-8').decode(bytes);
  }
  return parseFeed(xml, sourceName(url));
}

/** Recent headlines (last ~30 h) from all feeds; a dead feed is skipped, not fatal. */
export async function fetchHeadlines(feeds = config.newsFeeds.length ? config.newsFeeds : DEFAULT_FEEDS, now = Date.now()) {
  const results = await Promise.allSettled(feeds.map(fetchFeed));
  const headlines: Headline[] = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      console.warn(`news feed failed: ${feeds[i]}`, String(r.reason).slice(0, 200));
      return;
    }
    const fresh = r.value.filter((h) => !h.published || now - h.published < 30 * 3600_000);
    headlines.push(...fresh.slice(0, 25));
  });
  return headlines;
}

// ---- digest ----------------------------------------------------------------

const str = { type: 'string' };
const DIGEST_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      minItems: 5,
      maxItems: 5,
      items: {
        type: 'object',
        properties: {
          title: str,
          text: str,
          glossary: {
            type: 'array',
            minItems: 2,
            maxItems: 5,
            items: { type: 'object', properties: { word: str, explanation: str }, required: ['word', 'explanation'] },
          },
          source_ids: { type: 'array', items: { type: 'integer' }, minItems: 1 },
        },
        required: ['title', 'text', 'glossary', 'source_ids'],
      },
    },
    question: str,
  },
  required: ['items', 'question'],
};

const DIGEST_SYSTEM = `Jesteś redaktorem serwisu informacyjnego dla cudzoziemców uczących się języka polskiego
na poziomie B1. Piszesz wyłącznie po polsku: poprawnie, neutralnie i bez emocjonalnych ocen.
Opierasz się TYLKO na podanych nagłówkach i zapowiedziach — nie dodajesz faktów, liczb ani nazwisk,
których w nich nie ma. Język B1: krótkie zdania (do ok. 20 słów), częste słownictwo, czas przeszły,
teraźniejszy i przyszły, bez skomplikowanych imiesłowów. Trudne, ale ważne słowa objaśniasz w słowniczku
prostą polszczyzną (bez tłumaczenia na inne języki).`;

type RawDigest = {
  items: { title: string; text: string; glossary: { word: string; explanation: string }[]; source_ids: number[] }[];
  question: string;
};

export function digestPrompt(headlines: Headline[]): string {
  const list = headlines
    .map((h, i) => `[${i}] (${h.source}) ${h.title}${h.summary ? ` — ${h.summary.slice(0, 280)}` : ''}`)
    .join('\n');
  return `Oto nagłówki z ostatniej doby z kilku dużych serwisów informacyjnych (po angielsku i po polsku):

${list}

Zadanie:
1. Wybierz 5 najważniejszych i najszerzej komentowanych wydarzeń na świecie. Pierwszeństwo mają tematy,
   o których pisze najwięcej różnych serwisów. Każde wydarzenie tylko raz. Pomiń sport, plotki, horoskopy
   i drobne wydarzenia lokalne. Wybierz wydarzenia dotyczące świata (Polska tylko, jeśli to temat międzynarodowy).
2. Dla każdego: title — krótki tytuł po polsku (do 60 znaków); text — 2–3 krótkie zdania na poziomie B1
   (razem maks. 45 słów): co się stało, gdzie i dlaczego to ważne; glossary — 3–5 przydatnych słów lub wyrażeń
   z tekstu (w formie słownikowej) z prostym objaśnieniem po polsku — to najważniejsza część, bo uczeń uczy się
   z nich słownictwa; source_ids — numery wszystkich nagłówków z listy, które opisują to wydarzenie.
3. question — jedno pytanie do dyskusji o jednym z tych wydarzeń, w stylu egzaminu B1
   (np. „Co Pan/Pani myśli o…? Proszę uzasadnić swoją opinię.").`;
}

/** Turns the model output into a digest with real links (never URLs written by the model). */
export function buildDigest(day: string, raw: RawDigest, headlines: Headline[]): NewsDigest {
  const items: NewsItem[] = [];
  for (const it of raw.items ?? []) {
    const sources: NewsItem['sources'] = [];
    for (const id of it.source_ids ?? []) {
      const h = headlines[id];
      if (h && !sources.some((s) => s.name === h.source)) sources.push({ name: h.source, url: h.url });
    }
    if (!it.title?.trim() || !it.text?.trim() || !sources.length) continue;
    items.push({
      title: it.title.trim(),
      text: it.text.trim(),
      glossary: (it.glossary ?? []).filter((g) => g.word?.trim() && g.explanation?.trim()).slice(0, 5),
      sources: sources.slice(0, 4),
    });
  }
  if (items.length < 3) throw new Error(`News digest has only ${items.length} usable stories`);
  return { day, items: items.slice(0, 5), question: raw.question?.trim() ?? '' };
}

export async function generateDigest(day: string): Promise<NewsDigest> {
  const headlines = await fetchHeadlines();
  if (headlines.length < 10) throw new Error(`Only ${headlines.length} headlines fetched`);
  const raw = await generateJson<RawDigest>({
    models: config.lessonModels,
    system: DIGEST_SYSTEM,
    parts: [{ text: digestPrompt(headlines) }],
    schema: DIGEST_SCHEMA,
    thinking: 'medium',
  });
  return buildDigest(day, raw, headlines);
}
