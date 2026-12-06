# Zlecenia i giełda

Ustalenia z 2026-12-06. W kodzie: `src/sim/market.ts` (giełda), `src/sim/contract.ts` (statusy, rezygnacja, spóźnienia), `src/sim/job.ts` (etapy i kolejka zadań pojazdu), `src/data/places.ts` + `towns.json` (miejscowości).

## Giełda (rynek)

- Zlecenia pojawiają się na giełdzie strumieniem, raz więcej, raz mniej. Natężenie zależy od pory dnia i dnia tygodnia: najwięcej w dni robocze rano i w południe, mało w nocy i w weekend. Do tego losowy szum.
- Każda oferta ma **czas życia na rynku** (od ok. 20 min do kilku godzin). Potem znika, bo „wziął ją ktoś inny”. Innych firm nie symulujemy. Oferta znika najpóźniej 30 min przed końcem okna załadunku.
- Później, z pieniędzmi: oferty z lepszą stawką żyją krócej.
- **Rynek liczy się z czasu, nie z ticków:** oferty z danego 5-minutowego odcinka czasu wynikają z ziarna gry i numeru odcinka. Po zamknięciu karty i powrocie giełda jest taka, jaka powinna być o tej godzinie. W zapisie trzymamy tylko ziarno i zlecenia wzięte przez gracza.
- Skala: ok. 3,5–4 tys. ofert na dobę w dzień roboczy (naraz ok. 600–1400), w niedzielę 200–300 naraz. To wciąż ułamek realnej giełdy; resztę rynku „mają” stali klienci (zob. kontrakty niżej).
- Węzły logistyczne (Stryków, Błonie, Łódź, Pruszków, Gliwice, Gdynia…) mają większą wagę niż wynikałoby z ludności (`HUB_FACTOR`).
- Generator nie faworyzuje okolic bazy: zleceń jest dużo i rotują, gracz sam wybiera, gdzie szuka.
- Towar nie decyduje o zasięgu (na razie).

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
- **Kolejka zadań pojazdu**: zlecenie można przydzielić pojazdowi, który jeszcze jedzie. Dojazd do A liczy się od miejsca i czasu zakończenia jego ostatniego zadania.
- **Spóźnienie nie kasuje zlecenia.** Gdy minie okno załadunku, zlecenie jest „spóźnione”, ale dalej jest gracza i dalej da się je wykonać (spóźnione). Spóźniony rozładunek też tylko oznaczamy. Kary dojdą z pieniędzmi.
- **Rezygnacja**:
  - za darmo do `max(przyjęcie + 15 min, początek okna załadunku − 2 h)`; zlecenie wraca na giełdę, jeśli jeszcze nie minął jego czas życia (to jest „oddanie pomyłki”),
  - później: z **dużą karą** (naliczoną, gdy dojdą pieniądze), tak żeby się nie opłacało; zlecenie przepada,
  - niemożliwa po załadunku.
- **Cofnięcie przydziału** (bez rezygnacji): zlecenie wraca do „przyjęte”. Razem z nim zdejmowane są zadania zaplanowane po nim w kolejce tego pojazdu. Pojazd w drodze do A zatrzymuje się tam, gdzie jest.

## Interfejs

- Dolny panel na mapie z zakładkami: **Giełda**, **Moje zlecenia**, **Flota**. Rozwijany (zwinięty / połowa / pełny ekran).
- Tabela giełdy: sortowanie po kolumnach, filtry (zabudowa, „pasuje do mojej floty”, zasięg, odległość A od bazy albo od najbliższego pojazdu). Pokazuje najwyżej 200 wierszy.
- Wyszukiwanie miasta (bez polskich znaków, np. „lodz”): najpierw zlecenia z tą miejscowością, pod belką oferty z okolicy do 100 km, od najbliższych.
- Mapa nie pokazuje całej giełdy, tylko wybrane zlecenie, zlecenia gracza i flotę.
- Prawy panel: szczegóły zaznaczonego zlecenia lub pojazdu, branie zlecenia, przydział pojazdu, rezygnacja.

## Pomysły na później

- **Kontrakty**: umowy ze stałymi klientami na przewóz określonej ilości towaru (np. z punktu A do kilku punktów, przez jakiś okres). Gracz czyta warunki i decyduje, czy ma zasoby, żeby je obsłużyć. Wyjaśnia też, czemu w realu część przewozów nie trafia na giełdę: firmy mają swoich klientów. Kształt kontraktu do ustalenia.
