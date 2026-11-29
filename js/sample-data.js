// Przykładowe dane demonstracyjne (syntetyczne) — w tym celowo wstawione anomalie.
window.SAMPLE_CSV = `
wskaznik;jednostka;kierunek;kwartal;wartosc;licznik;mianownik;jednostka_mianownika;licznik_wartosc;mianownik_wartosc
Przychody;mln PLN;wyżej;2021-Q1;109.8
Przychody;mln PLN;wyżej;2021-Q2;121.0
Przychody;mln PLN;wyżej;2021-Q3;123.8
Przychody;mln PLN;wyżej;2021-Q4;138.4
Przychody;mln PLN;wyżej;2022-Q1;116.4
Przychody;mln PLN;wyżej;2022-Q2;128.1
Przychody;mln PLN;wyżej;2022-Q3;136.7
Przychody;mln PLN;wyżej;2022-Q4;151.0
Przychody;mln PLN;wyżej;2023-Q1;130.1
Przychody;mln PLN;wyżej;2023-Q2;114.0
Przychody;mln PLN;wyżej;2023-Q3;144.8
Przychody;mln PLN;wyżej;2023-Q4;161.5
Przychody;mln PLN;wyżej;2024-Q1;132.5
Przychody;mln PLN;wyżej;2024-Q2;151.1
Przychody;mln PLN;wyżej;2024-Q3;156.0
Przychody;mln PLN;wyżej;2024-Q4;174.6
Przychody;mln PLN;wyżej;2025-Q1;142.3
Przychody;mln PLN;wyżej;2025-Q2;154.1
Przychody;mln PLN;wyżej;2025-Q3;163.0
Przychody;mln PLN;wyżej;2025-Q4;184.1
Przychody;mln PLN;wyżej;2026-Q1;159.2
Przychody;mln PLN;wyżej;2026-Q2;171.5
Przychody;mln PLN;wyżej;2026-Q3;180.2
Marża EBITDA;%;wyżej;2021-Q1;17.4
Marża EBITDA;%;wyżej;2021-Q2;18.1
Marża EBITDA;%;wyżej;2021-Q3;18.4
Marża EBITDA;%;wyżej;2021-Q4;18.0
Marża EBITDA;%;wyżej;2022-Q1;18.4
Marża EBITDA;%;wyżej;2022-Q2;18.4
Marża EBITDA;%;wyżej;2022-Q3;18.8
Marża EBITDA;%;wyżej;2022-Q4;18.2
Marża EBITDA;%;wyżej;2023-Q1;17.7
Marża EBITDA;%;wyżej;2023-Q2;18.2
Marża EBITDA;%;wyżej;2023-Q3;18.5
Marża EBITDA;%;wyżej;2023-Q4;18.8
Marża EBITDA;%;wyżej;2024-Q1;18.2
Marża EBITDA;%;wyżej;2024-Q2;18.3
Marża EBITDA;%;wyżej;2024-Q3;18.3
Marża EBITDA;%;wyżej;2024-Q4;18.5
Marża EBITDA;%;wyżej;2025-Q1;24.8
Marża EBITDA;%;wyżej;2025-Q2;18.3
Marża EBITDA;%;wyżej;2025-Q3;18.9
Marża EBITDA;%;wyżej;2025-Q4;19.0
Marża EBITDA;%;wyżej;2026-Q1;17.8
Marża EBITDA;%;wyżej;2026-Q2;18.8
Marża EBITDA;%;wyżej;2026-Q3;19.5
Nowi klienci;szt.;wyżej;2021-Q1;2526
Nowi klienci;szt.;wyżej;2021-Q2;2333
Nowi klienci;szt.;wyżej;2021-Q3;2205
Nowi klienci;szt.;wyżej;2021-Q4;2451
Nowi klienci;szt.;wyżej;2022-Q1;2862
Nowi klienci;szt.;wyżej;2022-Q2;2467
Nowi klienci;szt.;wyżej;2022-Q3;2219
Nowi klienci;szt.;wyżej;2022-Q4;2702
Nowi klienci;szt.;wyżej;2023-Q1;3018
Nowi klienci;szt.;wyżej;2023-Q2;2667
Nowi klienci;szt.;wyżej;2023-Q3;2541
Nowi klienci;szt.;wyżej;2023-Q4;2796
Nowi klienci;szt.;wyżej;2024-Q1;3115
Nowi klienci;szt.;wyżej;2024-Q2;2615
Nowi klienci;szt.;wyżej;2024-Q3;2602
Nowi klienci;szt.;wyżej;2024-Q4;2849
Nowi klienci;szt.;wyżej;2025-Q1;3213
Nowi klienci;szt.;wyżej;2025-Q2;2746
Nowi klienci;szt.;wyżej;2025-Q3;2603
Nowi klienci;szt.;wyżej;2025-Q4;2996
Nowi klienci;szt.;wyżej;2026-Q1;3549
Nowi klienci;szt.;wyżej;2026-Q2;2813
Nowi klienci;szt.;wyżej;2026-Q3;1829
Koszt pozyskania klienta (CAC);PLN;niżej;2021-Q1;312
Koszt pozyskania klienta (CAC);PLN;niżej;2021-Q2;323
Koszt pozyskania klienta (CAC);PLN;niżej;2021-Q3;318
Koszt pozyskania klienta (CAC);PLN;niżej;2021-Q4;301
Koszt pozyskania klienta (CAC);PLN;niżej;2022-Q1;298
Koszt pozyskania klienta (CAC);PLN;niżej;2022-Q2;322
Koszt pozyskania klienta (CAC);PLN;niżej;2022-Q3;315
Koszt pozyskania klienta (CAC);PLN;niżej;2022-Q4;314
Koszt pozyskania klienta (CAC);PLN;niżej;2023-Q1;333
Koszt pozyskania klienta (CAC);PLN;niżej;2023-Q2;336
Koszt pozyskania klienta (CAC);PLN;niżej;2023-Q3;330
Koszt pozyskania klienta (CAC);PLN;niżej;2023-Q4;333
Koszt pozyskania klienta (CAC);PLN;niżej;2024-Q1;337
Koszt pozyskania klienta (CAC);PLN;niżej;2024-Q2;349
Koszt pozyskania klienta (CAC);PLN;niżej;2024-Q3;466
Koszt pozyskania klienta (CAC);PLN;niżej;2024-Q4;344
Koszt pozyskania klienta (CAC);PLN;niżej;2025-Q1;346
Koszt pozyskania klienta (CAC);PLN;niżej;2025-Q2;330
Koszt pozyskania klienta (CAC);PLN;niżej;2025-Q3;356
Koszt pozyskania klienta (CAC);PLN;niżej;2025-Q4;356
Koszt pozyskania klienta (CAC);PLN;niżej;2026-Q1;354
Koszt pozyskania klienta (CAC);PLN;niżej;2026-Q2;334
Koszt pozyskania klienta (CAC);PLN;niżej;2026-Q3;348
NPS;pkt;wyżej;2021-Q1;42
NPS;pkt;wyżej;2021-Q2;39
NPS;pkt;wyżej;2021-Q3;41
NPS;pkt;wyżej;2021-Q4;43
NPS;pkt;wyżej;2022-Q1;40
NPS;pkt;wyżej;2022-Q2;44
NPS;pkt;wyżej;2022-Q3;42
NPS;pkt;wyżej;2022-Q4;28
NPS;pkt;wyżej;2023-Q1;42
NPS;pkt;wyżej;2023-Q2;43
NPS;pkt;wyżej;2023-Q3;42
NPS;pkt;wyżej;2023-Q4;44
NPS;pkt;wyżej;2024-Q1;42
NPS;pkt;wyżej;2024-Q2;42
NPS;pkt;wyżej;2024-Q3;44
NPS;pkt;wyżej;2024-Q4;43
NPS;pkt;wyżej;2025-Q1;42
NPS;pkt;wyżej;2025-Q2;44
NPS;pkt;wyżej;2025-Q3;45
NPS;pkt;wyżej;2025-Q4;43
NPS;pkt;wyżej;2026-Q1;42
NPS;pkt;wyżej;2026-Q2;43
NPS;pkt;wyżej;2026-Q3;44
Rotacja pracowników;%;niżej;2021-Q1;3.50
Rotacja pracowników;%;niżej;2021-Q2;3.42
Rotacja pracowników;%;niżej;2021-Q3;3.37
Rotacja pracowników;%;niżej;2021-Q4;3.35
Rotacja pracowników;%;niżej;2022-Q1;3.35
Rotacja pracowników;%;niżej;2022-Q2;3.16
Rotacja pracowników;%;niżej;2022-Q3;3.48
Rotacja pracowników;%;niżej;2022-Q4;3.28
Rotacja pracowników;%;niżej;2023-Q1;3.51
Rotacja pracowników;%;niżej;2023-Q2;3.21
Rotacja pracowników;%;niżej;2023-Q3;3.38
Rotacja pracowników;%;niżej;2023-Q4;3.14
Rotacja pracowników;%;niżej;2024-Q1;3.43
Rotacja pracowników;%;niżej;2024-Q2;3.11
Rotacja pracowników;%;niżej;2024-Q3;3.34
Rotacja pracowników;%;niżej;2024-Q4;3.13
Rotacja pracowników;%;niżej;2025-Q1;3.32
Rotacja pracowników;%;niżej;2025-Q2;3.15
Rotacja pracowników;%;niżej;2025-Q3;3.31
Rotacja pracowników;%;niżej;2025-Q4;3.21
Rotacja pracowników;%;niżej;2026-Q1;4.12
Rotacja pracowników;%;niżej;2026-Q2;2.99
Rotacja pracowników;%;niżej;2026-Q3;3.17
Rezygnacja kart 15M;%;niżej;2021-Q1;43.8
Rezygnacja kart 15M;%;niżej;2021-Q2;44.6
Rezygnacja kart 15M;%;niżej;2021-Q3;44.1
Rezygnacja kart 15M;%;niżej;2021-Q4;45.2
Rezygnacja kart 15M;%;niżej;2022-Q1;44.3
Rezygnacja kart 15M;%;niżej;2022-Q2;43.5
Rezygnacja kart 15M;%;niżej;2022-Q3;44.9
Rezygnacja kart 15M;%;niżej;2022-Q4;45.6
Rezygnacja kart 15M;%;niżej;2023-Q1;44.0
Rezygnacja kart 15M;%;niżej;2023-Q2;44.8
Rezygnacja kart 15M;%;niżej;2023-Q3;45.3
Rezygnacja kart 15M;%;niżej;2023-Q4;44.4
Rezygnacja kart 15M;%;niżej;2024-Q1;45.1
Rezygnacja kart 15M;%;niżej;2024-Q2;44.7
Rezygnacja kart 15M;%;niżej;2024-Q3;45.0
Rezygnacja kart 15M;%;niżej;2024-Q4;42.6
Rezygnacja kart 15M;%;niżej;2025-Q1;40.1
Rezygnacja kart 15M;%;niżej;2025-Q2;38.0
Rezygnacja kart 15M;%;niżej;2025-Q3;35.6
Rezygnacja kart 15M;%;niżej;2025-Q4;33.8
Rezygnacja kart 15M;%;niżej;2026-Q1;32.0
Rezygnacja kart 15M;%;niżej;2026-Q2;30.4
Rezygnacja kart 15M;%;niżej;2026-Q3;29.0
Sprzedaż poza rynkiem docelowym;%;niżej;2021-Q1;;16;454;transakcji;0.45;21.6
Sprzedaż poza rynkiem docelowym;%;niżej;2021-Q2;;43;1606;transakcji;1.13;80.2
Sprzedaż poza rynkiem docelowym;%;niżej;2021-Q3;;53;1449;transakcji;1.07;71.9
Sprzedaż poza rynkiem docelowym;%;niżej;2021-Q4;;59;1612;transakcji;1.76;77.5
Sprzedaż poza rynkiem docelowym;%;niżej;2022-Q1;;22;542;transakcji;0.46;29.4
Sprzedaż poza rynkiem docelowym;%;niżej;2022-Q2;;61;1634;transakcji;1.81;84.0
Sprzedaż poza rynkiem docelowym;%;niżej;2022-Q3;;55;1734;transakcji;1.58;81.0
Sprzedaż poza rynkiem docelowym;%;niżej;2022-Q4;;52;1729;transakcji;1.07;82.6
Sprzedaż poza rynkiem docelowym;%;niżej;2023-Q1;;26;543;transakcji;0.53;29.2
Sprzedaż poza rynkiem docelowym;%;niżej;2023-Q2;;59;1854;transakcji;1.55;100.9
Sprzedaż poza rynkiem docelowym;%;niżej;2023-Q3;;59;1733;transakcji;1.24;80.8
Sprzedaż poza rynkiem docelowym;%;niżej;2023-Q4;;78;1926;transakcji;2.01;98.6
Sprzedaż poza rynkiem docelowym;%;niżej;2024-Q1;;35;652;transakcji;1.04;34.0
Sprzedaż poza rynkiem docelowym;%;niżej;2024-Q2;;70;1934;transakcji;1.96;102.2
Sprzedaż poza rynkiem docelowym;%;niżej;2024-Q3;;67;1857;transakcji;1.6;97.6
Sprzedaż poza rynkiem docelowym;%;niżej;2024-Q4;;71;1869;transakcji;1.7;88.9
Sprzedaż poza rynkiem docelowym;%;niżej;2025-Q1;;17;689;transakcji;0.39;32.9
Sprzedaż poza rynkiem docelowym;%;niżej;2025-Q2;;81;2132;transakcji;1.62;106.3
Sprzedaż poza rynkiem docelowym;%;niżej;2025-Q3;;81;2172;transakcji;1.84;110.0
Sprzedaż poza rynkiem docelowym;%;niżej;2025-Q4;;67;2019;transakcji;1.46;91.6
Sprzedaż poza rynkiem docelowym;%;niżej;2026-Q1;;26;648;transakcji;0.54;33.3
Sprzedaż poza rynkiem docelowym;%;niżej;2026-Q2;;62;2000;transakcji;1.63;108.0
Sprzedaż poza rynkiem docelowym;%;niżej;2026-Q3;;52;1240;transakcji;1.08;65.7
`;

// Przykładowe progi RAG — celowo różnie skalibrowane, żeby pokazać typowe problemy.
window.SAMPLE_RAG_CSV = `
wskaznik;kierunek;prog_zielony;prog_czerwony;od_kwartalu;progi_sezonowe;cel;termin_celu;start_sciezki
Przychody;wyżej;150;130;;;;;
Marża EBITDA;wyżej;17.9;17.5;;;;;
Nowi klienci;wyżej;2400;2200;2021-Q1;;;;
Nowi klienci;wyżej;2600;2400;2024-Q1;;;;
Koszt pozyskania klienta (CAC);niżej;480;550;;;;;
NPS;wyżej;43;42;;;;;
Rotacja pracowników;niżej;3.0;3.2;;;;;
Rezygnacja kart 15M;niżej;15;25;;;15;2027-Q4;2024-Q3
Sprzedaż poza rynkiem docelowym;niżej;4;5;;;;;
`;
