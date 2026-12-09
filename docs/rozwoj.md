# Rozwój firmy (etapy gry)

Ustalenia z użytkownikiem z 2026-12-07. Kod: `src/sim/company.ts` (bank, giełda), `src/sim/ads.ts` (ogłoszenia),
`src/data/fleet.ts` (scenariusze), `src/ui/Company.tsx` (panel banku, zamknięta giełda).

## Etap 1: mała firma

Właściwa gra zaczyna się od scenariusza **„Mała firma od zera”** (domyślny w oknie nowej gry):
- wybór bazy jak dotąd;
- **brak pojazdów i kierowców**, **60 tys. zł** gotówki;
- pojazdy kupuje gracz w Sklepie, sam decyduje, ile i czego, żeby się nie zadłużyć;
- bank daje leasing **tylko na busy (kat. B)**;
- od startu czeka **6 kandydatów kat. B** (przez 72 h), potem rynek kierowców jak zwykle, z przewagą kat. B;
- **giełda jest zamknięta**, kursy bierze się z **Ogłoszeń**.

Scenariusze „Test: …” (pełna flota, bus) zostają do sprawdzania mechanik: 10 mln zł, pełny leasing, giełda od startu.

## Prawo jazdy

Kategorie w pakiecie: C+E to też C i B, C to też B (w praktyce C wymaga B, a C+E wymaga C).
Kierowca ma jedną, najwyższą kategorię (`license`); UI pokazuje wszystkie („kat. B, C, C+E”).

## Czas gry i krzywa postępu

Ustalenia z 2026-12-07, po 14 dniach grania na dwóch busach (przyspieszenie 600x): wyniki realne
(ok. 6,7 i 9,7 tys. zł na tydzień, ok. 30 tys. zł na miesiąc), ale **brak postępu nudzi**: dwa busy przez dwa tygodnie,
limit banku nie pozwalał dokupić nic.

- **Docelowo czas 1:1**, przyspieszanie tylko do testów. Przyspieszenie nie leczy nudy (brak nowych celów), tylko ją przyspiesza.
- Skoro 1:1, cały postęp liczymy w **prawdziwych dniach**. Na początku szybko (prawie codziennie coś nowego), potem coraz wolniej.
- Rozwój ma dawać też **narzędzia do skali** (stali klienci / kontrakty, później dyspozytor), bo przy kilkunastu pojazdach ręczne układanie kursów z ogłoszeń przestaje bawić.

Krzywa docelowa (do strojenia):

| Kiedy (prawdziwy czas) | Co gracz ma |
|---|---|
| Dzień 1 | 1–2 busy |
| Dzień 2–4 | 3–5 busów (limit banku rośnie z obrotem) |
| Tydzień 1 | Giełda, 5–8 busów |
| Tydzień 2 | Pierwsza solówka |
| Tydzień 3–5 | Kilka solówek albo duża flota busów, do wyboru |
| Miesiąc 2 | Pierwszy ciągnik z naczepą |
| Miesiąc 3+ | Ciągniki, druga baza (oddział), zagranica |

Pomysły użytkownika, na później: miejsca na placu w bazie (bus 1, solówka 2, zestaw 4) jako koszt i utrzymanie,
a nie blokada na start (blokadę daje już bank); druga baza w innym regionie; giełdy kolejnych krajów (abonament za kraj).

## Bank (leasing)

Poziom liczony z historii firmy; bank nie odbiera przyznanego poziomu (`bankReached` w zapisie).
Wymagania dla kolejnego poziomu widać w Sklepie (pasek „Bank”).

**Limit rośnie z obrotem** (od 2026-12-07): 300 tys. zł na start (dwa busy) + **10 zł za każdą złotówkę przychodu ze zleceń
od założenia firmy**, najwyżej do pułapu poziomu (`leaseLimit`). Panel banku pokazuje, ile przychodu brakuje do kolejnego
busa / solówki / zestawu (`revenueToFit`), więc postęp widać codziennie. Scenariusze testowe mają od razu pułap.

| Poziom | Leasing na | Pułap limitu | Wymagania |
|---|---|---|---|
| 1 „Nowa firma” | busy (kat. B) | 750 tys. zł (ok. 7 busów) | od startu |
| 2 „Firma z historią” | + solówki (kat. C) | 2,5 mln zł | 10 dni firmy, 80 dostarczonych zleceń, 40 tys. zł przychodu z 30 dni, saldo ≥ 0 |
| 3 „Stały klient banku” | + ciągniki i naczepy (C+E) | 8 mln zł | 30 dni, 250 zleceń, 150 tys. zł z 30 dni, saldo ≥ 0 |

Rachunek dla gracza jak użytkownik (ok. 60% modelu, po nowych stawkach ok. 0,85 tys. zł przychodu na bus dziennie):
3. bus już 1. dnia, 4. ok. 5. dnia, 5. ok. 8. dnia, 7. ok. 13. dnia; poziom 2 ok. 12. dnia, pierwsza solówka
(342 tys. zł do sfinansowania) ok. 18. dnia. Gdyby szło za wolno: podnieść `LIMIT_PER_REVENUE`.

- Zakup za gotówkę jest zawsze dozwolony (na ciężarówkę i tak na początku nie starczy).
- Limit liczy wszystkie leasingi (z pojazdami w dostawie): ile zostało do spłaty + ile finansuje nowa umowa.
- Realia: nowa firma bez historii dostaje leasing zwykle tylko na pojazdy do 3,5 t, do ok. 150–300 tys. zł netto
  ([PKO Leasing na start](https://www.pkobp.pl/firmy/leasing/leasing-na-start), [Otomoto: leasing dla nowych firm](https://www.otomoto.pl/news/leasing-dla-nowych-firm),
  [Autocentrum](https://www.autocentrum.pl/publikacje/auto-w-firmie/finansowanie-auta-dostawczego-dla-start-upu-jak-zaczac-bez-historii-kredytowej-w-2026/));
  na ciągniki leasingodawcy chcą 6–12 miesięcy stażu. W grze (czas 1:1) staż skrócony do dni, resztę „historii” dają zlecenia i obrót.
- **Progi są wstępne**, do strojenia w trakcie grania.

## Giełda

Zamknięta w etapie 1. Odblokowanie: firma spełnia wymagania weryfikacji przewoźnika (7 dni, 25 dostarczonych zleceń,
10 tys. zł przychodu z 30 dni, saldo ≥ 0), potem gracz wykupuje **abonament 550 zł / mies.** (naliczany o północy jak koszty floty).
Gdy firma spełni wymagania, przychodzi powiadomienie. Kwota abonamentu to szacunek: Trans.eu dla przewoźnika ok. 125 EUR / mies.
([PricingSaaS](https://pricingsaas.com/companies/trans)), pakiet CargoON 769 zł netto ([FAQ Trans.eu](https://help.trans.eu/l/en/getting-started/trans-eu-pricing-update-2026)).

## Ogłoszenia

Druga „giełda”: symulacja lokalnych portali z ogłoszeniami. Ten sam model oferty (`Offer` z `source: 'ads'` i `poster`),
więc przydział i kolejka działają tak samo. Id zaczyna się od „a”, numery od 100000.
- **bez ułatwiaczy planowania:** w ogłoszeniach nie ma koszyka ani trybu „Dla pojazdu” (ocena, czy pojazd zdąży, i przydział całej
  kolejki). Gracz z małą flotą planuje sam, a narzędzia dostaje razem z giełdą (zakładka Koszyk pojawia się po wykupieniu
  abonamentu), bo przy większej flocie bez nich nie da się grać. „Szukaj ładunku” przy zamkniętej giełdzie ustawia w ogłoszeniach
  tylko filtry: miejscowość, gdzie pojazd będzie wolny (z okolicą do 100 km), zabudowę i ładowność. Ostrzeżenie „nie zdąży / kara”
  w podglądzie przydziału zostaje (decyzja do sprawdzenia w grze);
- trzy warstwy, jak na lokalnych portalach (widzisz to, co blisko):
  - **cały kraj:** ok. 1 tys. ogłoszeń na dobę (giełda: ok. 6,5 tys., z tego busy ok. 1/4), naraz ok. 600;
  - **okolice bazy:** ok. 85 na dobę, załadunek do 35 km od bazy, kursy lokalne i regionalne; naraz ok. 90 w promieniu 50 km;
  - **okolice pojazdów:** ok. 30 na dobę na każdą miejscowość, w której pojazd stoi albo skończy kolejkę; 40% z nich jedzie w stronę bazy (powroty);
  - ogłoszenie z okolic pojazdu znika z listy, gdy żaden pojazd już tam nie stoi ani nie jedzie (zostaje w zleceniach, bo da się je odtworzyć z id);
- 65% busy, 35% solówki, bez zestawów naczepowych;
- zasięg: 55% lokalne, 35% regionalne, 10% krajowe; miejscowości ważone `pop^0.5` (mniejsze też dają ogłoszenia);
- dają je osoby prywatne i małe firmy (przeprowadzki, meble ze sklepu, skład budowlany, hurtownia, gospodarstwo…);
- wiszą od 3 h do 3 dni, okna załadunku szerokie (4–10 h, najpóźniej do 20:00), częściej z wyprzedzeniem;
- dłuższy załadunek przy przeprowadzkach (wnoszenie);
- stawka 90% stawki giełdowej (szacunek, do strojenia).

### Dyspozytor (limit zleceń w kolejce pojazdu), ustalenia 2026-12-08

Na start gracz gra na bieżąco (rozruch, pilne zlecenia), a planowanie dnia z wyprzedzeniem kupuje, gdy firma urośnie.
Gracz „planuję w 30 minut i wychodzę” zostaje, ale dopiero z dyspozytorem.
- bez dyspozytora: **1 zlecenie naraz** w kolejce pojazdu; brać zlecenia z ogłoszeń i giełdy wolno bez limitu (ryzyko gracza);
- limit liczy zlecenia przydzielone i jeszcze przed rozładunkiem (w trakcie rozładunku można już przydzielić następne);
  **powrót do bazy i jazda po naczepę się nie liczą**, powrót zawsze da się dokleić;
- poziomy (pensja dzienna o północy, jak kierowcy; zmiana poziomu: pensja do chwili zmiany, nowa od teraz):

| Poziom | Kolejka pojazdu | Pensja / dobę | Wymaga |
|---|---|---|---|
| brak | 1 | – | – |
| 1. Dyspozytor na pół etatu | 2 | 120 zł | 1 dostarczone zlecenie |
| 2. Dyspozytor | 3 | 220 zł | 25 dostarczonych |
| 3. Doświadczony dyspozytor | 5 | 350 zł | bank poziom 2 |
| 4. Dział planowania | bez limitu | 550 zł | bank poziom 3 |

- pensje względem zysku busa (prawdziwy gracz ok. 200–250 zł na dobę na bus): przy 3 busach poziom 1 to ok. 1/5 zysku;
- po obniżeniu poziomu albo zwolnieniu to, co już jest w kolejkach, zostaje; nie da się tylko dokładać;
- gdzie: Flota → Kierowcy (pasek „Dyspozytor”), w panelu pojazdu „Zlecenia w kolejce: 1/2”, w przydziale pojazd z pełną
  kolejką trafia do „Nie pasują” z powodem, koszyk blokuje dodanie ponad limit;
- scenariusze testowe mają od startu poziom 4; gry sprzed zmiany (zapis v7) dostały poziom 4 bez pensji.

### Rozruch firmy (krótkie kursy lokalne na start), ustalenia 2026-12-08

Żeby pierwsza chwila gry była „u siebie”: busy śmigają po okolicy po kilkadziesiąt minut, gracz poznaje załadunek, rozładunek
i przydział, zamiast wysłać wszystko daleko i czekać godzinę. Gracz nie wie, że to rozruch.
- tylko nowa gra (trwające gry go nie dostają, migracja zapisu v6); ogłoszeń z rozruchu nie wyróżniamy i niczego nie ukrywamy;
- każdy pojazd zaraz po zakupie dokłada 3–4 ogłoszenia, potem ok. 1,4 na godzinę (o każdej porze);
- kursy lokalne: załadunek do 20 km od bazy, dużo kursów po mieście; okno załadunku otwarte już w chwili ogłoszenia (pojazd można wysłać od razu), załadunek i rozładunek
  najwyżej 30 min, wiszą 1–2 h; stawka zwykła (bez dopłaty); 80% pod klasę pojazdu;
- koniec: 2 dostarczone zlecenia na pojazd (`starterOver`, `starterEndsAt` w zapisie); już widoczne wiszą do końca,
  nowe się nie pojawiają, pojazd kupiony później nic nie dokłada. Rozruch nie wraca.

### Pilne zlecenia (ładunek od ręki), ustalenia 2026-12-08

Nagroda dla gracza, który gra na bieżąco, bez odbierania czegokolwiek temu, kto planuje dzień z wyprzedzeniem i wychodzi.
- załadunek za 0,5–2,5 h, okno 1–3 h; wiszą 20–60 min (im wyższa dopłata, tym krócej), więc nie da się ich zaplanować
  dzień wcześniej;
- **o każdej porze:** gracz może zacząć grać o 19, 23 czy 5 rano; w nocy rzadziej (nie mniej niż 40% szczytu), ładunek też w nocy;
- dopłata za pilność 10–40% stawki (co najmniej 50 zł), wliczona w stawkę (`Offer.rush`); w listach przy stawce „↑ dopłata”;
- **bez powiadomień:** gracz sam przegląda listę;
- ogłoszenia: **każdy pojazd ma własny strumień** (ok. 15 na dobę) tam, gdzie będzie wolny (koniec kolejki), także w bazie:
  3 busy w bazie dają 3 razy więcej pilnych niż jeden; 80% pasuje do klasy pojazdu (bus / solówka), ciągnik: losowo;
  w warstwie „cały kraj” ich nie ma. Przy 3 busach w bazie naraz widać zwykle 0–3;
- giełda: ok. 4% ofert, ok. 330 na dobę w całym kraju;
- generowane osobnym strumieniem losowań, więc zwykłe oferty i ogłoszenia się nie zmieniły;
- model ekonomii (`npm run economy`) ich jeszcze nie uwzględnia.

## Model ekonomii

`npm run economy` (`scripts/economy.ts`, wynik w `scripts/economy.out.txt`): jeden pojazd przez 28 dni z bazy w Łodzi,
„gracz” zachłanny (bierze kurs z największym zyskiem na godzinę, szacunek jak w koszyku, z czasem pracy kierowcy),
średnia z 3 ziaren. Liczy przychód, paliwo, drogi i serwis, kierowcę, diety, leasing (10% wpłaty, 60 mies.), ubezpieczenie, abonament giełdy.
Prawdziwy gracz osiąga ok. 60% wyniku modelu (śpi, nie reaguje od razu): model daje ok. 6,7–8,4 tys. zł zysku na bus tygodniowo,
użytkownik miał ok. 4 tys.

Wynik z 2026-12-07 (zysk na tydzień na pojazd, model):

| Pojazd | Obecne zasady | Niedziela wolna | Niedziela wolna + solówka 300 + 4,5 zł/km, zestaw 450 + 6 zł/km |
|---|---|---|---|
| Bus blaszak, ogłoszenia + giełda | 8,4 tys. | 6,8 tys. | 6,8 tys. |
| Solówka firanka, ogłoszenia + giełda | 1,7 tys. | 1,8 tys. | 3,9 tys. |
| Zestaw firanka, giełda | 2,8 tys. | 2,5 tys. | 5,1 tys. |

**Problem:** większy pojazd zarabiał mniej niż bus, więc awans się nie opłacał. Bus bez tachografu jeździ 15 h dziennie, 7 dni
w tygodniu, a krótkie kursy z ogłoszeń miały wysoką opłatę za kurs (200 zł). Solówka i zestaw mają limity jazdy (56 h w tygodniu),
jadą wolniej, palą 2–3 razy więcej i mają 3–6 razy wyższą ratę.

**Decyzja (2026-12-07): bus w dół, ciężarówki w górę, stawki realne.** Bus 120 zł + 1,90 zł/km (dolna granica rynku),
solówka 300 zł + 4,50 zł/km, zestaw 450 zł + 6 zł/km (górna granica). Wynik modelu po zmianie (zysk na tydzień na pojazd):

| Pojazd | Zasady z gry | Gdyby kierowca busa miał wolną niedzielę |
|---|---|---|
| Bus blaszak, ogłoszenia | 3,4 tys. | 2,5 tys. |
| Bus blaszak, ogłoszenia + giełda | 4,4 tys. | 3,3 tys. |
| Solówka firanka, ogłoszenia + giełda | 4,4 tys. | 4,1 tys. |
| Zestaw firanka, giełda | 5,1 tys. | 4,7 tys. |

Potem (też 2026-12-07) dwa kroki z tej samej rozmowy:
- **Wolne dla kierowcy busa: 35 h raz w tygodniu** (kodeks pracy), najpóźniej po 6 dobach (`VAN_WEEKLY_REST` w `hos.ts`).
  Ciężarówki miały już odpoczynek tygodniowy (tachograf), a bus jeździł 7 dni w tygodniu i zarabiał tyle co solówka.
- **Ładunki busowe na 6–10 palet** (lekkie: opakowania, styropian, meble na paletach, lekka drobnica), które zmieści tylko
  bus z plandeką; stawka +30% (`VAN_BIG_LOAD`). Wcześniej plandeka zarabiała mniej niż blaszak (droższa, więcej pali, a ogłoszenia miały najwyżej 5 palet).

Wynik modelu po wszystkich zmianach (zysk na tydzień na pojazd, „Zasady z gry”):

| Pojazd | Ogłoszenia | Ogłoszenia + giełda | Zysk na kurs | Zysk na 1000 zł ceny |
|---|---|---|---|---|
| Bus blaszak | 2,4 tys. | 3,0 tys. | ok. 200 zł | 26 zł |
| Bus plandeka | 2,5 tys. | 3,3 tys. | ok. 210 zł | 19 zł |
| Solówka firanka | 3,3 tys. | 4,4 tys. | ok. 420 zł | 12 zł |
| Zestaw firanka | | 5,0 tys. (sama giełda) | ok. 590 zł | 7,5 zł |

### Ekonomia bliżej rynku (2026-12-09)

Użytkownik: 3 busy zarabiały tyle co zestaw, a stawki w grze są niższe niż rynkowe. Widełki krajowe 2026 netto, które znalazł:
bus do 3,5 t 2,30–4 zł/km (lokalnie ryczałtem 100–400 zł), solówka 5–7 zł/km, zestaw poniżej 150 km 6–9, 150–400 km 5–7,
ponad 400 km 4,5–6,5 zł/km; ekspres i konkretna godzina +kilkanaście–kilkadziesiąt %.

Zmiany:
1. **Kierowca busa według ustawy o czasie pracy kierowców** (docs/kierowcy.md): 11 h odpoczynku, do 10 h jazdy dziennie,
   48 h w tygodniu, przerwa 30 min po 6 h. Wcześniej jeździł do 15 h dziennie, ok. 4500 km tygodniowo (zestaw ok. 2450), teraz ok. 3200.
2. **Koszty, których brakowało: „Drogi i serwis”** (`roadPerKm`): serwis i opony za km, e-TOLL powyżej 3,5 t. Paliwo netto 5 zł/l
   zamiast 6,20 brutto (reszta cen w grze jest netto). Bez tych kosztów rynkowe stawki dawały ok. 30% marży, dużo więcej niż w rzeczywistości.
3. **Stawki:** bus 120 zł + 2,20 zł/km, solówka 250 + 4,60, zestaw 450 + 6,20. Bus i solówka mieszczą się w widełkach.
   Zestaw jest w górnej części (ok. 8 zł/km na średnim kursie ok. 230 km), bo w grze nie ma tras międzynarodowych ani stałych
   kontraktów, które w rzeczywistości dają mu przewagę; przy środku widełek jeden zestaw zarabiał ok. 1,1 tys. zł tygodniowo, mniej niż bus.
4. **Leasing:** dodatkowa opcja wpłaty 5% (domyślnie dalej 10%), żeby pierwszy kupiony bus nie wymagał kilku dni oszczędzania.

Wynik modelu („Zasady z gry”, zysk na tydzień na pojazd), cel bus : solówka : zestaw ≈ 1 : 1,6 : 2,5:

| Pojazd | Ogłoszenia | Ogłoszenia + giełda | Zysk na kurs | Zysk na 1000 zł ceny |
|---|---|---|---|---|
| Bus blaszak | 1,7 tys. | 2,1 tys. | ok. 175 zł | 18 zł |
| Bus plandeka | 1,5 tys. | 2,2 tys. | ok. 180 zł | 12 zł |
| Solówka firanka | 2,1 tys. | 3,3 tys. | ok. 300 zł | 8,6 zł |
| Zestaw firanka | | 4,9 tys. (sama giełda) | ok. 585 zł | 7,3 zł |

Wychodzi 1 : 1,5 : 2,3. Bus dalej ma najlepszy zwrot z ceny pojazdu, jak w rzeczywistości.

Potem (też 09.12): **stawka zależy od wypełnienia auta**, od 80% do 110% (`fillFactor`, docs/zlecenia.md). Średnio wychodzi
na zero, ale model bierze pełniejsze ładunki: solówka 3,5 tys. zł tygodniowo (ogłoszenia + giełda), zestaw 4,9 tys., bus bez zmian.
Proporcje 1 : 1,6 : 2,3, bez ponownego strojenia stawek.
Doładunki (LTL, kilka ładunków naraz, wycena od palety lub kilograma) użytkownik uznał za zbyt skomplikowane na teraz i na początek gry.

- Większy pojazd zarabia więcej i wymaga mniej planowania na złotówkę (zysk na kurs rośnie z klasą).
- Zysk na 1000 zł ceny maleje z klasą: mała flota jest tania, duża wymaga kapitału (i banku).
- Solówka ≈ 1,3–1,5 busa, zestaw ≈ 1,7 busa: flota busów ma sens (dużo planowania), ciężarówki to mniej klikania.

## Na później (bez decyzji)

- Kolejne etapy (2, 3) i co jeszcze odblokowują.
- **Stali klienci / kontrakty** (2026-12-07): później, nie na start. Mają sens przy większej flocie, a klient musi firmie ufać,
  więc odblokowanie w okolicy dostępu do giełdy (tuż przed albo po).
- Strojenie progów banku i giełdy po kilku dniach grania.
