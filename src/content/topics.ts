// The official B1 topic catalogue ("Katalog B – Katalog tematyczny"), copied from
// Rozporządzenie MNiSW z 14.02.2025 w sprawie egzaminów z języka polskiego jako obcego
// (Dz.U. 2025 poz. 217), Annex 1, part II, section E, point 7.

export type TopicBlock = { id: string; name: string; emoji: string; subtopics: string[] };

export const TOPIC_BLOCKS: TopicBlock[] = [
  {
    id: 'czlowiek',
    name: 'Człowiek',
    emoji: '🧑',
    subtopics: [
      'dane osobowe: imię i nazwisko, adres, stan cywilny, wiek, data i miejsce urodzenia',
      'przynależność narodowa i państwowa, znajomość języków',
      'wykształcenie',
      'zawód, zajęcie',
      'wygląd, ubranie, moda',
      'cechy charakteru',
      'rodzina, członkowie rodziny (krewni i powinowaci)',
      'relacje rodzinne',
      'relacje międzyludzkie',
      'utrzymywanie kontaktu (korespondowanie, spotkania)',
    ],
  },
  {
    id: 'dom',
    name: 'Dom, mieszkanie, otoczenie',
    emoji: '🏠',
    subtopics: [
      'rodzaj i wielkość mieszkania lub domu',
      'położenie mieszkania lub domu',
      'rodzaje pomieszczeń',
      'urządzenie i wyposażenie mieszkania: meble i sprzęty',
      'wynajmowanie mieszkania lub domu',
      'koszty utrzymania mieszkania (czynsz, opłaty)',
    ],
  },
  {
    id: 'codziennosc',
    name: 'Życie codzienne',
    emoji: '⏰',
    subtopics: [
      'typowe zajęcia i czynności dnia codziennego',
      'przedmioty codziennego użytku',
      'określenia czasu: pory roku, miesiące, dni tygodnia, pory dnia, godziny',
    ],
  },
  {
    id: 'czas-wolny',
    name: 'Czas wolny, rozrywka',
    emoji: '🎭',
    subtopics: [
      'sposoby spędzania wolnego czasu',
      'kino, teatr, koncerty',
      'prasa, radio i telewizja',
      'wystawy i muzea',
      'hobby i zainteresowania',
      'uprawianie sportu',
    ],
  },
  {
    id: 'podroze',
    name: 'Podróże',
    emoji: '🚆',
    subtopics: [
      'środki komunikacji publicznej',
      'środki transportu',
      'rodzaje bagażu',
      'dworzec autobusowy',
      'dworzec kolejowy',
      'lotnisko',
      'wakacje i wypoczynek, zakwaterowanie',
    ],
  },
  {
    id: 'spoleczenstwo',
    name: 'Stosunki społeczne',
    emoji: '🏛️',
    subtopics: ['organizacja państwa', 'prawo i porządek', 'wojna i pokój', 'problemy społeczne'],
  },
  {
    id: 'zdrowie',
    name: 'Zdrowie i higiena osobista',
    emoji: '🩺',
    subtopics: ['części ciała', 'higiena osobista', 'samopoczucie', 'choroby', 'wizyta u lekarza', 'apteka'],
  },
  {
    id: 'edukacja',
    name: 'Edukacja',
    emoji: '🎓',
    subtopics: ['przedmioty nauczania', 'przybory szkolne', 'oceny szkolne', 'typy szkół'],
  },
  {
    id: 'praca',
    name: 'Praca',
    emoji: '💼',
    subtopics: ['nazwy zawodów', 'rodzaje pracy', 'czas pracy, urlop', 'płace i zarobki'],
  },
  {
    id: 'zakupy',
    name: 'Zakupy',
    emoji: '🛒',
    subtopics: [
      'sklepy',
      'artykuły spożywcze',
      'artykuły kosmetyczne',
      'towary przemysłowe',
      'podstawowe miary, wagi, ilości',
      'pieniądze',
    ],
  },
  {
    id: 'jedzenie',
    name: 'Żywność i napoje',
    emoji: '🍲',
    subtopics: ['dania, potrawy', 'napoje', 'przybory kuchenne', 'nakrycia stołowe', 'lokale gastronomiczne'],
  },
  {
    id: 'uslugi',
    name: 'Usługi',
    emoji: '🏦',
    subtopics: [
      'bank, poczta',
      'biblioteka',
      'punkty usługowe: pralnia, zakład fotograficzny, fryzjer, stacja benzynowa',
      'warsztaty, np. warsztat samochodowy',
    ],
  },
  {
    id: 'miejsca',
    name: 'Miejsca',
    emoji: '🏙️',
    subtopics: [
      'rodzaj, położenie i wielkość miejscowości',
      'instytucje i miejsca użyteczności publicznej',
      'zabytki',
      'atrakcje turystyczne',
    ],
  },
  {
    id: 'przyroda',
    name: 'Środowisko naturalne',
    emoji: '🌳',
    subtopics: ['rośliny', 'zwierzęta domowe', 'elementy krajobrazu', 'pogoda', 'pory roku', 'klimat'],
  },
  {
    id: 'tradycje',
    name: 'Tradycje, zwyczaje, święta',
    emoji: '🎄',
    subtopics: [
      'uroczystości rodzinne',
      'święta religijne (Wielkanoc, Boże Narodzenie), państwowe (3 Maja, 11 Listopada) i okolicznościowe (sylwester, Nowy Rok)',
      'zwyczaje ogólnopolskie',
    ],
  },
  {
    id: 'tematy-ogolne',
    name: 'Tematy ogólne',
    emoji: '🌍',
    subtopics: [
      'warunki życia, poziom życia, styl życia',
      'środki masowego przekazu, aktualne informacje',
      'życie kulturalne',
      'wydarzenia polityczno-społeczne',
    ],
  },
];

export type DayTheme = { blockId: string; block: string; emoji: string; topic: string };

/**
 * All (block, subtopic) pairs, spread evenly over one cycle: the j-th of a block's k
 * subtopics sits at position (j + phase) / k, so a block with 10 subtopics comes back
 * every ~8 days and one with 3 every ~27. Each block gets its own phase (golden-ratio
 * steps), so blocks don't all start together and the cycle can wrap around without
 * repeating a block on two days in a row. One cycle covers the whole catalogue (82 days).
 */
export const THEME_CYCLE: DayTheme[] = TOPIC_BLOCKS.flatMap((b, bi) => {
  const phase = (bi * 0.6180339887) % 1;
  return b.subtopics.map((topic, j) => ({
    pos: ((j + phase) / b.subtopics.length) % 1,
    bi,
    theme: { blockId: b.id, block: b.name, emoji: b.emoji, topic },
  }));
})
  .sort((x, y) => x.pos - y.pos || x.bi - y.bi)
  .map((e) => e.theme);
