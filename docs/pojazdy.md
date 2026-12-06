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
- **Na start firma ma wszystkie typy, każdy po jednym, a ciągniki dwa** (BUS-01, BUS-02, SOL-01, SOL-02, WYW-01, HDS-01, CIĄ-01 z firanką, CIĄ-02 z chłodnią, 6 naczep NAC-01…06), żeby testować różne scenariusze. Docelowa koncepcja (nie teraz): start od busów, droższe pojazdy kupowane z zarobków.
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
