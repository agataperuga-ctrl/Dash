/*
 * Słownik terminów używanych w narzędziach (jedno źródło dla strony slownik.html,
 * podpowiedzi przy etykietach i odnośników z diagnoz).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Glossary = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GROUPS = [
    ['podstawy', 'Podstawy skali RAG'],
    ['zmiennosc', 'Zmienność: szum, sygnał, szok'],
    ['trend', 'Trend i sezonowość'],
    ['statystyka', 'Pojęcia statystyczne w diagnozach'],
    ['diagnozy', 'Diagnozy kalibracji'],
    ['reguly', 'Reguły zmiany koloru'],
    ['sugestie', 'Sugestie i ustawienia progów'],
    ['sciezka', 'Ścieżka dojścia do celu'],
    ['proba', 'Próba i agregacja (kontrole rozmów)'],
    ['wady', 'Wady skali i zjawiska organizacyjne'],
  ];

  // [id, grupa, termin, definicja]
  const TERMS = [
    // Podstawy
    ['rag', 'podstawy', 'RAG', 'Trójkolorowa skala statusu: czerwony (Red), bursztynowy (Amber), zielony (Green). W narzędziu dodatkowo litery C / B / Z, żeby kolor nie był jedynym nośnikiem informacji.'],
    ['kierunek', 'podstawy', 'Kierunek wskaźnika', '„Więcej = lepiej” (np. NPS) albo „mniej = lepiej” (np. rezygnacja, koszt). Decyduje, po której stronie progu jest zielony.'],
    ['prog-zielony', 'podstawy', 'Próg zielony', 'Granica, od której wynik jest zielony: dla „więcej = lepiej” wynik ≥ progu, dla „mniej = lepiej” wynik ≤ progu.'],
    ['prog-czerwony', 'podstawy', 'Próg czerwony', 'Granica, za którą wynik jest czerwony: dla „więcej = lepiej” wynik < progu, dla „mniej = lepiej” wynik > progu.'],
    ['strefa-bursztynowa', 'podstawy', 'Strefa bursztynowa (szerokość bursztynu)', 'Przedział między progiem zielonym a czerwonym. Szerokość to odległość między progami; w narzędziu porównywana z szumem (σ).'],
    ['kalibracja', 'podstawy', 'Kalibracja progów', 'Sprawdzenie, czy kolory niosą informację: zielony jest normą, czerwony oznacza rzeczywisty problem, a kolor nie zmienia się od samego szumu. To pytanie o działanie progów, nie o ambicję.'],
    ['cel-vs-prog', 'podstawy', 'Próg ostrzegawczy a cel', 'Próg ostrzegawczy mówi, czy dzieje się coś nietypowego (ustawiany na zmienność). Cel mówi, gdzie chcemy być (ustawiany na ambicję). Jeden próg pełniący obie role to częste źródło problemów.'],
    ['ambicja', 'podstawy', 'Ambicja', 'Czy zielony oznacza wynik naprawdę dobry, a nie tylko typowy. Kalibracja tego nie ocenia — do tego służy osobny cel.'],
    ['okno-analizy', 'podstawy', 'Okno analizy', 'Zakres kwartałów branych pod uwagę w ocenie: cała historia albo ostatnie 8, 12 lub 16 kwartałów.'],
    ['ocena-kalibracji', 'podstawy', 'Ocena kalibracji', 'Źle skalibrowany — co najmniej jeden problem; do przeglądu — co najmniej jedna uwaga; dobrze skalibrowany — bez zastrzeżeń.'],

    // Zmienność
    ['szum', 'zmiennosc', 'Szum', 'Zwykłe, przypadkowe wahania wyniku z kwartału na kwartał, bez rzeczywistej przyczyny. Przykład: NPS skacze między 42 a 45 bez zmiany jakości obsługi.'],
    ['sygnal', 'zmiennosc', 'Sygnał', 'Prawdziwa zmiana sytuacji, która zwykle trwa kilka kwartałów, np. stopniowy spadek jakości.'],
    ['szok', 'zmiennosc', 'Szok', 'Nagłe, jednorazowe, duże odchylenie z konkretną przyczyną (np. NPS 28 przy normie 42–44). W narzędziu to kwartał oznaczony jako anomalia; reguły i diagnozy traktują go inaczej niż szum — szok ma od razu zmienić kolor.'],
    ['sigma', 'zmiennosc', 'σ (sigma), typowy szum', 'Miara wielkości zwykłych wahań, w jednostkach wskaźnika. Przy NPS σ ≈ 1,8 pkt, więc wahania rzędu ±2 pkt są normalne. Wszystkie progi „w σ” odnoszą się do tej wielkości.'],
    ['odchylenie-standardowe', 'zmiennosc', 'Odchylenie standardowe', 'Klasyczna miara rozrzutu wyników wokół średniej. σ w narzędziu jest jej odporną wersją.'],
    ['mediana', 'zmiennosc', 'Mediana', 'Wartość środkowa po posortowaniu. W odróżnieniu od średniej pojedynczy skok jej nie przesuwa.'],
    ['mad', 'zmiennosc', 'Odporne odchylenie (MAD × 1,4826)', 'Mediana odchyleń bezwzględnych od mediany, przemnożona przez 1,4826. Daje σ, której pojedyncze anomalie nie zawyżają; mnożnik sprawia, że przy zwykłym szumie wynik odpowiada odchyleniu standardowemu.'],
    ['wartosc-oczekiwana', 'zmiennosc', 'Wartość oczekiwana', 'Wynik, jakiego model spodziewał się w danym kwartale na podstawie trendu i sezonowości.'],
    ['reszta', 'zmiennosc', 'Reszta', 'Różnica między wynikiem a wartością oczekiwaną. Narzędzie liczy σ z reszt, czyli z szumu po usunięciu trendu i sezonowości.'],
    ['anomalia', 'zmiennosc', 'Anomalia', 'Kwartał z nietypowo dużą resztą, oceniany zmodyfikowanym z-score (ile typowych odchyleń dzieli wynik od oczekiwanego): anomalia od |z| ≥ 3,5, „do obserwacji” od |z| ≥ 2,5. Korzystna lub niekorzystna zależnie od kierunku wskaźnika.'],
    ['z-score', 'zmiennosc', 'z-score (zmodyfikowany)', 'Odchylenie od wartości oczekiwanej wyrażone w typowych odchyleniach: 0,6745 · (reszta − mediana reszt) / MAD.'],

    // Trend
    ['trend', 'trend', 'Trend', 'Trwały kierunek zmian wyniku — w górę lub w dół. W narzędziu liczy się, gdy jest istotny statystycznie i praktycznie.'],
    ['tempo', 'trend', 'Nachylenie (tempo)', 'O ile wynik zmienia się średnio na kwartał, np. −1,95 p.p./kw. przy rezygnacji kart.'],
    ['theil-sen', 'trend', 'Theil–Sen', 'Odporna metoda liczenia nachylenia: mediana nachyleń wszystkich par punktów. Pojedynczy skok jej nie wypacza.'],
    ['biezace-tempo', 'trend', 'Bieżące tempo', 'Nachylenie z ostatnich 8 kwartałów — z niego liczone są prognozy (prosta przez całą historię myli się po zmianie reżimu). Tempo z ostatnich 4 kw. pokazuje, czy zmiana przyspiesza, czy zwalnia.'],
    ['mann-kendall', 'trend', 'Test Manna–Kendalla', 'Test statystyczny, czy w danych jest trend, czy wahania są przypadkowe.'],
    ['istotnosc-praktyczna', 'trend', 'Istotność praktyczna trendu', 'Trend liczy się, gdy w ostatnich 8 kwartałach zmienił wynik o co najmniej 2σ. Istotny statystycznie, ale drobny trend jest pomijany.'],
    ['sezonowosc', 'trend', 'Sezonowość', 'Powtarzalny wzór w ciągu roku, np. przychody zawsze niższe w Q1.'],
    ['indeks-sezonowy', 'trend', 'Indeks sezonowy', 'O ile dany kwartał roku jest typowo wyższy lub niższy od średniej: w modelu multiplikatywnym jako mnożnik (0,9 = o 10% niżej), w addytywnym jako różnica w jednostkach.'],
    ['oczyszczony', 'trend', 'Szereg oczyszczony z sezonowości', 'Wyniki po usunięciu wzoru rocznego; na nim liczone są trend i progi sezonowe.'],
    ['rezim', 'trend', 'Reżim / zmiana reżimu', 'Okres, w którym wskaźnik zachowuje się w określony sposób; np. rezygnacja stała ~45% do 2024 r., potem spadała.'],
    ['dryf', 'trend', 'Dryf', 'Statyczne progi przestają pasować do wskaźnika z trendem: na początku historii są za ostre, później za łagodne (lub odwrotnie).'],

    // Statystyka
    ['p-value', 'statystyka', 'p (p-value)', 'Prawdopodobieństwo, że taki lub silniejszy wzór wyszedłby przypadkiem. Im mniejsze, tym pewniej wzór jest prawdziwy.'],
    ['istotnosc', 'statystyka', 'Istotność statystyczna', 'p < 0,05, czyli mniej niż 5% szans na przypadek.'],
    ['fisher', 'statystyka', 'Dokładny test Fishera', 'Porównuje odsetki w dwóch małych grupach. W narzędziu: dryf (pierwsze vs ostatnie 8 kwartałów) i sezonowość (najgorszy kwartał roku vs pozostałe).'],
    ['bonferroni', 'statystyka', 'Poprawka Bonferroniego', 'Zaostrzenie progu istotności, gdy sprawdza się wiele rzeczy naraz: przy wyborze najgorszego z 4 kwartałów próg to 0,05 / 4 = 0,0125.'],
    ['kwantyl', 'statystyka', 'Kwantyl (percentyl)', 'Wartość, poniżej której leży dany odsetek danych; kwantyl 10% to wynik, od którego 10% kwartałów było niższych.'],
    ['rozklad-docelowy', 'statystyka', 'Rozkład docelowy', 'Zakładany odsetek kolorów w historii, domyślnie 70% zielonych, 20% bursztynowych, 10% czerwonych. Diagnoza „Rozkład odbiega od docelowego” mierzy różnicę odległością całkowitej zmienności (od 0 — identyczne — do 1).'],
    ['losowanie-niezalezne', 'statystyka', 'Losowanie niezależne (punkt odniesienia)', 'Jak często zmieniałby się kolor, gdyby każdy kwartał losować osobno z tymi samymi proporcjami kolorów. Prawdziwy sygnał zmienia się rzadziej.'],

    // Diagnozy
    ['zawsze-zielony', 'diagnozy', 'Zawsze zielony', 'Ani jednego kwartału poza zielonym, a typowy wynik leży co najmniej 3σ od progu — progi nic nie sygnalizują. Bliżej niż 3σ to tylko informacja.'],
    ['chronicznie-czerwony', 'diagnozy', 'Zawsze / chronicznie czerwony', 'Czerwony w 100% lub w co najmniej 50% kwartałów. Stały alarm przestaje alarmować.'],
    ['migotanie', 'diagnozy', 'Migotanie statusu', 'Kolor zmienia się prawie co kwartał — mniej więcej tak często, jakby go losowano. Kolor oddaje szum, nie sytuację.'],
    ['przeskok', 'diagnozy', 'Przeskok', 'Bezpośrednia zmiana z zielonego na czerwony (lub odwrotnie) z pominięciem bursztynu.'],
    ['waski-bursztyn', 'diagnozy', 'Bursztyn węższy niż szum', 'Strefa bursztynowa węższa niż 1σ — zwykłe wahanie wystarcza, by ją przeskoczyć.'],
    ['brak-bursztynu', 'diagnozy', 'Strefa bursztynowa nie działa', 'Bursztyn nie pojawił się ani razu, mimo zwykłych (nie-anomalnych) spadków do czerwonego.'],
    ['dlugi-bursztyn', 'diagnozy', 'Długi bursztyn („parking”)', 'Co najmniej 3 kwartały bursztynu z rzędu — bez powrotu do zielonego i bez eskalacji.'],
    ['poprawa-w-czerwonym', 'diagnozy', 'Poprawa w czerwonym', 'Kolor stale czerwony, ale wskaźnik istotnie się poprawia. Nie luzuj progów — pokaż kierunek albo ścieżkę do celu.'],
    ['pogorszenie-w-zielonym', 'diagnozy', 'Pogorszenie w zielonym', 'Kolor stale zielony, ale wskaźnik istotnie się pogarsza — status jeszcze tego nie pokazuje.'],
    ['przeoczona-anomalia', 'diagnozy', 'Przeoczona anomalia', 'Model wykrył niekorzystny skok, a RAG pokazał zielony — progi są zbyt odległe od typowego poziomu.'],
    ['status-sezon', 'diagnozy', 'Status zależy od pory roku', 'Kolor oddaje sezon, nie wynik: najgorszy kwartał roku istotnie częściej wypada poza zielonym niż pozostałe.'],
    ['zmiana-progow', 'diagnozy', 'Kolor zmieniony przez zmianę progów', 'Kolor zmienił się w kwartale zmiany progów, choć wynik prawie się nie zmienił.'],

    // Reguły
    ['efekt-klifu', 'reguly', 'Efekt klifu', 'Kolor zmienia się przy przekroczeniu progu nawet o włos (92,9 — bursztyn, 93,0 — zielony), choć różnica jest bez znaczenia.'],
    ['histereza', 'reguly', 'Histereza', 'Różne progi wejścia i wyjścia: pogorszenie koloru od razu po przekroczeniu progu, powrót dopiero gdy wynik jest o 0,5σ za progiem. Zapobiega przeskakiwaniu, gdy wynik leży przy progu; układ „pamięta”, skąd przyszedł.'],
    ['potwierdzenie', 'reguly', 'Potwierdzenie (2 kwartały)', 'Kolor zmienia się dopiero, gdy 2 kolejne kwartały są po tej samej stronie obecnego koloru; nowy kolor to ostrożniejszy z dwóch. Wyjątek: kwartał-anomalia (szok) zmienia kolor od razu.'],
    ['kolor-po-regule', 'reguly', 'Kolor surowy a kolor po regule', 'Surowy wynika z samego porównania z progiem w danym kwartale; po regule — z uwzględnieniem histerezy lub potwierdzenia.'],
    ['opoznienie-reakcji', 'reguly', 'Opóźnienie reakcji', 'Koszt reguł zmiany koloru: prawdziwy problem może pojawić się w kolorze o kwartał później.'],

    // Sugestie
    ['metoda-szumu', 'sugestie', 'Metoda szumu (karta kontrolna)', 'Zielony do 1σ od mediany, czerwony dalej niż 2σ w niekorzystną stronę — jak karty kontrolne Shewharta w kontroli jakości.'],
    ['metoda-kwantyli', 'sugestie', 'Metoda kwantyli', 'Progi dobrane tak, żeby historia dała rozkład docelowy (np. 70 / 20 / 10).'],
    ['poszerzenie-bursztynu', 'sugestie', 'Poszerzenie bursztynu', 'Narzędzie nie proponuje strefy bursztynowej węższej niż 1σ — także po zaokrągleniu.'],
    ['gonienie-wyniku', 'sugestie', 'Gonienie wyniku (blokada sugestii)', 'Przesuwanie progów pod obecny wynik zamiast mierzenia postępu. Przy istotnym trendzie narzędzie blokuje sugestie luzujące próg czerwony.'],
    ['progi-sezonowe', 'sugestie', 'Progi sezonowe', 'Osobne progi dla każdego kwartału roku: progi bazowe przesunięte o indeks sezonowy.'],
    ['historia-progow', 'sugestie', 'Historia progów', 'Progi obowiązujące w różnych okresach (kolumna od_kwartalu). Pasek „Wtedy” pokazuje kolory według progów z tamtego czasu.'],

    // Ścieżka
    ['sciezka', 'sciezka', 'Ścieżka dojścia do celu', 'Linia prosta od wyniku w kwartale startu do celu w terminie, np. 45% w 2024-Q3 → 15% w 2027-Q4.'],
    ['tolerancja', 'sciezka', 'Tolerancja', 'Dopuszczalne odchylenie od ścieżki (domyślnie 1σ), w którym status to „lekko za ścieżką”.'],
    ['status-sciezki', 'sciezka', 'Na ścieżce / lekko za / wyraźnie za', 'Wynik zgodny ze ścieżką lub lepszy; gorszy o mniej niż tolerancja; gorszy o więcej.'],
    ['wymagane-tempo', 'sciezka', 'Wymagane tempo', 'Zmiana na kwartał potrzebna, żeby zdążyć z celem w terminie.'],
    ['prognoza', 'sciezka', 'Prognoza', 'Wynik w terminie przy utrzymaniu bieżącego tempa oraz kwartał, w którym przy tym tempie cel zostałby osiągnięty.'],

    // Próba
    ['proba', 'proba', 'Próba', 'Liczba skontrolowanych przypadków (np. rozmów) w kwartale, oznaczana n.'],
    ['blad-proby', 'proba', 'Błąd próby / błąd standardowy (SE)', 'Jak bardzo średnia z próby może różnić się od prawdziwej jakości tylko przez to, które przypadki wylosowano. SE = odchylenie ocen / √n; przy 30 kontrolach i odchyleniu 11 pkt to ok. ±2 pkt.'],
    ['przedzial-ufnosci', 'proba', 'Przedział ufności', 'Zakres, w którym z określoną pewnością (poziom ufności 90 / 95 / 99%) leży prawdziwy wynik. Przy 95%: średnia ± 1,96·SE.'],
    ['kolor-z-proba', 'proba', 'Kolor bez próby a z próbą', 'Bez próby — z samej średniej. Z próbą — z górnej granicy przedziału ufności: czerwony tylko przy pewnym spadku.'],
    ['kolor-z-losowania', 'proba', '„?” — kolor z losowania', 'Sama średnia dawała gorszy kolor, ale spadek mieści się w błędzie próby.'],
    ['minimalna-proba', 'proba', 'Minimalna i zalecana próba', 'Liczba kontroli, przy której strefa bursztynowa (szerokość w) jest szeroka na 1 SE — minimum n = (σ/w)² — lub na 2 SE — zalecana n = (2σ/w)².'],
    ['szacunek-sigma', 'proba', 'Szacunek σ z wahań', 'Gdy w danych brak odchylenia ocen, narzędzie szacuje je z różnic między kwartałami. Wynik bywa zawyżony (ostrożny).'],
    ['licznik-mianownik', 'proba', 'Wskaźnik licznik / mianownik', 'Odsetek liczony z dwóch liczb, np. 52 transakcje poza rynkiem docelowym z 1 240 wszystkich = 4,2%. Pokazuj obie liczby: ten sam procent przy 100 i przy 10 000 transakcjach znaczy co innego.'],
    ['baza', 'proba', 'Baza (mianownik)', 'Liczba wszystkich przypadków, od których liczony jest odsetek (np. wszystkie transakcje). Im mniejsza baza, tym większy błąd odsetka.'],
    ['blad-z-bazy', 'proba', 'Błąd z bazy', 'Błąd standardowy odsetka: √(p(1−p)/n). Przy 4% i 100 transakcjach to ±2,0 p.p., przy 1 000 — ±0,6 p.p., przy 10 000 — ±0,2 p.p.'],
    ['przedzial-wilsona', 'proba', 'Przedział Wilsona', 'Przedział ufności dla odsetka, poprawny także przy małej bazie i odsetkach bliskich 0% lub 100% (zwykły wzór p ± 1,96·SE daje wtedy bzdury, np. ujemne odsetki).'],
    ['rozklad-zmiany', 'proba', 'Rozkład zmiany (licznik a baza)', 'Podział zmiany odsetka na część wynikającą ze zmiany licznika i część wynikającą ze zmiany mianownika (wartość Shapleya — części sumują się do całej zmiany). Odsetek może wzrosnąć tylko dlatego, że spadła baza.'],
    ['udzial-wartosciowy', 'proba', 'Udział liczbowy a wartościowy', 'Udział liczony liczbą transakcji i udział liczony wartością sprzedaży mogą się mocno różnić (np. wiele drobnych transakcji poza rynkiem, kilka dużych na rynku). Dla udziału wartościowego nie liczymy przedziału ufności — zależy od kilku największych transakcji.'],
    ['sumuj-nie-usredniaj', 'proba', 'Sumuj, nie uśredniaj', 'Łącząc okresy lub segmenty, sumuj liczniki i mianowniki, a potem dziel. Średnia z 2% (przy 50 transakcjach) i 6% (przy 5 000) to nie 4%, tylko ok. 5,96%.'],
    ['agregacja', 'proba', 'Agregacja', 'Łączenie składników (np. produktów) w jeden wynik.'],
    ['wazenie', 'proba', 'Ważenie wolumenem a liczbą kontroli', 'Wolumenem — każdy produkt proporcjonalnie do liczby rozmów (opisuje jakość wszystkich rozmów). Liczbą kontroli — suma punktów / liczba kontroli; zmienia się przy zmianie rozdziału kontroli, nawet bez zmiany jakości.'],
    ['simpson', 'proba', 'Paradoks Simpsona', 'Wynik łączny może się poprawić, choć każdy składnik się pogorszył — jeśli zmieniły się proporcje składników.'],
    ['ukryty-problem', 'proba', 'Problem ukryty w wyniku łącznym', 'Składnik jest pewnie poniżej progu, a wynik łączny pozostaje zielony.'],
    ['slepota', 'proba', 'Ślepota wyniku łącznego', 'Mały składnik może spaść do czerwonego, a całość pozostanie zielona, bo jego waga jest za mała.'],
    ['regula-laczenia', 'proba', 'Reguła łączenia statusów', '„Najgorszy”: gorszy z wyniku łącznego i najgorszego składnika. „Łagodna”: składnik pewnie czerwony daje całości co najmniej bursztyn.'],

    // Wady
    ['dyskretyzacja', 'wady', 'Dyskretyzacja', 'Zamiana liczby na 3 kolory gubi informację (93 i 99 to ten sam zielony).'],
    ['skala-porzadkowa', 'wady', 'Skala porządkowa', 'Kolory mają kolejność, ale nie wartości liczbowe — nie wolno ich uśredniać.'],
    ['falszywy-alarm', 'wady', 'Fałszywy alarm', 'Czerwony bez prawdziwego problemu, wywołany szumem.'],
    ['wielokrotne-porownania', 'wady', 'Wielokrotne porównania', 'Przy wielu wskaźnikach któryś będzie czerwony przez przypadek: przy 20 wskaźnikach i 2,3% szans na każdy — średnio 0,5 przypadkowego czerwonego na raport.'],
    ['efekt-arbuza', 'wady', 'Efekt arbuza', 'Raport zielony na zewnątrz, w środku czerwony — problem ukryty przez łagodne progi lub agregację.'],
    ['goodhart', 'wady', 'Prawo Goodharta', 'Gdy miara staje się celem, przestaje być dobrą miarą: poprawia się wskaźnik albo progi zamiast rzeczywistości.'],
    ['wskaznik-opozniony', 'wady', 'Wskaźnik opóźniony', 'Opisuje przeszłość, np. rezygnacja po 15 miesiącach dotyczy kart wydanych ponad rok temu.'],
    ['wskaznik-wyprzedzajacy', 'wady', 'Wskaźnik wyprzedzający', 'Sygnalizuje zmianę wcześniej, np. rezygnacja po 3 miesiącach.'],
    ['kohorta', 'wady', 'Kohorta', 'Grupa klientów lub kart z tego samego okresu, np. wydanych w danym kwartale.'],
  ].map(([id, group, term, def]) => ({ id, group, term, def }));

  // Kod diagnozy (js/rag.js, js/controls.js) → hasło w słowniku.
  const CODE_TO_TERM = {
    'zawsze-zielony': 'zawsze-zielony',
    'zielony-blisko': 'zawsze-zielony',
    'zawsze-czerwony': 'chronicznie-czerwony',
    'chronicznie-czerwony': 'chronicznie-czerwony',
    'poprawa-w-czerwonym': 'poprawa-w-czerwonym',
    'pogorszenie-w-zielonym': 'pogorszenie-w-zielonym',
    'brak-bursztynu': 'brak-bursztynu',
    'waski-bursztyn': 'waski-bursztyn',
    migotanie: 'migotanie',
    dryf: 'dryf',
    sezonowosc: 'status-sezon',
    'przeoczone-anomalie': 'przeoczona-anomalia',
    rozklad: 'rozklad-docelowy',
    'dlugi-bursztyn': 'dlugi-bursztyn',
    'zmiana-progow': 'zmiana-progow',
    'malo-danych': 'okno-analizy',
    ok: 'kalibracja',
    'ukryty-problem': 'ukryty-problem',
    'slepy-wynik': 'slepota',
    'mala-proba': 'minimalna-proba',
    'mala-baza': 'blad-z-bazy',
    'kolor-z-proby': 'kolor-z-losowania',
    wazenie: 'wazenie',
  };

  const byId = new Map(TERMS.map((t) => [t.id, t]));
  const get = (id) => byId.get(id) || null;
  const forCode = (code) => get(CODE_TO_TERM[code]);

  return { GROUPS, TERMS, CODE_TO_TERM, get, forCode };
});
