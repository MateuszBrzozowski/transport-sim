# Pojazdy w grze

Katalog typów pojazdów i zasady ich użycia. W kodzie: `src/sim/vehicles.ts` (modele, dopasowanie), `src/sim/cargo.ts` (rodzaje towaru), `src/data/fleet.ts` (flota startowa).
Wartości są orientacyjne (realia rynku PL), do strojenia w trakcie gry.

## Rodzaje zabudowy (co czym się różni)

- **Plandeka (firanka)**: stelaż przykryty brezentem; boki i dach da się odsunąć, więc załadunek wózkiem z boku, z góry albo z tyłu. Najbardziej uniwersalna, bez kontroli temperatury.
- **Kontener (furgon, „kontener meblowy”)**: sztywna, zamknięta skrzynia z blachy lub płyt, ładowana tylko z tyłu (często z windą). Chroni przed deszczem i kradzieżą lepiej niż plandeka. Bez kontroli temperatury.
- **Chłodnia**: kontener z ocieplonymi ścianami i agregatem chłodniczym (zwykle nad kabiną). Trzyma zadaną temperaturę, np. +2…+6 °C albo −20 °C. Wyłącznie do towarów, które się psują.
- **Cysterna**: zbiornik na **ciecze** (paliwo, mleko, chemia płynna), wlewana i spuszczana rurami i pompą.
- **Silos**: zbiornik na **sypkie materiały w proszku lub granulacie** (cement, mąka, granulat plastiku). Rozładunek sprężonym powietrzem, które „wydmuchuje” towar rurą do silosu klienta.
- **Wywrotka**: otwarta skrzynia, która się przechyla i wysypuje towar. Do sypkich materiałów luzem: kruszywo, piasek, ziemia, zboże.
- **Skrzynia z HDS**: otwarta skrzynia z burtami plus żuraw (dźwig) za kabiną. Sama się ładuje i rozładowuje bez wózka u klienta.
- **Laweta niskopodwoziowa**: niska platforma do maszyn i ładunków ponadgabarytowych, wjazd po najazdach.

## Katalog

### Do 3,5 t DMC (kat. B), mnożnik czasu jazdy ×1,0

| id | Pojazd | Zabudowa | Ładowność | Palety EUR | Spalanie l/100 km |
|---|---|---|---|---|---|
| `van` | Bus blaszak (furgon) | kontener | 1,2 t | 5 | 10 |
| `van_tarp` | Bus plandeka „10 palet” | plandeka | 1,0 t | 10 | 12 |

### Solówki powyżej 3,5 t (kat. C), mnożnik ×1,15

| id | Pojazd | Zabudowa | Ładowność | Palety EUR | Spalanie |
|---|---|---|---|---|---|
| `rigid_tarp` | Solówka plandeka 18 t | plandeka | 8 t | 18 | 22 |
| `rigid_reefer` | Solówka chłodnia 18 t | chłodnia | 7 t | 18 | 25 |
| `rigid_tipper` | Wywrotka 4-osiowa 32 t | wywrotka | 18 t | – | 35 |
| `rigid_hds` | Skrzynia z HDS | skrzynia + dźwig | 8 t | 12 | 25 |

### Ciągnik siodłowy (kat. C+E), mnożnik ×1,25

| id | Pojazd | Spalanie solo / z naczepą |
|---|---|---|
| `tractor` | Ciągnik siodłowy | 25 / 30 |

### Naczepy (zestaw 40 t DMC)

| id | Naczepa | Zabudowa | Ładowność | Palety EUR |
|---|---|---|---|---|
| `semi_tarp` | Firanka | plandeka | 24 t | 33 |
| `semi_reefer` | Chłodnia | chłodnia | 22 t | 33 |
| `semi_tipper` | Wywrotka (kiper) | wywrotka | 25 t | – |
| `semi_tank` | Cysterna | cysterna | 25 t (ok. 30 tys. l) | – |
| `semi_silo` | Silos | silos | 25 t | – |
| `semi_lowbed` | Laweta niskopodwoziowa | laweta | 25 t | – |

## Ustalenia (2026-12-06)

- **Ciągnik i naczepa to osobne byty.** Naczepę się podpina i odpina. Otwiera to scenariusze: zestaw jeździ cały czas razem; ciągnik zostawia naczepę u klienta i jedzie po następną; inny ciągnik przejmuje naczepę, gdy pierwszy się zepsuje. Na start podpinanie i odpinanie tylko w bazie.
- **Zlecenie wymaga konkretnej zabudowy i ma masę lub liczbę palet.** Pojazd (albo zestaw) musi pasować zabudową i ładownością. Towar w generatorze określa zabudowę i zakres tonażu.
- **Prędkość:** czas z OSRM (profil osobowy) mnożony przez mnożnik klasy pojazdu. Na początek tak, później do przeliczenia.
- **Na start firma ma wszystkie typy, każdy po jednym, a ciągniki dwa** (101, 102, 201–204, 301 z firanką, 302 z chłodnią, 6 naczep 501–506; do 2026-12-06 BUS-01, CIĄ-01 itd.), żeby testować różne scenariusze. Docelowa koncepcja (nie teraz): start od busów, droższe pojazdy kupowane z zarobków.
- Kierowcy: zob. `docs/kierowcy.md` (od 2026-12-06).

## Ustalenia: przepinanie i przydział (2026-12-06, część 2)

- **Gra niczego sama nie przepina.** Przydział zlecenia bierze pojazd w obecnym zestawie (ciągnik z naczepą, którą ma po swojej kolejce zadań).
- **Przepinanie ręczne:** w szczegółach ciągnika („Zmień naczepę”) albo naczepy („Podepnij do ciągnika”). Zmienić naczepę może tylko ciągnik **bez zadań w kolejce**.
  - Ciągnik stoi przy naczepie: przepięcie od ręki (bez czasu, później można dodać etap ok. 15–20 min).
  - Ciągnik jest gdzie indziej: zadanie „Jazda po naczepę” (dojazd), na końcu podpięcie. Dotychczasową naczepę zostawia w miejscu nowej. Do tego czasu naczepa jest zarezerwowana; po zadaniu można dokolejkować zlecenie (liczone już z nową naczepą).
  - Samo odpięcie (ciągnik solo): na razie tylko w bazie.
- **Lista przydziału:** „Pasują” (kolejność: szacowany przyjazd na załadunek, z linii prostej), „Pasowałyby po przepięciu naczepy” (ciągniki bez zadań + wolne pasujące naczepy, z przyciskiem przepięcia), „Nie pasują” (zwinięte, z powodem).
- **Flota:** podzakładki Pojazdy i Naczepy; naczepę da się zaznaczyć jak pojazd.
- Później: zostawianie naczepy u klienta (odpinanie poza bazą).

## Sklep, rejestracje, własność (2026-12-06, część 3)

Decyzje użytkownika:
- **Prawdziwe marki i modele** (Volvo FH 500, Scania R 450, Schmitz Cargobull S.KO Cool, Wielton…), tylko jako tekst, bez logo. Wszystkie nazwy są w `src/data/catalog.ts`, żeby dało się je podmienić w jednym miejscu. W sklepie dopisek: „Nazwy i znaki towarowe należą do ich właścicieli. Gra nie jest powiązana z producentami.” Gdyby gra zaczęła zarabiać (także reklamy, „wesprzyj”), przejść na nazwy wymyślone albo licencję.
- **Kilka modeli na markę** (użytkownik: „biednie jest”): w każdym typie różne moce, długości, kabiny i zabudowy, np. Volvo FM 460, FH 460/500/540, FH Aero, FH16 750; Scania R 410/450, S 500/540, S 660 V8. Razem 108 pojazdów i 40 naczep; w sklepie filtr marki i kolumna mocy (moc na razie tylko informacyjnie).
- **Marka i model zmieniają cenę i spalanie** (mnożnik ±5%, szacunek); typ pojazdu (zabudowa, ładowność, kategoria prawa jazdy) zostaje jak w katalogu typów. Później: awaryjność.
- **Numer boczny** w przedziałach: busy 1xx, solówki 2xx, ciągniki 3xx, naczepy 5xx (pierwszy wolny). Gracz może zmienić.
- **Rejestracja**: wyróżnik firmy + losowa reszta w polskim formacie (`EL 4K21X`; 3-literowy wyróżnik: 4–5 znaków). Wyróżnik podpowiadany z miejsca bazy (`src/data/plates.ts`, wszystkie miejscowości; część sprawdzona w Wikipedii, reszta z pamięci, do weryfikacji), do zmiany w panelu bazy. Numer każdego pojazdu i naczepy gracz może zmienić (unikalny).
- **Zakup za gotówkę albo w leasingu** na realnych warunkach. Kredyty i bank: osobny temat. Saldo startowe na razie 10 mln zł do testów, docelowe do przemyślenia.
- **Dostawa do bazy**: mechanika jest (`DELIVERY_MS`, lista „W dostawie”, za pojazd w dostawie płacimy od zakupu), na razie 0, czyli od ręki.
- **Sprzedaż od razu**: w bazie, bez zadań, ciągnik bez podpiętej naczepy, naczepa niepodpięta. Kierowca sprzedanego pojazdu zostaje bez pojazdu.

Model kosztów (`src/sim/ownership.ts`), wszystko z czasu, naliczane o północy jak pensje:
- **Leasing**: wpłata własna 5/10/20/30% (domyślnie 10%; 5% dodane 09.12, żeby pierwszy kupiony bus nie wymagał kilku dni oszczędzania), 36/48/60 mies., wykup 1%, oprocentowanie 8% rocznie (szacunek: WIBOR 3M ok. 5% w 2025 + marża ok. 3%). Rata to annuitet, naliczana proporcjonalnie co dobę. Na koniec umowy wykup i pojazd jest własny. Przy sprzedaży spłacamy resztę kapitału (może wyjść na minus). Flota startowa jest w leasingu od startu firmy (10%, 60 mies., wpłata uznana za zapłaconą): ok. 2,85 tys. zł rat na dobę.
- **Ubezpieczenie**: OC rocznie (ciągnik 5 tys. zł wg symulowanej składki Warty 2025, bus 1,5 tys., solówka 4 tys., naczepa 400 zł: szacunek) + AC 2,5% wartości (bankier.pl, dla osobówek). Ciągnik za 550 tys. zł: ok. 51 zł/dobę.
- **Wartość przy sprzedaży**: od razu −20%, potem −15% rocznie, nie mniej niż 20% ceny. Szacunek z ogłoszenia: DAF XF 480 z 2024 r., 214 tys. km, ok. 63% ceny nowego.
- **Ceny**: z ogłoszeń dealerów 2025–2026 tam, gdzie były (ciągniki Volvo i Scania, wywrotki 8x4, busy Ford, Renault i Mercedes, naczepy Schmitz, Krone, Faymonville); reszta oznaczona w sklepie „≈” jako szacunek. Źródła w komentarzu `catalog.ts`.
- Księga: rodzaje „Ubezpieczenie”, „Leasing”, „Zakup i sprzedaż” (zamiast dawnych „Kosztów stałych”).

## Nowa gra: baza i scenariusz floty (2026-12-06, część 4)
- Przy pierwszym uruchomieniu i po „Nowa gra” na pasku pokazuje się okno wyboru. Przy pierwszym uruchomieniu nie da się go zamknąć. Zapisy sprzed tej zmiany są traktowane jako już rozpoczęte gry (`persist` `version: 1` + `migrate`).
- **Baza**: dowolna z 216 miejscowości (wyszukiwanie, lista według ludności). Baza dostaje id miejscowości (`baseIn(town)`), więc działa podpowiedź wyróżnika tablic (`defaultPlatePrefix`), którą można potem zmienić w panelu bazy.
- **Scenariusze dotyczą tylko floty** (`SCENARIOS` w `data/fleet.ts`):
  - „Flota testowa” (`test`, domyślny): każdy typ po jednym, dwa ciągniki, sześć naczep;
  - „Mała firma z busem” (`van`): jeden Ford Transit.
  Cała flota jest w leasingu, a kierowców jest po jednym na pojazd. Saldo startowe jest wspólne (10 mln zł do testów). Saldo, bank i kredyty dojdą później, wtedy miejsce na nie będzie w `Scenario`.
