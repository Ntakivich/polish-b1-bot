import { describe, expect, it } from 'vitest';
import { buildDigest, decodeEntities, digestPrompt, parseFeed, type Headline } from '../src/news.js';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss><channel><title>Feed</title>
<item>
  <title><![CDATA[Ulewy nękają Strefę Gazy. "Wody było więcej"]]></title>
  <link>https://tvn24.pl/swiat/ulewy?source=rss&amp;x=1</link>
  <description><![CDATA[<img src="x.jpg" alt="a" /> Mieszkańcy &amp; uchodźcy zmagają się z pogodą.]]></description>
  <pubDate>Tue, 08 Dec 2026 16:44:50 GMT</pubDate>
</item>
<item>
  <title>World on borrowed time with AI safety</title>
  <link>https://www.bbc.co.uk/news/articles/c5vg</link>
  <description>Microsoft president says&#8230;</description>
  <pubDate>Tue, 08 Dec 2026 16:51:37 GMT</pubDate>
</item>
<item><title>No link</title></item>
</channel></rss>`;

describe('parseFeed', () => {
  it('reads titles, links, text-only descriptions and dates', () => {
    const items = parseFeed(RSS, 'TVN24');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      source: 'TVN24',
      title: 'Ulewy nękają Strefę Gazy. "Wody było więcej"',
      url: 'https://tvn24.pl/swiat/ulewy?source=rss&x=1',
      summary: 'Mieszkańcy & uchodźcy zmagają się z pogodą.',
    });
    expect(items[0]!.published).toBe(Date.parse('Tue, 08 Dec 2026 16:44:50 GMT'));
    expect(items[1]!.summary).toBe('Microsoft president says…');
  });

  it('reads Atom entries', () => {
    const atom = `<feed><entry><title>Atom title</title><link href="https://example.com/a"/><updated>2026-12-08T10:00:00Z</updated><summary>S</summary></entry></feed>`;
    expect(parseFeed(atom, 'X')[0]).toMatchObject({ title: 'Atom title', url: 'https://example.com/a', summary: 'S' });
  });

  it('decodes entities', () => {
    expect(decodeEntities('a &amp; b &#x105; &#261; &quot;c&quot; &unknown;')).toBe('a & b ą ą "c" &unknown;');
  });
});

describe('buildDigest', () => {
  const headlines: Headline[] = [
    { source: 'BBC', title: 'A', summary: '', url: 'https://bbc.co.uk/a', published: 0 },
    { source: 'TVN24', title: 'A po polsku', summary: '', url: 'https://tvn24.pl/a', published: 0 },
    { source: 'DW', title: 'B', summary: '', url: 'https://dw.com/b', published: 0 },
    { source: 'BBC', title: 'A again', summary: '', url: 'https://bbc.co.uk/a2', published: 0 },
  ];
  const story = (title: string, ids: number[]) => ({ title, text: 'Tekst.', glossary: [{ word: 'słowo', explanation: 'znaczenie' }], source_ids: ids });

  it('links each story to the real articles, one per outlet', () => {
    const d = buildDigest('2026-12-08', { items: [story('Jeden', [0, 1, 3]), story('Dwa', [2]), story('Trzy', [1])], question: 'Co Pan myśli?' }, headlines);
    expect(d.items[0]!.sources).toEqual([
      { name: 'BBC', url: 'https://bbc.co.uk/a' },
      { name: 'TVN24', url: 'https://tvn24.pl/a' },
    ]);
    expect(d.question).toBe('Co Pan myśli?');
  });

  it('drops stories without valid sources and needs at least three', () => {
    expect(() => buildDigest('2026-12-08', { items: [story('X', [99]), story('Y', [0]), story('Z', [2])], question: '' }, headlines)).toThrow(/only 2/);
  });

  it('numbers headlines in the prompt', () => {
    expect(digestPrompt(headlines)).toContain('[2] (DW) B');
  });
});
