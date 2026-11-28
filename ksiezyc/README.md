# Faza Księżyca

Statyczna aplikacja (HTML + JS, bez zależności i bez budowania). Otwórz `ksiezyc/index.html` w przeglądarce.

## Co pokazuje

- **Faza w wybranej chwili** (domyślnie teraz, odświeżane co minutę): nazwa fazy, rysunek tarczy,
  oświetlona część (%), wiek Księżyca (dni od nowiu), czy przybywa czy ubywa, następna pełnia i nów.
- **Bieżąca lunacja** — pasek od nowiu do nowiu z zaznaczonymi kwadrami i wybraną chwilą.
- **Najbliższe fazy** — 8 kolejnych faz głównych z datą, godziną i odstępem czasu.
- **Kalendarz miesiąca** — tarcza dla każdego dnia, fazy główne z godziną; kliknięcie dnia go wybiera.
- Wybór półkuli (na południowej tarcza jest odwrócona). Czas lokalny przeglądarki.

## Siła pływowa — gdzie Księżyc przyciąga najmocniej

- **Mapa świata** z pływowym przyspieszeniem pionowym Księżyca i Słońca (w µGal, 1 µGal = 10⁻⁸ m/s²):
  punkt, nad którym Księżyc stoi w zenicie, punkt przeciwległy, punkt podsłoneczny i miejsce najsilniejszego
  pływu na Ziemi (z informacją, czy leży nad lądem, czy nad oceanem). Najechanie pokazuje wartość, kliknięcie wybiera miejsce.
- **Odległość Księżyca**, najbliższe perygeum, deklinacja i układ ze Słońcem (pływy syzygijne / kwadraturowe).
- **W wybranym miejscu** (lista miast lub własne współrzędne): przebieg pływu przez 2 doby, górowanie i dołowanie
  Księżyca, godziny najsilniejszego pływu.
- **Najsilniejszy pływ na Ziemi w ciągu miesiąca** — wykres nad kalendarzem z nowiem, pełnią i perygeum.
- **„Czy to zmienia pogodę?”** — skala zjawiska: księżycowy pływ atmosfery to setne części hPa, czyli
  kilkaset razy mniej niż zmiany ciśnienia przy przejściu niżu lub wyżu. Aplikacja pokazuje, gdzie siła pływowa
  jest największa, ale nie prognozuje pogody — nie ma potwierdzenia, że to możliwe.

Wzór: a = (GM·R/d³)·(3cos²θ − 1), gdzie θ to kąt od punktu podksiężycowego (podsłonecznego).
Położenie Księżyca: Meeus rozdz. 47 (główne wyrazy szeregów, ok. 0,01° i kilkadziesiąt km), Słońca: rozdz. 25,
czas gwiazdowy: rozdz. 12. Kontury lądów: Natural Earth 1:110m (domena publiczna) z pakietu `world-atlas` 2.0.2,
zapisane w `js/land.js`.

## Nazwy faz

Fazy główne: **nów, pierwsza kwadra, pełnia, ostatnia kwadra** — to chwile, nie okresy. Nazwę fazy głównej
dostaje cały dzień kalendarzowy (czasu lokalnego), w którym ta chwila wypada. Pozostałe dni:
przybywający sierp (po nowiu), przybywający garb (po I kwadrze), ubywający garb (po pełni),
ubywający sierp (po III kwadrze).

## Metoda (`js/moon.js`)

- Momenty faz głównych: J. Meeus, „Astronomical Algorithms”, rozdz. 49 — pełny szereg poprawek
  z poprawkami planetarnymi, przeliczenie z czasu dynamicznego na UT przez ΔT. Dokładność ok. 1 minuty;
  testy porównują wynik z przykładami Meeusa i z momentami zaćmień z lat 2017–2025.
- Oświetlenie tarczy: Meeus, rozdz. 48 (kąt fazowy), dokładność ok. 0,3 p.p.
- Zakres dat w polu: 1800–2200.

## Testy

`npm test` (w katalogu głównym repozytorium) — `tests/moon.test.js` i `tests/tides.test.js`.
