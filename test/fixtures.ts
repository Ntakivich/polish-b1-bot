import type { Lesson } from '../src/lesson-types.js';

export const WORDS = ['wynajmować', 'czynsz', 'umowa', 'właściciel', 'umeblowany', 'kaucja', 'sąsiad', 'przeprowadzka'];

export function lessonFor(day: string): Lesson {
  return {
    day,
    theme: { blockId: 'dom', block: 'Dom, mieszkanie, otoczenie', emoji: '🏠', topic: 'wynajmowanie mieszkania lub domu' },
    title: '🏠 Szukam mieszkania',
    words: WORDS.map((word, i) => ({
      word,
      pos: i % 2 ? 'rzeczownik, r. m.' : 'czasownik ndk',
      forms: `formy ${word}`,
      definition: `definicja słowa ${word}`,
      examples: [`Przykład z ${word}.`, 'Drugie zdanie.'],
      collocations: ['połączenie 1', 'połączenie 2'],
      government: i === 0 ? 'wynajmować + B. (co?)' : '',
      tip: i === 1 ? 'Uwaga na wymowę.' : '',
    })),
    reviewWords: [],
    grammar: {
      id: 'dopelniacz-negacja',
      title: 'Dopełniacz po przeczeniu',
      rule: 'Po <b>nie</b> — dopełniacz.',
      examples: ['Nie mam czasu.'],
      task: 'I',
      quiz: [
        { id: 'g1', question: 'Nie mam … (samochód, samochodu, samochodem)', options: ['samochód', 'samochodu', 'samochodem'], correct: 1, explanation: 'Po „nie” dopełniacz.' },
        { id: 'g2', question: 'Nie lubię … (kawa, kawy, kawą)', options: ['kawa', 'kawy', 'kawą'], correct: 1, explanation: 'Dopełniacz.' },
      ],
    },
    reading: {
      title: 'Nowe mieszkanie',
      text: 'Anna wynajmuje mieszkanie w Krakowie. Czynszu nie płaci na czas.\n\nWłaściciel jest miły.',
      highlights: ['wynajmuje', 'Czynszu', 'Właściciel'],
      quiz: [
        { id: 'r1', question: 'Anna mieszka w Krakowie.', options: ['TAK', 'NIE'], correct: 0, explanation: 'Tak mówi tekst.' },
        { id: 'r2', question: 'Z tego tekstu wynika, że…', options: ['a', 'b', 'c'], correct: 2, explanation: 'c' },
      ],
    },
    listening: {
      format: 'dialog',
      title: 'W biurze nieruchomości',
      intro: 'Usłyszysz rozmowę.',
      turns: [
        { speaker: 'Ewa', text: 'Dzień dobry, dzwonię w sprawie mieszkania.' },
        { speaker: 'Marek', text: 'Dzień dobry, zapraszam.' },
      ],
      quiz: [{ id: 'l1', question: 'Ewa dzwoni w sprawie…', options: ['pracy', 'mieszkania', 'samochodu'], correct: 1, explanation: 'Mieszkania.' }],
    },
    speakingKind: 'sytuacja',
    tasks: [
      {
        id: 'grammar',
        part: 'grammar',
        title: 'Poprawność gramatyczna · zadanie IV',
        instruction: 'Proszę uzupełnić tekst.',
        prompt: 'PRZYKŁAD… 1. …… (my – móc)',
        key: ['możemy', 'podjąłeś', 'zastanawiasz się', 'uważają', 'nauczyliśmy się'],
      },
      { id: 'writing', part: 'writing', title: 'Pisanie · zaproszenie', instruction: 'Proszę napisać tekst.', prompt: 'Proszę napisać zaproszenie.', minWords: 25, maxWords: 50 },
      { id: 'speaking', part: 'speaking', title: 'Mówienie · sytuacja', instruction: 'Proszę odegrać rolę.', prompt: 'Dzwoni Pani/Pan do właściciela…', voice: true },
    ],
  };
}
