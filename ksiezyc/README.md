# Faza Księżyca

Statyczna aplikacja (HTML + JS, bez zależności i bez budowania). Otwórz `ksiezyc/index.html` w przeglądarce.

## Co pokazuje

- **Faza w wybranej chwili** (domyślnie teraz, odświeżane co minutę): nazwa fazy, rysunek tarczy,
  oświetlona część (%), wiek Księżyca (dni od nowiu), czy przybywa czy ubywa, następna pełnia i nów.
- **Bieżąca lunacja** — pasek od nowiu do nowiu z zaznaczonymi kwadrami i wybraną chwilą.
- **Najbliższe fazy** — 8 kolejnych faz głównych z datą, godziną i odstępem czasu.
- **Kalendarz miesiąca** — tarcza dla każdego dnia, fazy główne z godziną; kliknięcie dnia go wybiera.
- Wybór półkuli (na południowej tarcza jest odwrócona). Czas lokalny przeglądarki.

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

`npm test` (w katalogu głównym repozytorium) — `tests/moon.test.js`.
