# Firma transportowa

Prototyp (MVP) gry o prowadzeniu firmy transportowej. Mapa Polski jest prawdziwa, trasy idą po drogach, a czas gry płynie 1:1 z rzeczywistym:
kurs Łódź → Gdańsk trwa tyle, ile trwałby naprawdę. Zaczynasz z 60 tys. zł i bez pojazdów, bierzesz zlecenia, kupujesz flotę,
zatrudniasz kierowców i pilnujesz ich czasu pracy. Gra działa w przeglądarce, bez backendu.

![Mapa: flota w trasie](docs/screenshots/mapa.png)

## Co jest w grze

- **Mapa i trasy.** Prawdziwe drogi (OSRM), 216 miejscowości od 20 tys. mieszkańców. Pojazdy jadą po trasie w czasie rzeczywistym,
  a stan liczy się z zegara: po zamknięciu karty i powrocie wszystko się zgadza.
- **Ogłoszenia i giełda.** Na start masz ogłoszenia z okolicy (busy i solówki), a giełdę odblokowujesz rozwojem firmy. Zlecenia mają okna
  załadunku i terminy rozładunku. Pilne zlecenia są droższe, ale krótko wiszą.
- **Flota.** Busy, solówki, ciągniki i naczepy (firanka, chłodnia, wywrotka, cysterna, silos, laweta, HDS). Sklep ma prawdziwe modele
  i orientacyjne ceny, a pojazdy kupujesz za gotówkę albo w leasingu.
- **Kierowcy.** Prawo jazdy (B, C, C+E), pensje, diety i czas pracy według rozporządzenia 561/2006 (przerwy, odpoczynki dzienne
  i tygodniowe). Kierowcy busów jeżdżą bez tachografu.
- **Planowanie.** Kolejka zadań pojazdu, koszyk ofert z planem dnia i dyspozytor, który pozwala planować kilka zleceń naprzód.
- **Rozwój firmy.** Bank podnosi limit leasingu razem z wiekiem firmy, liczbą dostarczonych zleceń i przychodem.
- **Finanse.** Wyniki dzienne, tygodniowe i miesięczne, wykresy i historia operacji.
- **Motywy.** Ciemny (domyślny) i jasny.

## Zrzuty ekranu

Zrzuty pochodzą ze scenariusza testowego (pełna flota, baza w Łodzi), a Finanse z gry od zera po 11 dniach.

| | |
|---|---|
| ![Pojazd w trasie: kierowca, czas pracy, kolejka zadań](docs/screenshots/pojazd.png) | ![Giełda zleceń z filtrami](docs/screenshots/gielda.png) |
| Pojazd w trasie: kierowca, czas pracy, kolejka zadań | Giełda zleceń z filtrami |
| ![Ogłoszenia](docs/screenshots/ogloszenia.png) | ![Sklep i bank](docs/screenshots/sklep.png) |
| Ogłoszenia: zlecenia z okolicy na start | Sklep i poziom banku (limit leasingu) |
| ![Kierowcy i dyspozytor](docs/screenshots/kierowcy.png) | ![Finanse](docs/screenshots/finanse.png) |
| Kierowcy, czas jazdy i dyspozytor | Finanse: okresy, wykresy, historia operacji |

![Jasny motyw](docs/screenshots/jasny-motyw.png)

## Uruchomienie

Wymagany Node.js 22+.

```sh
npm install
npm run dev      # http://localhost:3003
```

Pozostałe komendy:

```sh
npm test         # testy (Vitest)
npm run build    # tsc + build Vite
npm run lint     # oxlint
npm run economy  # model ekonomii: zysk tygodniowy wg klasy pojazdu (kilka minut)
```

Stan gry jest zapisywany w `localStorage` przeglądarki. „Nowa gra” w prawym górnym rogu zaczyna od nowa.

## Technologia

Vite, React 19, TypeScript, Zustand (zapis do `localStorage`), MapLibre GL.

- Kafelki mapy: [OpenFreeMap](https://openfreemap.org/), bez klucza API.
- Trasy: publiczny serwer demo [OSRM](https://project-osrm.org/) (ok. 1 zapytanie na sekundę, wystarcza do prototypu).
- Logika gry (`src/sim/`) to czyste funkcje bez Reacta, pokryte testami. Pozycja i stan pojazdu wynikają z etapów zadania i czasu,
  a nie z ticków.

Szczegółowe ustalenia projektowe są w `docs/`: [pojazdy](docs/pojazdy.md), [zlecenia](docs/zlecenia.md),
[kierowcy](docs/kierowcy.md) i [rozwój firmy](docs/rozwoj.md).

## Zastrzeżenia

Nazwy i znaki towarowe pojazdów należą do ich właścicieli; gra nie jest powiązana z producentami. Dane mapy:
© OpenStreetMap contributors, OpenMapTiles.
