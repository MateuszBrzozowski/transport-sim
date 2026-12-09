# Zlecenia i giełda

Ustalenia z 2026-12-06. W kodzie: `src/sim/market.ts` (giełda), `src/sim/contract.ts` (statusy, rezygnacja, spóźnienia), `src/sim/job.ts` (etapy i kolejka zadań pojazdu), `src/data/places.ts` + `towns.json` (miejscowości).

## Giełda (rynek)

- Zlecenia pojawiają się na giełdzie strumieniem, raz więcej, raz mniej. Natężenie zależy od pory dnia i dnia tygodnia: najwięcej w dni robocze rano i w południe, mało w nocy i w weekend. Do tego losowy szum.
- Każda oferta ma **czas życia na rynku** (od ok. 20 min do kilku godzin). Potem znika, bo „wziął ją ktoś inny”. Innych firm nie symulujemy. Oferta znika najpóźniej 30 min przed końcem okna załadunku.
- Oferty z lepszą stawką żyją krócej (szybciej „bierze je ktoś inny”).
- **Rynek liczy się z czasu, nie z ticków:** oferty z danego 5-minutowego odcinka czasu wynikają z ziarna gry i numeru odcinka. Po zamknięciu karty i powrocie giełda jest taka, jaka powinna być o tej godzinie. W zapisie trzymamy tylko ziarno i zlecenia wzięte przez gracza.
- Skala: ok. 6,5 tys. ofert na dobę w dzień roboczy (naraz ok. 1000–2400), w niedzielę ok. 450 naraz. To wciąż ułamek realnej giełdy; resztę rynku „mają” stali klienci (zob. kontrakty niżej).
- **Segmenty** (`SEGMENT_SHARE` w `market.ts`, towary w `cargo.ts`): drobne ładunki na busa (do 1 t, ok. ¼ ofert), ładunki na solówkę (1–8 t, ok. ¼) i pełne zestawy (ok. ½). Każdy segment ma własną pulę, a w nim specjalne zabudowy mają swoje wagi. Cel: flota jednego rodzaju (same busy, same firanki, same cysterny) ma z czego wybierać. Pomiar (wtorek 11:00–15:00, do 50 km od Łodzi): busy ok. 35–45 ofert, firanka 80–110, solówka plandeka 65–75, specjalne zabudowy ok. 7–30, laweta pojedyncze.
- Później, przy scenariuszu rozwoju firmy, giełdę można tymczasowo podbijać pod etap gracza (np. więcej ofert busowych na starcie).
- Węzły logistyczne (Stryków, Błonie, Łódź, Pruszków, Gliwice, Gdynia…) mają większą wagę niż wynikałoby z ludności (`HUB_FACTOR`).
- Generator nie faworyzuje okolic bazy: zleceń jest dużo i rotują, gracz sam wybiera, gdzie szuka.
- Zasięg zależy od segmentu: busy wożą głównie lokalnie i regionalnie, pełne zestawy częściej krajowo. Krótsze są też załadunki busów (15–30 min, zestawy 30–60 min).

## Miejsca i zasięg

- 216 miejscowości w Polsce powyżej 20 tys. mieszkańców (OpenStreetMap, jednorazowo zapisane w `towns.json`). Większe pojawiają się częściej (waga: ludność^0,7).
- Punkt załadunku i rozładunku to losowy punkt w obrębie miejscowości (promień zależny od jej wielkości), więc są kursy po jednym mieście.
- **Zasięg kursu** (widoczny przy zleceniu, mniej więcej po ⅓):
  - lokalny: do 30 km (w tym po mieście),
  - regionalny: 30–150 km,
  - krajowy: ponad 150 km.

## Terminy

- **Okno załadunku**: dzień i godziny, np. „07.12, 8:00–14:00”. Zwykle na dziś, jutro, czasem 2–3 dni naprzód; w godzinach 6–18.
- **Termin rozładunku**: „do 08.12, 12:00”, z zapasem na przejazd.
- Pojazd, który dojedzie przed oknem załadunku, **czeka** (etap „oczekiwanie”).

## Statusy

```
na giełdzie ─(biorę)─▶ przyjęte ─(przydzielam pojazd)─▶ zaplanowane ─▶ w realizacji ─▶ dostarczone
                          │                                                         (w terminie / spóźnione)
                          └─(rezygnuję)─▶ wraca na giełdę (za darmo) albo anulowane z karą
```

- **Przyjęte**: zlecenie gracza. Pojazd przydziela, kiedy chce.
- **Kolejka zadań pojazdu**: zlecenie można przydzielić pojazdowi, który jeszcze jedzie (przydział po jednym zleceniu). Dojazd do A liczy się od miejsca i czasu zakończenia jego ostatniego zadania.
- **Układanie kolejki** (panel pojazdu, `src/sim/queue.ts`): zadania, które się jeszcze nie zaczęły (zlecenia, powrót do bazy), przestawia się strzałkami. Od nowa liczą się tylko dojazdy (serwer tras), reszta etapów zostaje: okno załadunku, załadunek, trasa A→B, rozładunek. Przy każdym zadaniu widać start, załadunek, koniec i ostrzeżenie o spóźnieniu. Jazda po naczepę i trwające zadanie stoją. Później (etapy gry) ta funkcja może być odblokowywana; na razie jest dostępna od razu.
- **Wyjazd** (ustalenia 2026-12-06): przy przydziale gracz wybiera „od razu” albo „tak, żeby zdążyć” (domyślnie; wybór jest zapamiętywany). „Tak, żeby zdążyć”: pojazd stoi tam, gdzie skończył (w bazie albo po poprzednim zadaniu), i rusza tak, żeby być na załadunku 30 min przed oknem, z przerwami kierowcy w drodze. Postój przed wyjazdem jest odpoczynkiem kierowcy, a w bazie nie nalicza diet. Do wyjazdu zlecenie jest „zaplanowane”, więc da się je przestawiać w kolejce i zdejmować bez zatrzymywania pojazdu. Wybór pokazuje się tylko wtedy, gdy wyjazd od razu oznaczałby czekanie pod załadunkiem. Odpoczynki mogą wypaść inaczej, więc „na czas” czasem kończy kurs później niż „od razu”; plan pokazuje to przed wysłaniem.
- **Spóźnienie nie kasuje zlecenia.** Gdy minie okno załadunku, zlecenie jest „spóźnione”, ale dalej jest gracza i dalej da się je wykonać (spóźnione). Kara za spóźniony rozładunek: zob. „Pieniądze”.
- **Rezygnacja**:
  - za darmo do `max(przyjęcie + 15 min, początek okna załadunku − 2 h)`; zlecenie wraca na giełdę, jeśli jeszcze nie minął jego czas życia (to jest „oddanie pomyłki”),
  - później: z **dużą karą** (zob. „Pieniądze”), tak żeby się nie opłacało; zlecenie przepada,
  - niemożliwa po załadunku.
- **Cofnięcie przydziału** (bez rezygnacji) albo zdjęcie zadania z kolejki: zlecenie wraca do „przyjęte”. Dalsze zadania pojazdu zostają i układają się od nowa (dojazdy z serwera tras); gdyby się nie udało, ich zlecenia też wracają do „przyjęte” (z ostrzeżeniem). Pojazd w drodze do A zatrzymuje się tam, gdzie jest.

## Interfejs

- Dolny panel na mapie z zakładkami: **Giełda**, **Moje zlecenia**, **Flota**. Rozwijany (zwinięty / połowa / pełny ekran).
- Tabela giełdy: sortowanie po kolumnach, filtry (zabudowa, „pasuje do mojej floty”, zasięg, odległość A od bazy albo od najbliższego pojazdu, masa od–do, palety do; szybki wybór „pod pojazd” ustawia zabudowę, masę i palety wg ładowności typu pojazdu; „Wyczyść”). Pokazuje najwyżej 200 wierszy.
- Filtr terminu załadunku: dziś / jutro / pojutrze, opcjonalnie od–do godziny (np. „jutro od 06:00”). Pokazuje oferty, które da się załadować w tym czasie (okno załadunku zachodzi na przedział). „Do” przed „od” oznacza następny dzień (22:00–06:00).
- Trasa (07.12): przy „Załadunek” obok wyszukiwarki pojawia się pole „→ rozładunek”, a przy „Rozładunek” pole „← załadunek”. Wpisana miejscowość zawęża drugą stronę kursu, a do wyboru jest sama ta miejscowość albo +30, +50 lub +100 km w linii prostej. Przykład: Kutno → Łódź +30. Zawężenie obejmuje też sekcję „W pobliżu”.
- Filtr terminu rozładunku (07.12): ten sam wybór (dziś / jutro / pojutrze / za 3 dni, opcjonalnie od–do godziny). Rozładunek ma tylko termin, więc filtr pokazuje oferty, których termin („do …”) wypada w przedziale.
- Sortowanie z nagłówka tabeli (domyślnie po początku okna załadunku) obejmuje też sekcję „W pobliżu” pod belką. Do niej trafia do 100 ofert najbliższych wyszukanej miejscowości; po odległości sortuje kolumna „Od: …”.
- Wyszukiwanie miasta (bez polskich znaków, np. „lodz”): pasuje początek nazwy albo jej członu („kozle” → Kędzierzyn-Koźle), nie środek słowa (Kłodzko ≠ Łódź). Wybór: w A lub B / tylko załadunek / tylko rozładunek. Najpierw zlecenia z tą miejscowością, pod belką oferty z okolicy do 100 km (wg A, B albo bliższego z nich), od najbliższych.
- Miejscowości w wierszach giełdy są klikalne: wpisują się do wyszukiwarki (szybki podgląd ofert z okolic tamtej miejscowości). Kliknięcie w rozładunku (B) ustawia też „tylko załadunek (A)”: szukamy kolejnego kursu tam, gdzie pojazd skończy.
- **Koszyk** (ustalenia 2026-12-06): przycisk „+” przy ofercie (w tabeli i w szczegółach) odkłada ją do planowania. To funkcja programu, nic nie bierze z giełdy. Zakładka „Koszyk”: wybór pojazdu, kolejność (↑↓, „Ułóż wg załadunku”), szacunkowy plan dnia (pusty dojazd, czekanie na okno, godziny załadunku i rozładunku, spóźnienia, stawka, paliwo, wynik; podsumowanie: koniec planu, km puste / z ładunkiem, łączny wynik). Szacunek z linii prostej (`sim/chain.ts`), bez serwera tras. Czas jazdy liczy `estDriveMsFor`: 12 min narzutu plus 72 km/h po drodze (linia prosta × 1,2). Model dopasowano 07.12 do 18 tras OSRM, wychodzi średnio ok. 6% dłużej niż w rzeczywistości. Wcześniej było 90 km/h bez narzutu i koszyk nie pokazywał spóźnień, które potem wychodziły w kolejce. Zapas poniżej 45 min do końca okna lub terminu koszyk oznacza jako „na styk”. „Weź wszystkie” bierze oferty, które są jeszcze na giełdzie; wzięte znikają z koszyka. Koszyk jest w zapisie gry.
  - **„Weź i dodaj do kolejki”** (ustalenie późniejsze tego samego dnia, na prośbę użytkownika; zmienia wcześniejsze „bez przydziału całego koszyka jednym kliknięciem”). Przycisk bierze oferty z giełdy i dopisuje je na koniec kolejki wybranego pojazdu w kolejności z koszyka. Dołącza też zlecenia już wzięte, ale jeszcze bez pojazdu. Trasy liczy serwer, po kolei, więc wynik może się trochę różnić od szacunku. Wyjazd („od razu” / „tak, żeby zdążyć”) wybiera się w koszyku tak samo jak przy ręcznym przydziale. To ten sam zapamiętany wybór, a szacunek planu (`planChain(..., onTime)`) też go uwzględnia: pokazuje godzinę wyjazdu, a postój przed wyjazdem liczy jako odpoczynek kierowcy. Przycisk jest zablokowany, gdy pojazd nie ma kierowcy, gdy któreś zlecenie nie pasuje do zestawu albo gdy trwa przeliczanie. Gdy nie uda się wyznaczyć tras, zlecenia zostają „przyjęte” (z ostrzeżeniem) i przydziela się je ręcznie.
- Mapa nie pokazuje całej giełdy, tylko wybrane zlecenie, zlecenia gracza i flotę.
- Prawy panel: szczegóły zaznaczonego zlecenia lub pojazdu, branie zlecenia, przydział pojazdu, rezygnacja.
- **Przekierowanie** (ustalenia 2026-12-08): pojazd dojechał pod załadunek i czeka na okno (albo jedzie pod załadunek, albo wraca do bazy), a w kolejce jest zlecenie, które może zrobić od razu. Przycisk „⤒ teraz” na karcie zlecenia w kolejce: pojazd przerywa bieżące zadanie tam, gdzie jest (paliwo i czas pracy do tej chwili), robi wybrane zlecenie, a potem wraca do przerwanego (dojazd liczy się od nowa). Nie da się, gdy pojazd już ładuje albo wiezie ładunek, ani przy jeździe po naczepę (`canRedirect`, `redirectTail` w `queue.ts`). Po zmianie gracz sam sprawdza, czy zdąży na okno przerwanego zlecenia.

## Pieniądze (ustalenia 2026-12-06)

W kodzie: `src/sim/money.ts`. Kwoty orientacyjne, do przeliczenia później.

- **Saldo startowe 10 000 zł.** Ujemne saldo dozwolone (ostrzeżenie), bez bankructwa.
- **Stawka** jest w ofercie i zależy od ładunku, nie od pojazdu gracza:
  - **opłata za kurs + km × stawka** (km kursu A→B): ładunek „busowy” (do 1,2 t i 10 palet) 120 zł + 2,20 zł/km, „solówkowy” (do 8 t i 18 palet) 250 zł + 4,60 zł/km, pełny 450 zł + 6,20 zł/km (od 09.12, razem z kosztem „Drogi i serwis”, docs/rozwoj.md; 07.12: bus 120 + 1,90, solówka 300 + 4,50, zestaw 450 + 6, strojone modelem ekonomii, docs/rozwoj.md: bus na dolnej granicy rynku, solówka i zestaw na górnej, żeby większy pojazd zarabiał więcej niż bus; wcześniej bus 200 + 2,40, solówka 250 + 3,50, zestaw 400 + 5); cysterna, silos i laweta zawsze jako pełny. Krótkie kursy są droższe za km (np. zestaw 125 km ≈ 1200 zł), długie zbliżają się do 5–6 zł/km, co odpowiada orientacyjnym stawkom rynkowym w kraju (5–6,5 zł/km). Pierwsza wersja (sama stawka za km z minimum) dawała nierealnie niskie kwoty na krótkich trasach,
  - **wypełnienie auta** (od 09.12, `fillFactor`): ładunek solówkowy i pełny płaci od 80% stawki (mały ładunek w swojej klasie) do 110% (pełne auto: 8 t albo 18 palet w solówce, 24 t albo 33 palety w zestawie), liczone z masy albo palet, co większe. Wcześniej 9 t i 24 t kosztowały tyle samo. Bus bez skali (ma dopłatę za ponad 5 palet). Szczegóły oferty pokazują wypełnienie i mnożnik. Doładunki (kilka ładunków naraz, wycena od palety) świadomie odłożone: za trudne na początek gry,
  - przy krótkich kursach giełda pokazuje „za kurs” zamiast zł/km,
  - dopłata za zabudowę: chłodnia +20%, cysterna i silos +25%, laweta +40% (wg najtańszej dopuszczalnej zabudowy),
  - szum ±15%; lepsze stawki krócej wiszą na giełdzie.
- **Dojazd do A jest niepłatny.** Zapłata wpływa od razu po rozładunku.
- **Paliwo:** km × spalanie × 5 zł/l netto (do 09.12: 6,20 zł brutto, a reszta cen w grze jest netto), za każdą jazdę (dojazd, kurs, powrót, jazda po naczepę), naliczane na koniec zadania; przerwana jazda: za przejechaną część. Ciągnik: 25 l solo, 30 l z naczepą.
- **Drogi i serwis** (od 09.12, `roadPerKm` w `money.ts`): za każdy przejechany km, naliczane razem z paliwem. Serwis, opony i części: bus 0,20 zł/km, solówka 0,35, ciągnik 0,40 (+0,10 z naczepą). e-TOLL dla pojazdów powyżej 3,5 t: 0,20 zł na każdy km trasy (stawka ok. 0,4 zł/km, płatna mniej więcej połowa trasy). Bus nie płaci e-TOLL.
- **Koszty stałe** (leasing, ubezpieczenie) za dobę, naliczane o północy (pierwsza doba proporcjonalnie): bus 80 zł, solówka 200 zł, ciągnik 300 zł, naczepa 60 zł. Flota startowa: 1920 zł/dobę.
- **Kary:** rezygnacja po darmowym terminie 50% stawki (co najmniej 500 zł); spóźniony rozładunek 10% + 5% za każdą rozpoczętą godzinę, najwyżej 50%. Spóźniony załadunek sam w sobie bez kary.
- **Kierowcy:** pensje o północy i diety za noce poza bazą (`docs/kierowcy.md`).
- Myto (e-TOLL) na razie pominięte.
- **Interfejs:** saldo w górnym pasku; stawka i zł/km na giełdzie; przy przydziale szacowany wynik kursu (stawka − paliwo − drogi i serwis), w planie dokładny; zakładka **Finanse** (podsumowanie dnia, lista operacji).
- **Powrót w stronę bazy** (07.12): na giełdzie są kolumna „B od bazy” (rozładunek od bazy w linii prostej, z sortowaniem) i filtr „B do … km od bazy”. W koszyku kafelek „Koniec” pokazuje, ile od bazy kończy się plan.
- **Analityka w Finansach** (07.12): górny wiersz to saldo i koszty stałe na dobę. Pod nim przełącznik okresów: dni (14), tygodnie (12) albo miesiące (12).
  - Kafelki pokazują okres w toku i zmianę w %. Przy tygodniach i miesiącach porównanie jest z tyloma samymi pierwszymi dniami poprzedniego okresu, przy dniach z wczorajszym dniem. Kafelki to: przychody, koszty, wynik, dostarczone, spóźnione, średnio za zlecenie, zł/km kursu.
  - Trzy wykresy: przychody i koszty, wynik (ujemny na czerwono) oraz dostarczone zlecenia. Najechanie na okres pokazuje wszystkie wartości.
  - Rozwijana tabela okresów.
  - **Wynik** to przychody minus paliwo, drogi i serwis, leasing, ubezpieczenie, kierowcy i kary. Bez zakupu i sprzedaży floty, które mają osobną kolumnę.
  - W okresie w toku doliczamy koszty stałe narosłe od północy, bo księgują się dopiero o północy. Operacja o 00:00 należy do dnia poprzedniego.
  - Dane pochodzą z sum dziennych `daily` w zapisie gry (`sim/stats.ts`), bo księga operacji jest przycinana do 500 wpisów, a zamknięte zlecenia do 30. Starsze zapisy odtwarzają sumy z księgi (`version: 2`).
- **Sklep:** przy racie leasingu jest też jej równowartość na dobę (`monthlyPerDay`), bo raty naliczają się co dobę.

## Pomysły na później

- **Kontrakty**: umowy ze stałymi klientami na przewóz określonej ilości towaru (np. z punktu A do kilku punktów, przez jakiś okres). Gracz czyta warunki i decyduje, czy ma zasoby, żeby je obsłużyć. Wyjaśnia też, czemu w realu część przewozów nie trafia na giełdę: firmy mają swoich klientów. Kształt kontraktu do ustalenia.
