# Wskaźniki kwartalne — dashboard z wykrywaniem anomalii

Statyczny dashboard (HTML + JS, bez zależności i bez budowania) prezentujący wyniki kwartalne
wskaźników oraz automatycznie wykryte anomalie.

Obok dashboardu działa **narzędzie do kalibracji progów RAG** (`rag.html`, link w nagłówku dashboardu) — zob. niżej.

Repozytorium zawiera też osobną aplikację do scalpingu — zob. [`scalping/README.md`](scalping/README.md).

## Uruchomienie

Otwórz `index.html` w przeglądarce. Domyślnie ładują się syntetyczne dane przykładowe
(8 wskaźników, 2021-Q1 – 2026-Q3) z celowo wstawionymi anomaliami.

## Co pokazuje

- **Kafelki** — wartość wskaźnika w wybranym kwartale, zmiana kw/kw i r/r (dla wskaźników w % w p.p.),
  wartość oczekiwana i odchylenie. Kolor zmiany zależy od kierunku wskaźnika (czy więcej znaczy lepiej).
- **Tabela anomalii** — wszystkie kwartały z anomalią lub do obserwacji; kliknięcie wiersza wybiera kwartał.
- **Wykresy** — przebieg każdego wskaźnika z wartością oczekiwaną, zakresem normy i zaznaczonymi anomaliami;
  podpowiedź po najechaniu (lub klawiszami ←/→), kliknięcie wybiera kwartał.
- **Dane źródłowe** — pełna tabela z oznaczonymi komórkami.
- Filtry: kwartał oraz czułość wykrywania (niska / standardowa / wysoka).

## Własne dane

Przycisk **Wczytaj CSV** (dane przetwarzane wyłącznie w przeglądarce). Format „długi”, jeden wiersz na wskaźnik i kwartał:

```
wskaznik;jednostka;kierunek;kwartal;wartosc
Przychody;mln PLN;wyżej;2024-Q1;120,5
```

- separator `;`, `,` lub tabulator; przecinek dziesiętny jest obsługiwany,
- wymagane kolumny: `wskaznik`, `kwartal`, `wartosc` (polskie znaki w nagłówkach dozwolone),
- `kierunek`: `wyżej` (więcej = lepiej), `niżej` (mniej = lepiej) lub puste,
- kwartał: `2024-Q1`, `2024 Q1`, `Q1 2024`, `I kw. 2024`; brakujące kwartały są dozwolone.

Wzór pliku: `data/wskazniki-przyklad.csv` lub przycisk **Pobierz wzór CSV**.

## Metoda wykrywania anomalii

Dla każdego wskaźnika osobno (`js/anomalies.js`):

1. **Sezonowość** — indeks sezonowy kwartału = mediana stosunku wartości do centrowanej średniej ruchomej 2×4
   (model multiplikatywny; addytywny, gdy szereg ma wartości ≤ 0).
2. **Wartość oczekiwana** — odporny trend Theila–Sena z 6 najbliższych kwartałów (bez badanego) na szeregu
   oczyszczonym z sezonowości. Ostatni kwartał oceniany jest wyłącznie na podstawie historii.
   W drugim przebiegu wykryte anomalie są wyłączane z dopasowania trendu, aby nie zaburzały oceny sąsiadów.
3. **Ocena** — zmodyfikowany z-score (Iglewicz–Hoaglin) reszt: `0,6745 · (r − mediana) / MAD`.
   Anomalia przy |z| ≥ 3,5 (standardowa czułość), „do obserwacji” przy |z| ≥ 2,5.

Wymagane minimum to 8 kwartałów na wskaźnik.

### Wskaźniki licznik / mianownik (np. transakcje poza rynkiem docelowym / wszystkie transakcje)

Zamiast (albo obok) kolumny `wartosc` podaj liczby — procent policzy się sam:
```
wskaznik;kierunek;kwartal;licznik;mianownik;jednostka_mianownika;licznik_wartosc;mianownik_wartosc
Sprzedaż poza rynkiem docelowym;niżej;2026-Q3;52;1240;transakcji;1,08;65,7
```
- **kafelek**: „52 z 1240 transakcji”, przedział ufności 95% (Wilsona), rozkład zmiany kw/kw na część z licznika
  i z bazy (wartość Shapleya — części sumują się do całej zmiany), oznaczenie dużej zmiany bazy (≥ 25%)
  i informacja, czy zmiana jest istotna (test dwóch odsetków), opcjonalnie udział wartościowy,
- **wykres**: przedziały ufności przy punktach i panel z liczbą obserwacji pod osią czasu,
- **anomalie**: odchylenie mieszczące się w błędzie z bazy (|z| < 1,96) obniża ocenę o poziom i jest oznaczone,
- **tabela danych**: odsetek z liczbami (licznik/mianownik),
- **kalibracja RAG**: pasek „Z bazą” (gorszy kolor tylko przy pewnym przekroczeniu progu), błąd z bazy, potrzebna
  baza (minimum p(1−p)/w², zalecana ×4, ocena na najmniejszym z ostatnich 4 kwartałów) i diagnozy „Za mała baza” /
  „Kolor w granicach błędu z bazy”.

Łącząc okresy lub segmenty, sumuj liczniki i mianowniki, a potem dziel — nie uśredniaj procentów.
Dla udziału wartościowego nie liczymy przedziału ufności (zależy od kilku największych transakcji).

## Kalibracja progów RAG (`rag.html`)

Narzędzie nakłada obecne progi czerwony / bursztynowy / zielony na historię każdego wskaźnika i sprawdza,
czy wynikające z nich statusy niosą informację. Dane wczytuje się tak samo jak w dashboardzie; progi:

- w osobnym pliku (**Wczytaj progi CSV**), wzór: `data/progi-rag-przyklad.csv`
  (kolumny ścieżki są opcjonalne)
  ```
  wskaznik;kierunek;prog_zielony;prog_czerwony;od_kwartalu;progi_sezonowe;cel;termin_celu;start_sciezki;tolerancja_sigma
  NPS;wyżej;43;42;;;;;;
  Nowi klienci;wyżej;2400;2200;2021-Q1;;;;;
  Nowi klienci;wyżej;2600;2400;2024-Q1;;;;;
  Rezygnacja kart 15M;niżej;15;25;;;15;2027-Q4;2024-Q3;1
  ```
- albo w kolumnach `prog_zielony` / `prog_czerwony` pliku z danymi (jeśli zmieniały się w czasie, użyte są najnowsze),
- albo wpisane wprost w tabeli; każda zmiana przelicza wynik od razu. **Pobierz progi CSV** zapisuje bieżący stan.

Reguła: dla „więcej = lepiej” zielony, gdy `wartość ≥ próg zielony`, czerwony, gdy `wartość < próg czerwony`;
dla „mniej = lepiej” odwrotnie (`≤` / `>`). Pomiędzy progami jest strefa bursztynowa.

Wykrywane problemy (`js/rag.js`, stałe w `RULES`):

| Diagnoza | Kryterium |
|---|---|
| Zawsze zielony | brak kwartałów poza zielonym, typowa wartość ≥ 3σ od progu (bliżej to tylko informacja) |
| Zawsze / chronicznie czerwony | czerwony w ≥ 50% kwartałów |
| Strefa bursztynowa nie działa / węższa niż szum | przeskoki zielony↔czerwony z pominięciem bursztynu lub szerokość < 1σ (problem < 0,5σ); wejście w czerwony w kwartale-anomalii się nie liczy |
| Migotanie | zmiana statusu w ≥ 35% kolejnych kwartałów (problem ≥ 50%, min. 5 zmian) i ≥ 80% tego, co dałyby statusy losowane niezależnie |
| Progi nie nadążają za trendem | udział „poza zielonym” w pierwszych vs ostatnich 8 kwartałach okna, dokładny test Fishera p < 0,05 |
| Status zależy od pory roku | najgorszy kwartał roku vs pozostałe, test Fishera p < 0,0125 (Bonferroni), min. 3 lata danych dla każdego kwartału |
| Poprawa w czerwonym / pogorszenie w zielonym | kolor stoi, a wskaźnik ma trend istotny w teście Manna–Kendalla (p < 0,05, szereg oczyszczony z sezonowości), który w ostatnich 8 kw. zmienił wynik o ≥ 2σ; zastępuje „chronicznie czerwony” i podaje prognozę wyjścia z czerwonego / wejścia w zielony |
| Przeoczone anomalie | niekorzystna anomalia z modelu dashboardu przy zielonym statusie |
| Rozkład odbiega od docelowego | odległość całkowitej zmienności od rozkładu docelowego (domyślnie 70/20/10) ≥ 0,35 |

Prognozy liczone są z **bieżącego tempa** (Theil–Sen z ostatnich 8 kwartałów), a nie z prostej przez całe okno —
ta myliłaby się po zmianie reżimu (np. kilka lat płasko, potem poprawa). Tekst diagnozy podaje też tempo z ostatnich
4 kwartałów, żeby było widać, czy poprawa zwalnia.

σ to odporne odchylenie reszt modelu anomalii (bez kwartałów-anomalii), w jednostkach wskaźnika.
Ocena: dowolny problem → „źle skalibrowany”, uwaga → „do przeglądu”, inaczej → „dobrze skalibrowany”.

**Sugerowane progi** liczone są z kwartałów w wybranym oknie analizy (cała historia lub ostatnie 8/12/16 kw.):
metoda *szum* (domyślna, jak karta kontrolna: zielony do 1σ od mediany, czerwony dalej niż 2σ) lub
*kwantyle* (progi dające rozkład docelowy). Strefa bursztynowa ma zawsze co najmniej 1σ, także po zaokrągleniu.
Każda sugestia przechodzi ten sam test, a jej ocena jest pokazywana obok. Jeśli i ona wypada źle (np. przy trendzie
lub sezonowości), problemem są statyczne progi jako takie, a nie ich wartości.

Przy istotnym trendzie **sugestie luzujące próg czerwony są blokowane** — dopasowanie progów do historii
goniłoby wynik (np. przy rezygnacji spadającej z 45% do 29% „metoda szumu” ustawiłaby zielony przy ~45%).

### Reguły zmiany koloru, progi sezonowe i historia progów

- **Reguła zmiany koloru** (lista „Reguła zmiany koloru”; podgląd na historii jako pasek „Po regule”, ocena kalibracji
  pozostaje na surowych kolorach):
  - *potwierdzenie przez 2 kw.* — kolor zmienia się, gdy 2 kolejne kwartały są po tej samej stronie obecnego koloru;
    nowy kolor to ostrożniejszy z dwóch; kwartał-anomalia pogarsza kolor od razu,
  - *histereza 0,5σ* — pogorszenie od razu, poprawa dopiero gdy wynik jest o 0,5σ za progiem.
  Karta pokazuje liczbę zmian statusu przed i po regule oraz w ilu kwartałach gorszy kolor pojawił się później
  (lub wcale) i w ilu utrzymał się dłużej.
- **Progi sezonowe** (przełącznik w tabeli progów lub kolumna `progi_sezonowe` = `tak`): progi dotyczą poziomu bez
  sezonowości, w kwartale są mnożone przez indeks sezonowy (lub przesuwane o niego w modelu addytywnym).
- **Historia progów**: kilka wierszy wskaźnika w pliku progów z kolumną `od_kwartalu` (albo zmienne progi w kolumnach
  pliku danych). Pasek „Wtedy” i kropkowane linie pokazują kolory i progi obowiązujące w danym kwartale; diagnoza
  „Kolor zmieniony przez zmianę progów” wskazuje zmiany koloru w kwartale zmiany progów przy zmianie wyniku < σ.
- **Długi bursztyn**: co najmniej 3 kwartały bursztynu z rzędu.
- **Podgląd raportu** (ostatni kwartał): kolor po regule, kierunek, odległość od progu (w jednostkach i σ),
  postęp na ścieżce, osobna flaga anomalii i uwagi.

### Ścieżka dojścia do celu

Pod wykresem każdego wskaźnika: cel, termin i kwartał startu (domyślnie 8 kwartałów wstecz), tolerancja w σ.
Ścieżka biegnie liniowo od wartości w kwartale startu do celu w terminie (potem stała). Kwartał jest zielony, gdy wynik
jest na ścieżce lub lepszy, bursztynowy przy odchyleniu do tolerancji (domyślnie 1σ), czerwony przy większym.
Narzędzie pokazuje drugi pasek statusów („Ścieżka”), tempo potrzebne do celu vs bieżące, prognozowany wynik w terminie
i — jeśli celu nie uda się osiągnąć w terminie — kiedy zostałby osiągnięty przy obecnym tempie.
Ścieżka zapisuje się w pliku progów w kolumnach `cel`, `termin_celu`, `start_sciezki`, `tolerancja_sigma`.

Przykładowe progi są celowo różnie skalibrowane, żeby pokazać każdy typ problemu. Przy ~20 kwartałach historii
wnioski są orientacyjne, dlatego każda diagnoza podaje liczby, na których się opiera.

## Kontrole rozmów: RAG z uwzględnieniem próby (`kontrole.html`)

Dla wskaźnika złożonego z produktów, w którym każdy produkt ma inną liczbę kontroli (ocena punktowa 0–100, więcej = lepiej).

Format CSV (wzór: `data/kontrole-przyklad.csv`):
```
produkt;kwartal;srednia;liczba_kontroli;odchylenie;wolumen_rozmow
Kredyt gotówkowy;2025-Q4;85,9;120;11,3;8244
```
`odchylenie` (ocen pojedynczych rozmów) i `wolumen_rozmow` są opcjonalne. Można też wczytać surowy eksport
z jedną kontrolą na wiersz (`produkt;kwartal;wynik[;wolumen_rozmow]`) — średnie, n i odchylenia zostaną policzone.

Co liczy (`js/controls.js`):
- **błąd próby produktu**: SE = odchylenie / √n i przedział ufności (90 / 95 / 99%); bez kolumny `odchylenie`
  szacunek σ² ≈ mediana(n·(x − m)²) / 0,4549 z wahań między kwartałami (zawyżony, gdy jakość się zmieniała),
- **kolor bez próby** (sama średnia) i **z próbą** (górna granica przedziału: czerwony tylko przy pewnym spadku);
  „?” = spadek w granicach błędu próby,
- **wynik łączny** ważony wolumenem rozmów (jakość wszystkich rozmów) i ważony liczbą kontroli (suma punktów / kontrole),
- **reguły statusu w raporcie**: obecnie (kolor średniej ważonej kontrolami), łącznie z próbą, łagodna
  (produkt pewnie czerwony → co najmniej bursztyn), najgorszy produkt — z podglądem na historii,
- diagnozy: problem produktu ukryty w zielonym wyniku łącznym, wynik łączny „ślepy” na produkt (spadek produktu
  do progu czerwonego nie wyprowadza wyniku łącznego z zielonego), za mała próba (minimum n = (σ/w)²,
  zalecane (2σ/w)², w = szerokość bursztynu; mediana z ostatnich 4 kw.), kolor z losowania, wpływ ważenia;
  plus test kalibracji wyniku łącznego w czasie z `rag.html`.

## Widok zarządczy (`zarzad.html`)

Jedna strona dla przełożonych (druk / PDF A4 poziomo lub tekst do maila), z tych samych plików danych i progów:
- **wnioski** (3 zdania: poprawa, pogorszenie, decyzje) — szkic generowany z danych, do edycji,
- **licznik**: liczba wskaźników w każdym kolorze, anomalie, decyzje,
- **wyjątki** (czerwone, bursztynowe, niekorzystne anomalie, wyraźnie za ścieżką, zielone z istotnym pogorszeniem):
  wynik (z liczbami przy odsetkach), kolor, kierunek, cel/ścieżka, komentarz, właściciel, termin, decyzja,
- **zielone** zwinięte w jedną linię (z adnotacją, np. „baza −38%”),
- przypis: reguła koloru, zmiany progów w ostatnich 4 kw., wskaźniki bez oceny.

Kolory domyślnie z potwierdzeniem przez 2 kwartały (anomalia zmienia kolor od razu). Dla kwartału z przeszłości
dane są obcinane do tego kwartału. Komentarz startuje jako szkic w języku zarządczym („W granicach losowych wahań —
obserwujemy”, „Zmiana wynika głównie ze spadku liczby transakcji”…); komentarze, właściciele, terminy i decyzje
zapisują się w pamięci przeglądarki (`localStorage`) — tylko na tym komputerze i w tej przeglądarce.

## Słownik terminów (`slownik.html`)

89 pojęć (szum, szok, σ, histereza, błąd próby, paradoks Simpsona…) w 10 działach, z wyszukiwarką.
Treść jest w jednym miejscu (`js/glossary.js`). Tytuły diagnoz, część etykiet metryk i ikony „?” przy ustawieniach
w narzędziach prowadzą do odpowiedniego hasła (w nowej karcie) i pokazują definicję po najechaniu.
Test `tests/glossary.test.js` pilnuje, żeby każda diagnoza miała hasło.

## Testy

```
npm test
```
