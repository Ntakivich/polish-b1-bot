// The B1 grammar syllabus. Rules are written once and stored here, so the model never
// invents grammar: it only writes examples and exercises around these rules.
// Scope follows "Lista zagadnień gramatycznych" for B1 (Dz.U. 2025 poz. 217, Annex 1,
// part II, E 2.2). Passive voice, participles and -no/-to forms are B2 and left out.
//
// Each point is practised in the format of one task of the exam's grammar module
// ("Poprawność gramatyczna", tasks I–VIII — see ./exam.ts).

import type { GrammarTaskType } from './exam.js';

export type GrammarPoint = {
  id: string;
  title: string;
  task: GrammarTaskType;
  /** The rule in simple Polish (Telegram HTML allowed: <b>, <i>). */
  rule: string;
  examples: string[];
};

export const GRAMMAR: GrammarPoint[] = [
  {
    id: 'dopelniacz-negacja',
    title: 'Dopełniacz po przeczeniu',
    task: 'I',
    rule:
      'Jeśli czasownik w zdaniu twierdzącym łączy się z <b>biernikiem</b>, to po <b>nie</b> dopełnienie przechodzi do <b>dopełniacza</b>: ' +
      '<i>mam samochód → nie mam samochodu</i>, <i>lubię kawę → nie lubię kawy</i>.\n' +
      'Inne przypadki się nie zmieniają: <i>pomagam mamie → nie pomagam mamie</i> (celownik), <i>interesuję się sportem → nie interesuję się sportem</i>.\n' +
      'Także <b>nie ma / nie było / nie będzie</b> + dopełniacz: <i>Nie ma Ani. Nie było studentów.</i>',
    examples: ['Nie kupiłem jeszcze biletu.', 'Studentki nie przeczytały tych artykułów.', 'W lodówce nie ma mleka.'],
  },
  {
    id: 'dopelniacz-rekcja',
    title: 'Czasowniki i słowa z dopełniaczem',
    task: 'I',
    rule:
      'Dopełniacza (<i>kogo? czego?</i>) wymagają m.in.: <b>szukać, potrzebować, słuchać, używać, uczyć się, bać się, unikać, życzyć</b> (komuś czegoś), <b>spodziewać się, wymagać, dotyczyć</b>.\n' +
      'Dopełniacz jest też po słowach ilości: <b>dużo, mało, trochę, kilka, ile</b> i po liczebnikach od 5: <i>dużo pracy, kilka osób, pięć lat</i>.\n' +
      'I po przyimkach: <b>do, od, z</b> (skąd?), <b>bez, dla, obok, koło, u, podczas, według</b>.',
    examples: ['Szukam większego mieszkania.', 'Potrzebujemy nowych butów.', 'Życzę ci zdrowia i szczęścia.'],
  },
  {
    id: 'celownik',
    title: 'Celownik (komu? czemu?)',
    task: 'I',
    rule:
      'Celownik odpowiada na pytania <b>komu? czemu?</b>. Wymagają go m.in.: <b>dać, pomagać, dziękować, wierzyć, ufać, przyglądać się</b>, a także konstrukcje: <b>coś komuś się podoba / smakuje</b>, <b>jest mi zimno</b>, <b>brakuje mi czegoś</b>.\n' +
      'Końcówki (l. poj.): rodzaj męski <b>-owi</b> (<i>panu Adamowi, lekarzowi</i>), ale <i>panu, bratu, ojcu, kotu, psu</i>; rodzaj żeński <b>-e / -i / -y</b> (<i>mamie, Ani, ulicy</i>); rodzaj nijaki <b>-u</b> (<i>dziecku</i>). L. mn.: <b>-om</b> (<i>studentom</i>).',
    examples: ['Ten film bardzo mi się podobał.', 'Dał matce kwiaty.', 'Dziękuję panu za pomoc.'],
  },
  {
    id: 'biernik',
    title: 'Biernik (kogo? co?)',
    task: 'I',
    rule:
      'Biernik to przypadek dopełnienia: <i>widzę, mam, kupuję, lubię</i> + <b>kogo? co?</b>\n' +
      'Rodzaj męski: rzeczowniki <b>żywotne</b> mają formę jak dopełniacz (<i>widzę brata, psa</i>), <b>nieżywotne</b> — jak mianownik (<i>widzę stół</i>). Rodzaj żeński: <b>-ę</b> (<i>kawę, mamę</i>), przymiotnik <b>-ą</b> (<i>dobrą kawę</i>). L. mn. męskoosobowa = dopełniacz (<i>znam tych studentów</i>).\n' +
      'Z przyimkami: <b>na / w</b> + biernik = kierunek (<i>idę na pocztę, jadę w góry</i>), <b>czekać na, pytać o, prosić o</b>; czas: <i>na tydzień, przez godzinę</i>.',
    examples: ['Ania poprosiła o szklankę wody.', 'Zapraszam was na kolację.', 'Ta grupa od dawna czeka na samolot.'],
  },
  {
    id: 'narzednik',
    title: 'Narzędnik (kim? czym? z kim?)',
    task: 'I',
    rule:
      'Narzędnik jest po <b>być</b> + rzeczownik (<i>Piotr jest lekarzem</i>), po czasownikach <b>interesować się, zajmować się, opiekować się, kierować, martwić się</b> (czym?), przy środku transportu (<i>jadę autobusem</i>) oraz po przyimkach <b>z</b> (razem z), <b>za, przed, nad, pod, między</b> (gdzie?).\n' +
      'Końcówki: l. poj. m. i n. <b>-em</b> (<i>z bratem, z mlekiem</i>), ż. <b>-ą</b> (<i>z mamą</i>); l. mn. <b>-ami</b> (<i>z kolegami</i>), wyjątki: <i>ludźmi, dziećmi, pieniędzmi, gośćmi</i>.',
    examples: ['Po studiach kierował biurem.', 'Zamówił kawę z mlekiem.', 'Sklep jest za tamtym rogiem.'],
  },
  {
    id: 'miejscownik',
    title: 'Miejscownik (o kim? o czym? gdzie?)',
    task: 'I',
    rule:
      'Miejscownik występuje <b>zawsze z przyimkiem</b>: <b>w, na</b> (gdzie?), <b>o</b> (o czym?), <b>przy, po</b>.\n' +
      'Końcówka <b>-e</b> zmienia spółgłoskę przed nią: <i>Kraków → w Krakowie, stół → na stole, miasto → w mieście, sklep → w sklepie</i>.\n' +
      'Końcówka <b>-u</b> po <i>k, g, ch</i> i spółgłoskach miękkich: <i>w parku, w domu, w hotelu, po deszczu</i>. L. mn. zawsze <b>-ach</b>: <i>w sklepach, o studentach</i>.',
    examples: ['Mieszkam w Warszawie przy ulicy Pięknej.', 'Rozmawiali o tym wykładzie.', 'Spacerują po lesie.'],
  },
  {
    id: 'meskoosobowe',
    title: 'Liczba mnoga męskoosobowa',
    task: 'I',
    rule:
      'Gdy mówimy o grupie, w której jest choć jeden mężczyzna, używamy form <b>męskoosobowych</b>: <i>oni</i>, a nie <i>one</i>.\n' +
      'Rzeczowniki: <i>panowie, studenci, Polacy, lekarze, nauczyciele</i>. Przymiotniki: <i>mili, dobrzy, polscy, nowi</i> (≠ <i>miłe, dobre</i> — dla kobiet, rzeczy, zwierząt).\n' +
      'Czas przeszły: <b>-li</b> (<i>oni byli</i>) ≠ <b>-ły</b> (<i>one były</i>). Liczebniki: <i>dwaj / dwóch studentów, trzej, czterej, pięciu studentów</i> ≠ <i>dwa stoły, dwie studentki</i>.',
    examples: ['Ci pracowici studenci to Niemcy.', 'Czterej koledzy pojechali na urlop.', 'Moi rodzice byli zadowoleni.'],
  },
  {
    id: 'zaimki-osobowe',
    title: 'Odmiana zaimków osobowych',
    task: 'I',
    rule:
      'Zaimki mają formy krótkie (bez akcentu) i długie (z akcentem, na początku zdania): <i>ja → mnie / mi, mną; ty → ciebie / cię, tobie / ci, tobą</i>.\n' +
      '<b>on</b>: jego / go, jemu / mu, nim; <b>ona</b>: jej, ją, nią; <b>my</b>: nas, nam, nami; <b>wy</b>: was, wam, wami; <b>oni / one</b>: ich, im, nimi.\n' +
      'Po przyimku zaimki 3. osoby zaczynają się od <b>n-</b>: <i>dla niego, z nią, o nich, do niej, bez nich</i>.',
    examples: ['Daj mi, proszę, ten długopis.', 'Kupiłem to dla niego.', 'Często o nich myślę.'],
  },
  {
    id: 'ktory-jaki',
    title: 'Zdania z „który” i „jaki”',
    task: 'I',
    rule:
      '<b>Który / jaki</b> odmieniają się jak przymiotnik. <b>Rodzaj i liczba</b> zależą od rzeczownika, do którego się odnoszą, a <b>przypadek</b> — od funkcji w zdaniu podrzędnym.\n' +
      '<i>To jest kobieta, <b>która</b> mieszka obok</i> (mianownik). <i>To jest kobieta, <b>którą</b> wczoraj poznałem</i> (biernik). <i>To jest kobieta, <b>o której</b> ci mówiłem</i> (miejscownik).\n' +
      'Przed <b>który</b> zawsze stawiamy przecinek.',
    examples: ['Ma swoje wady, o których powinniśmy wiedzieć.', 'Film, który widziałem, był świetny.', 'Szukam mieszkania, w którym jest balkon.'],
  },
  {
    id: 'swoj',
    title: 'Zaimek „swój”',
    task: 'I',
    rule:
      '<b>Swój</b> znaczy „należący do podmiotu zdania”. Gdy właściciel jest podmiotem, w 3. osobie używamy <b>swój</b>, a nie <i>jego / jej</i>.\n' +
      '<i>Ania czyta <b>swoją</b> książkę</i> = książkę Ani. <i>Ania czyta <b>jej</b> książkę</i> = książkę innej kobiety.\n' +
      'W 1. i 2. osobie można użyć obu form: <i>Robię swoją / moją pracę</i>. <b>Swój</b> nie występuje w mianowniku jako część podmiotu.',
    examples: ['Paweł odwiedził swoich rodziców.', 'Opowiedz o swoich planach.', 'Każdy ma swoje zdanie.'],
  },
  {
    id: 'liczebniki',
    title: 'Liczebnik i rzeczownik',
    task: 'I',
    rule:
      '<b>1</b>: rzeczownik w mianowniku l. poj. (<i>jeden kot</i>). <b>2, 3, 4</b> (także 22–24, 32–34…): mianownik l. mn. (<i>dwa koty, trzy książki</i>). <b>5–21</b> (i 25–31…): <b>dopełniacz l. mn.</b> (<i>pięć kotów, dwanaście książek</i>), a czasownik w 3. os. l. poj. rodzaju nijakiego (<i>przyszło pięć osób</i>).\n' +
      'Rodzaj: <i>dwa</i> (m. i n.), <i>dwie</i> (ż.): <i>dwie kobiety</i>. Męskoosobowe: <i>dwaj panowie / dwóch panów, czterej studenci / czterech studentów, pięciu studentów</i>.',
    examples: ['Mieszkamy tu od czterech lat.', 'Na spotkanie przyszło dwadzieścia osób.', 'Mam dwie siostry i dwóch braci.'],
  },
  {
    id: 'wolacz',
    title: 'Wołacz w listach i rozmowie',
    task: 'I',
    rule:
      'Wołacza używamy, gdy zwracamy się do kogoś: w liście, e-mailu, rozmowie.\n' +
      'Formalnie: <i><b>Szanowni Państwo!</b>, <b>Szanowna Pani</b>, <b>Panie Profesorze</b>, <b>Pani Doktor</b></i>. Nieformalnie: <i><b>Kochana Mamo!</b>, <b>Droga Aniu</b>, <b>Drogi Marku</b>, <b>Tomku</b></i>.\n' +
      'W liście po zwrocie stawiamy wykrzyknik lub przecinek; po przecinku piszemy dalej małą literą. Zaimki <i>Ty, Ciebie, Pan, Pani</i> w listach piszemy wielką literą.',
    examples: ['Kochana Mamo! Pozdrawiam Cię serdecznie z Poznania.', 'Szanowni Państwo, dzisiejszy wykład zacznę od…', 'Droga Kasiu, dziękuję za list!'],
  },
  {
    id: 'przeczenie',
    title: 'Zaimki nieokreślone i podwójne przeczenie',
    task: 'I',
    rule:
      '<b>ktoś, coś, gdzieś, kiedyś, jakiś</b> — w zdaniach twierdzących. <b>nikt, nic, nigdzie, nigdy, żaden</b> — w zdaniach przeczących, i <b>zawsze z „nie”</b> przy czasowniku (podwójne przeczenie): <i>Nikt <b>nie</b> przyszedł. Nic <b>nie</b> wiem. Nigdy <b>nie</b> byłem w Paryżu.</i>\n' +
      'Odmiana: <i>nikt – nikogo – nikomu – nikim</i>; <i>nic – niczego – niczemu – niczym</i>: <i>Niczym się nie interesujesz.</i>',
    examples: ['Ktoś do ciebie dzwonił.', 'Nikogo nie było w domu.', 'Nigdzie nie mogę znaleźć kluczy.'],
  },
  {
    id: 'spojniki',
    title: 'Spójniki: że, żeby, bo, więc, ale, a',
    task: 'II',
    rule:
      '<b>że</b> — treść (mówię, myślę, wiem, że…); <b>żeby</b> — cel lub życzenie (uczę się, żeby zdać; chcę, żebyś przyszedł — po <i>żeby</i> forma jak w czasie przeszłym); <b>bo / ponieważ</b> — przyczyna; <b>więc / dlatego</b> — skutek; <b>ale</b> — przeciwieństwo; <b>a</b> — zestawienie dwóch różnych rzeczy (<i>ja lubię kawę, a on herbatę</i>); <b>lub / albo / czy</b> — wybór.\n' +
      'Przecinek stawiamy przed: <i>że, żeby, bo, ponieważ, więc, dlatego, ale, a, który, kiedy, gdy, jeśli</i>. Bez przecinka przed: <i>i, oraz, lub, albo</i> (jeśli występują raz).',
    examples: ['Wiem, że jesteś zmęczony.', 'Wstałem wcześnie, żeby zdążyć na pociąg.', 'Padał deszcz, więc zostaliśmy w domu.'],
  },
  {
    id: 'warunkowe',
    title: 'Jeśli… to… / gdyby… to… / im… tym…',
    task: 'II',
    rule:
      '<b>Jeśli / jeżeli … (to) …</b> — warunek realny: <i>Jeśli będzie ładna pogoda, (to) pojedziemy nad jezioro.</i>\n' +
      '<b>Gdyby … (to) …</b> — warunek nierealny lub mało prawdopodobny; po <i>gdyby</i> dodajemy końcówkę osobową i formę czasu przeszłego: <i>gdybym miał(a), gdybyś wiedział(a), gdybyśmy mogli</i>; w drugiej części tryb przypuszczający: <i>Gdybym miał czas, pojechałbym z wami.</i>\n' +
      '<b>Im + stopień wyższy …, tym + stopień wyższy …</b>: <i>Im więcej czytasz, tym lepiej piszesz.</i>',
    examples: ['Jeżeli się spóźnisz, zadzwoń.', 'Gdybyś zapytał, pomógłbym ci.', 'Im dłużej czekam, tym bardziej się denerwuję.'],
  },
  {
    id: 'stopniowanie-przymiotnikow',
    title: 'Stopniowanie przymiotników',
    task: 'III',
    rule:
      'Stopień wyższy: <b>-szy / -ejszy</b> (<i>nowy – nowszy, ładny – ładniejszy</i>), często z wymianą: <i>wysoki – wyższy, długi – dłuższy, bliski – bliższy, lekki – lżejszy</i>. Najwyższy: <b>naj-</b> + stopień wyższy (<i>najnowszy</i>).\n' +
      'Nieregularne: <i>dobry – lepszy – najlepszy, zły – gorszy, duży – większy, mały – mniejszy</i>.\n' +
      'Opisowe: <b>bardziej / najbardziej, mniej / najmniej</b> + przymiotnik (<i>bardziej zmęczony, mniej kosztowny</i>).\n' +
      'Porównanie: <b>niż</b> + mianownik albo <b>od</b> + dopełniacz: <i>wyższy niż brat / od brata</i>.',
    examples: ['Koty są bardziej niezależne od psów.', 'To najlepsza restauracja w mieście.', 'Produkty są coraz droższe.'],
  },
  {
    id: 'stopniowanie-przyslowkow',
    title: 'Stopniowanie przysłówków',
    task: 'III',
    rule:
      'Przysłówek opisuje czasownik (<i>jedzie <b>szybko</b></i>), przymiotnik — rzeczownik (<i><b>szybki</b> samochód</i>).\n' +
      'Stopień wyższy: <b>-ej</b> (<i>szybko – szybciej, łatwo – łatwiej, często – częściej, ciepło – cieplej</i>), najwyższy: <b>naj-</b> (<i>najszybciej</i>).\n' +
      'Nieregularne: <i>dobrze – lepiej, źle – gorzej, dużo – więcej, mało – mniej</i>.\n' +
      'Opisowe: <i>bardziej gorąco, mniej wygodnie</i>.',
    examples: ['Psy łatwiej akceptują podróże niż koty.', 'Ze wszystkich zwierząt najdłużej żyją żółwie.', 'Mów, proszę, wolniej.'],
  },
  {
    id: 'czas-terazniejszy',
    title: 'Czas teraźniejszy: koniugacje',
    task: 'IV',
    rule:
      '<b>-m, -sz</b>: <i>czytam, czytasz, czytają; rozumiem, rozumiesz, rozumieją; wiem, wiesz, wiedzą; jem, jesz, jedzą</i>.\n' +
      '<b>-ę, -esz</b>: <i>piszę, piszesz, piszą; biorę, bierzesz, biorą; mogę, możesz, mogą; chcę, chcesz, chcą; jadę, jedziesz</i>.\n' +
      '<b>-ę, -isz / -ysz</b>: <i>robię, robisz; mówię, mówisz; widzę, widzisz; uczę się, uczysz się</i>.\n' +
      '<b>-ować → -uję</b>: <i>pracować – pracuję; kupować – kupuję</i>. <b>-ywać / -iwać → -uję</b> (zwykle): <i>pokazywać – pokazuję</i>, ale <i>nazywać się – nazywam się</i>. <b>-awać → -aję</b>: <i>dawać – daję, wstawać – wstaję</i>.',
    examples: ['Codziennie wstaję o szóstej.', 'Czy możesz mi pomóc?', 'Oni dużo pracują i rzadko odpoczywają.'],
  },
  {
    id: 'czas-przeszly',
    title: 'Czas przeszły',
    task: 'IV',
    rule:
      'Temat bezokolicznika + <b>-ł-</b> + końcówka: <i>czytałem / czytałam, czytałeś / czytałaś, czytał / czytała / czytało, czytaliśmy / czytałyśmy, czytaliście / czytałyście, czytali / czytały</i>.\n' +
      '<b>-li</b> — grupa z mężczyzną (męskoosobowa), <b>-ły</b> — pozostałe.\n' +
      'Wymiana <b>-eć</b>: <i>mieć – miał – mieli, chcieć – chciał – chcieli, widzieć – widział – widzieli</i>.\n' +
      'Nieregularne: <i>iść – szedł, szła, szli; przyjść – przyszedł, przyszła; móc – mógł, mogła; jeść – jadł, jedli; wziąć – wziął, wzięła</i>.',
    examples: ['Wczoraj poszłam do kina.', 'Jakie decyzje podjąłeś w zeszłym miesiącu?', 'Nie mogli przyjść, bo byli chorzy.'],
  },
  {
    id: 'czas-przyszly',
    title: 'Czas przyszły prosty i złożony',
    task: 'IV',
    rule:
      'Czasowniki <b>niedokonane</b> mają czas przyszły złożony: <b>będę, będziesz, będzie, będziemy, będziecie, będą</b> + bezokolicznik <i>(będę czytać)</i> albo + forma na <b>-ł</b> <i>(będę czytał / czytała, będziemy czytali)</i>.\n' +
      'Czasowniki <b>dokonane</b> mają czas przyszły prosty: odmieniają się jak w czasie teraźniejszym, ale znaczą przyszłość: <i>przeczytam, zrobię, kupię, pójdę, zobaczymy</i>.\n' +
      'Uwaga: <i>będę przeczytać</i> — błąd! Czasownik dokonany nie łączy się z <b>będę</b>.',
    examples: ['Jutro będę cały dzień pracować.', 'Kupię bilety wieczorem.', 'W przyszłym roku będziemy mieszkali w Gdańsku.'],
  },
  {
    id: 'aspekt',
    title: 'Aspekt: dokonany czy niedokonany?',
    task: 'VII',
    rule:
      '<b>Niedokonany</b>: proces, czynność powtarzana, trwanie (<i>często, codziennie, zawsze, długo, właśnie</i>): <i>Codziennie czytam gazetę.</i>\n' +
      '<b>Dokonany</b>: rezultat, jednorazowa zakończona czynność, sekwencja zdarzeń (<i>najpierw…, potem…</i>): <i>Przeczytałem już tę książkę.</i>\n' +
      'Pary: przedrostek (<i>robić – zrobić, pisać – napisać, czytać – przeczytać, jeść – zjeść</i>), zmiana sufiksu (<i>kupować – kupić, dawać – dać, zapraszać – zaprosić</i>), inny czasownik (<i>brać – wziąć, mówić – powiedzieć, oglądać – obejrzeć, widzieć – zobaczyć</i>).\n' +
      'Czas teraźniejszy mają tylko czasowniki niedokonane.',
    examples: ['Kiedy oglądałam film, ktoś zadzwonił.', 'Najpierw zjadłem obiad, potem wyszedłem.', 'Zawsze kupuję chleb w tej piekarni.'],
  },
  {
    id: 'tryb-rozkazujacy',
    title: 'Tryb rozkazujący i „niech”',
    task: 'VII',
    rule:
      'Tworzymy go od 3. osoby l. mn. czasu teraźniejszego: <i>czytają → <b>czytaj, czytajmy, czytajcie</b>; robią → <b>rób, róbmy, róbcie</b>; piszą → <b>pisz</b></i>.\n' +
      'Nieregularne: <i>być – bądź, mieć – miej, jeść – jedz, wiedzieć – wiedz, dać – daj, wziąć – weź, iść – idź</i>.\n' +
      '3. osoba i forma grzecznościowa: <b>niech</b> + czas teraźniejszy / przyszły prosty: <i>Niech pan usiądzie. Niech oni kupią chleb.</i>\n' +
      'Z przeczeniem zwykle aspekt <b>niedokonany</b>: <i>Kup chleb! → Nie kupuj chleba!</i>',
    examples: ['Przyjdź punktualnie i wyłącz telefon.', 'Nie żartujcie sobie ze mnie!', 'Niech Bartek przedstawi swoje doświadczenia.'],
  },
  {
    id: 'tryb-przypuszczajacy',
    title: 'Tryb przypuszczający',
    task: 'VII',
    rule:
      'Forma czasu przeszłego + <b>by</b> + końcówka osobowa: <i>zrobiłbym / zrobiłabym, zrobiłbyś / zrobiłabyś, zrobiłby / zrobiłaby, zrobilibyśmy / zrobiłybyśmy, zrobilibyście, zrobiliby / zrobiłyby</i>.\n' +
      'Używamy go do grzecznych próśb (<i>Czy mógłby Pan…?</i>, <i>Chciałabym zapytać…</i>), rad (<i>Na twoim miejscu poszedłbym do lekarza</i>), marzeń i warunków nierealnych (<i>gdyby…</i>).\n' +
      'Akcent: <i>zro<b>bi</b>łbym</i> (przedostatnia sylaba), ale <i>zro<b>bi</b>libyśmy</i>, <i>zro<b>bi</b>libyście</i> — na czwartą sylabę od końca.',
    examples: ['Chciałabym się dobrze przygotować.', 'Czy mógłbyś mi pomóc?', 'Gdybym wygrał milion, kupiłbym dom nad morzem.'],
  },
  {
    id: 'pytania',
    title: 'Pytanie o część zdania',
    task: 'V',
    rule:
      'Zaimek pytający ma <b>ten sam przypadek i ten sam przyimek</b> co odpowiedź: <i>Na co czekała? — Na list. Z kim była? — Z mężem. O czym rozmawiali? — O pracy.</i>\n' +
      '<b>kto / co</b> w przypadkach: <i>kogo, komu, kim, o kim; czego, czemu, czym, o czym</i>. <b>jaki</b> — cecha (<i>Na jakim filmie? — Na przyrodniczym</i>), <b>który</b> — wybór z grupy, <b>czyj</b> — właściciel.\n' +
      'Okoliczności: <i>gdzie? dokąd? skąd? kiedy? jak? jak długo? jak często? dlaczego? po co? ile?</i> Po pytaniu zwykle szyk: zaimek + czasownik + podmiot.',
    examples: ['Czym Paweł podkreślił zdanie? — Długopisem.', 'Jak wyglądała panna młoda? — Pięknie.', 'O co nauczyciel zapytał uczniów? — O ich plany.'],
  },
  {
    id: 'rekcja',
    title: 'Rekcja: ten sam sens, inna konstrukcja',
    task: 'VI',
    rule:
      'Wiele myśli można wyrazić dwiema konstrukcjami z różnymi przypadkami:\n' +
      '<i>lubię zupę</i> (B) → <i>zupa mi <b>smakuje</b></i> (M + C); <i>muszę kupić chleb</i> → <i><b>potrzebuję</b> chleba</i> (D); <i>coś mnie <b>interesuje</b></i> (B) → <i><b>interesuję się</b> czymś</i> (N); <i>jest pianistą</i> → <i><b>gra na</b> fortepianie</i> (Msc); <i>cieszy się, że dostała tort</i> → <i><b>cieszy się z</b> tortu</i> (D); <i><b>tęsknię za</b> domem</i> (N); <i><b>martwię się o</b> ciebie</i> (B); <i><b>zależy</b> mi <b>na</b> tym</i> (Msc).\n' +
      'Ucz się czasowników razem z pytaniem: <i>bać się kogo? czego?</i>, <i>pomagać komu? w czym?</i>',
    examples: ['Mój brat lubi zupę pomidorową. → Bratu smakuje zupa pomidorowa.', 'Naukowców zaciekawiło ocieplenie. → Naukowcy zainteresowali się ociepleniem.', 'Dziękuję ci za pomoc.'],
  },
  {
    id: 'przyimki',
    title: 'Przyimki i przypadki',
    task: 'VIII',
    rule:
      '<b>Dopełniacz</b>: <i>do, od, z</i> (skąd?), <i>bez, dla, obok, koło, u, podczas</i>. <b>Celownik</b>: <i>dzięki, wbrew</i>. <b>Narzędnik</b>: <i>z</i> (razem), <i>przed, za, nad, pod, między</i> (gdzie?).\n' +
      '<b>w / na</b>: + miejscownik — gdzie? (<i>w kinie, na poczcie</i>); <b>na / w</b> + biernik — dokąd? (<i>na pocztę, na koncert, w góry</i>), ale zwykle <b>do</b> + dopełniacz (<i>do kina, do sklepu</i>). <b>za</b> + biernik: czas, cena, podziękowanie (<i>za tydzień, za 10 zł, dziękuję za list</i>). <b>po</b> + miejscownik: <i>po obiedzie, po mieście</i>. <b>o</b> + miejscownik (o czym?) / + biernik (prosić o, pytać o).\n' +
      'Przed niektórymi grupami spółgłosek przyimek dostaje <b>-e</b>: <i>ze snem, ze mną, we wtorek, we Wrocławiu</i>.',
    examples: ['Lampę postaw przy niskim stoliku.', 'Spotkajmy się przed kinem za kwadrans siódma.', 'Wracają z Krakowa do Warszawy.'],
  },
];

export function grammarById(id: string): GrammarPoint | undefined {
  return GRAMMAR.find((g) => g.id === id);
}
