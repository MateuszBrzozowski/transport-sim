# Kierowcy

W kodzie:
- `src/sim/hos.ts`: czas pracy;
- `src/sim/drivers.ts`: prawo jazdy, pensje, diety, kandydaci;
- `src/sim/job.ts`: `buildPhases` z przerwami, `hosAt`, `atBaseAt`;
- `src/ui/Drivers.tsx`: interfejs.

## Ustalenia (2026-12-06)

- **Kierowca jest przypisany do pojazdu na stałe.** Pojazd bez kierowcy nie dostaje zleceń, nie wraca do bazy i nie jedzie po naczepę. Kierowcę zmienia się tylko wtedy, gdy pojazd stoi w bazie bez zadań. Dotyczy to obu pojazdów przy zamianie.
- **Prawo jazdy:** bus wymaga kat. B, solówka kat. C, ciągnik kat. C+E. Wyższa kategoria obejmuje niższe.
- **Na start po jednym kierowcy na pojazd** (8 osób z pasującą kategorią). Kolejnych zatrudnia się z rynku kandydatów.
- **Rynek kandydatów:** wynika z ziarna gry i czasu, tak jak giełda, więc nie jest zapisywany. Średnio ok. 3 nowe osoby na dobę, każda czeka 48 h, więc naraz jest ich kilka (kierowców brakuje). Kandydaci różnią się kategorią i oczekiwaniami płacowymi (±15% wokół średniej). Zwolnienie: pensja za rozpoczętą dobę, bez odprawy.

## Czas pracy (rozporządzenie 561/2006, w uproszczeniu)

Gra sama wstawia przerwy i odpoczynki do planu zadania, a terminy i spóźnienia liczą się już z nimi.
- Po 4,5 h jazdy jest przerwa 45 min (bez dzielenia na 15 + 30).
- Dzienna jazda trwa do 9 h, dwa razy w tygodniu do 10 h. Gra korzysta z 10 h, dopóki może.
- Odpoczynek dobowy trwa 11 h. Do 3 razy między odpoczynkami tygodniowymi można go skrócić do 9 h; skrócony gra stosuje tylko wtedy, gdy bez niego dzień pracy nie zmieściłby się w 24 h.
- Odpoczynek dobowy musi się zmieścić w 24 h od początku dnia pracy. Załadunek albo rozładunek, który by się nie zmieścił, czeka na odpoczynek (osobny etap).
  - Dzień pracy trwa więc najwyżej 15 h (przy skróconym odpoczynku) albo 13 h (przy pełnym), licząc od pierwszej jazdy albo pracy po odpoczynku dobowym. Wliczają się jazda, załadunki, rozładunki i wszystkie postoje krótsze niż 9 h. Ten limit często kończy dzień wcześniej niż limit jazdy, np. po 7 h jazdy i długim czekaniu na okno.
  - Gracz widzi go w panelu kierowcy („Dzień pracy: od …, odpoczynek dobowy najpóźniej od …”). Etap odpoczynku przed załadunkiem podaje ten powód, a w kolejce pojazdu przy „Nie zdąży na okno załadunku” widać, który odpoczynek blokuje.
- Tygodniowo (od poniedziałku 00:00) jazda trwa do 56 h, a w dwóch kolejnych tygodniach do 90 h. Po wyczerpaniu limitu kierowca odpoczywa do poniedziałku.
- Odpoczynek tygodniowy trwa 45 h i przypada najpóźniej po 6 dobach od poprzedniego. Na razie bez skróconego (24 h) i bez zakazu spędzania go w kabinie.
- Każdy postój (czekanie na okno załadunku, stanie w bazie, wolny pojazd) liczy się jako odpoczynek.
- Załadunek i rozładunek to „inna praca”: nie liczą się do jazdy, ale wydłużają dzień pracy.
- Planowanie jest zachłanne: kierowca jedzie, ile wolno. Gdy dłuższy odpoczynek wypada najwyżej godzinę po przerwie, robi go od razu zamiast przerwy.

**Busy bez tachografu** (07.12, zmienione 09.12). Bus do 3,5 t w transporcie krajowym nie musi mieć tachografu, ale kierowcę na etacie obowiązuje ustawa o czasie pracy kierowców i kodeks pracy. W grze kierowca busa (klasa `van`) ma własne zasady (`Hos.noTacho`, ustawiane przy przydziale do pojazdu; limity w `VAN_RULES` w `hos.ts`):
- po 6 h jazdy przerwa 30 min (ustawa liczy ją od czasu pracy, my od jazdy);
- w dniu pracy najwyżej 10 h jazdy;
- odpoczynek dobowy 11 h, bez skracania, musi się zmieścić w 24 h od początku dnia pracy, więc dzień pracy trwa do 13 h;
- w tygodniu (od poniedziałku) najwyżej 48 h jazdy, potem wolne do poniedziałku;
- **wolne raz w tygodniu: 35 h** (kodeks pracy, art. 133), najpóźniej po 6 dobach od poprzedniego; każdy postój od 35 h je zalicza; w starych zapisach termin liczy się od wczytania;
- liczniki liczą się dalej, więc po przesiadce na ciężarówkę (kat. C, tachograf) od razu obowiązują pełne zasady.
Dlaczego (09.12): wcześniej kierowca busa miał tylko 9 h odpoczynku nocnego i jeździł do 15 h dziennie. Bus robił ok. 4500 km tygodniowo, prawie dwa razy więcej niż zestaw, i 3 busy zarabiały tyle co zestaw. Żaden pracodawca nie pozwoli na to kierowcy na etacie.
Zastrzeżenie z prawdziwego świata: od 1.07.2026 busy 2,5–3,5 t w transporcie międzynarodowym muszą mieć tachograf i trzymać się 561/2006.

**Panel kierowcy, „Co dalej”** (07.12, `hosOutlook`). Prostym językiem, dla gracza bez znajomości przepisów:
- ile może jechać bez postoju i jaki postój potem;
- ile jazdy zostało w dniu pracy i w tygodniu (licznik tygodnia zeruje się w poniedziałek o 00:00);
- od kiedy najpóźniej ma wolne (odpoczynek tygodniowy 45 h) i do kiedy wtedy potrwa;
- gdy stoi: ile postoju brakuje do zaliczenia odpoczynku dobowego i tygodniowego.

Pod tym jest rozwijana „Zasady w skrócie”. Panel widać u kierowcy i w panelu pojazdu.

**Odpoczynek w bazie (2026-12-08).** Powrót do bazy ma przełącznik „odpocznij w bazie”, domyślnie włączony: po dojeździe kierowca
robi w bazie pełny odpoczynek dobowy (bus: sen 9 h, ciężarówka 9 albo 11 h), a następne zadanie zaczyna się dopiero po nim.
Wyłączenie przelicza dalszą kolejkę. Powrót zdjęty w trakcie odpoczynku zostawia pojazd w bazie. Każdy postój (czekanie,
odpoczynek, dosypianie) liczy się do odpoczynku, więc kierowca, który już stoi, dosypia tylko brakujący czas.

**Stan z czasu.** Przerwy w trakcie jazdy są zapisane w etapie (`rests`), więc pozycja pojazdu nadal jest funkcją czasu. Kierowca ma zapisany stan na pewną chwilę (`hos`). Na dowolny moment liczy go `hosAt(hos, zadania pojazdu, t)`, które bierze tylko to, co jest po zapisanej chwili, więc nic nie liczy się drugi raz. Stan zapisujemy po zakończeniu zadania i przed przycięciem kolejki.

## Pieniądze

Kwoty to szacunek, do strojenia. Źródła sprawdzone 2026-12-06:
- **Pensja** to koszt pracodawcy za dobę, naliczany o północy (od zatrudnienia proporcjonalnie). Liczymy go jako brutto × ok. 1,2 (składki pracodawcy) / 30,4:
  - kat. B: ok. 6,5 tys. zł brutto, czyli 255 zł/dobę;
  - kat. C: ok. 8,5 tys. zł brutto, czyli 335 zł/dobę;
  - C+E w kraju: ok. 9,5 tys. zł brutto, czyli 375 zł/dobę.
  Podstawa: ogłoszenia (bus 5,5–7,5 tys., kat. C 7,6–12 tys. brutto) i mediana wynagrodzenia.pl (7 750 zł brutto, połowa kierowców C+E zarabia 6 240–10 270 zł).
- **Diety:** za każdą noc poza bazą (pojazd poza bazą o północy) dieta krajowa 45 zł plus ryczałt za nocleg 67,50 zł (150% diety), razem 112,50 zł. Krótkie wyjazdy bez nocy (dieta za ponad 8 h podróży) na razie pominięte.
- W Finansach rodzaj „Kierowcy” obejmuje pensje i diety.

## Później

- Dzielona przerwa 15 + 30 min, skrócony odpoczynek tygodniowy, powrót kierowcy do domu co 3–4 tygodnie.
- Podwójna obsada, podmiana kierowcy w trasie.
- Doświadczenie i zmęczenie kierowcy, urlopy, choroby.
