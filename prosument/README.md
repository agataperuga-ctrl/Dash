# Prognoza rozliczenia rocznego prosumenta (Enea)

Wersja online (jeden plik): https://claude.ai/artifact/DagUgKFznYMdKN6BYxsecN — lokalnie: pobierz repozytorium i otwórz `prosument/index.html` w przeglądarce (podgląd pliku na GitHubie pokazuje tylko kod). Szacuje koszt energii za 12-miesięczny
okres rozliczeniowy oraz dopłatę/nadpłatę względem wpłat prognozowych. Dane zostają w przeglądarce
(„Kopiuj dane” / „Wklej dane” przenosi je na inne urządzenie).

## Dane do przepisania z eBOK Enea / faktur

1. **System rozliczeń**: net-metering (opusty, przyłączenie do 31.03.2022) lub net-billing (depozyt).
2. **Początek okresu rozliczeniowego** i **taryfa** (G11 lub dwustrefowa).
3. **Energia miesięcznie, kWh** — pobrana (1.8.x) i oddana (2.8.x), osobno dla stref:
   bieżący okres (dotychczasowe odczyty) oraz ten sam okres rok wcześniej (do prognozy brakujących miesięcy).
4. **Ceny netto z faktury**: energia czynna, opłata sieciowa zmienna (na strefę), jakościowa, OZE,
   kogeneracyjna; opłaty stałe miesięczne: handlowa, sieciowa stała, przejściowa, abonamentowa, mocowa; VAT.
5. **Net-metering**: współczynnik (0,8 do 10 kW / 0,7 powyżej), nadwyżka kWh z poprzedniego okresu
   i ilość bilansowania (na fakturze: pobrana przed i po bilansowaniu).
6. **Net-billing**: stan depozytu na początku okresu, kwoty zaliczone do depozytu w miesiącach
   (lub cena RCEm/RCE zł/MWh), sposób wyceny (RCEm ×1 / RCE godzinowa ×1,23).
7. **Suma wpłat prognozowych** za okres (brutto).

## Założenia modelu

- Bilans łączny za cały okres; strefy taryfy bilansowane osobno (net-metering).
- Net-metering: najpierw bilansowanie (pobrana i oddana maleją o tę samą ilość), potem opust.
  Energia czynna, sieciowa zmienna i jakościowa — od energii płatnej (ponad opust); OZE i kogeneracyjna —
  od całej pobranej po bilansowaniu (zgodnie z fakturą Enea); opłaty stałe zawsze.
- Net-billing: płatne pełne stawki za każdą kWh pobraną; depozyt pokrywa tylko energię czynną
  (brutto lub netto — ustawienie). Nadwyżka depozytu przechodzi dalej (ważna 12 mies., zwrot do 20%).
- Jedna cena na cały okres — zmiana taryfy w trakcie okresu nie jest modelowana.
- Brakujące miesiące = rok poprzedni × (1 + zmiana %).

Logika: `prosument/js/prosument.js`, testy: `tests/prosument.test.js` (`npm test`).
