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
więc koszyk, tryb „Dla pojazdu”, przydział i kolejka działają tak samo. Id zaczyna się od „a”, numery od 100000.
- trzy warstwy, jak na lokalnych portalach (widzisz to, co blisko):
  - **cały kraj:** ok. 1 tys. ogłoszeń na dobę (giełda: ok. 6,5 tys., z tego busy ok. 1/4), naraz ok. 600;
  - **okolice bazy:** ok. 85 na dobę, załadunek do 35 km od bazy, kursy lokalne i regionalne; naraz ok. 90 w promieniu 50 km;
  - **okolice pojazdów:** ok. 30 na dobę na każdą miejscowość, w której pojazd stoi albo skończy kolejkę; 40% z nich jedzie w stronę bazy (powroty);
  - ogłoszenie z okolic pojazdu znika z listy, gdy żaden pojazd już tam nie stoi ani nie jedzie (zostaje w koszyku i w zleceniach, bo da się je odtworzyć z id);
- 65% busy, 35% solówki, bez zestawów naczepowych;
- zasięg: 55% lokalne, 35% regionalne, 10% krajowe; miejscowości ważone `pop^0.5` (mniejsze też dają ogłoszenia);
- dają je osoby prywatne i małe firmy (przeprowadzki, meble ze sklepu, skład budowlany, hurtownia, gospodarstwo…);
- wiszą od 3 h do 3 dni, okna załadunku szerokie (4–10 h, najpóźniej do 20:00), częściej z wyprzedzeniem;
- dłuższy załadunek przy przeprowadzkach (wnoszenie);
- stawka 90% stawki giełdowej (szacunek, do strojenia).

## Model ekonomii

`npm run economy` (`scripts/economy.ts`, wynik w `scripts/economy.out.txt`): jeden pojazd przez 28 dni z bazy w Łodzi,
„gracz” zachłanny (bierze kurs z największym zyskiem na godzinę, szacunek jak w koszyku, z czasem pracy kierowcy),
średnia z 3 ziaren. Liczy przychód, paliwo, kierowcę, diety, leasing (10% wpłaty, 60 mies.), ubezpieczenie, abonament giełdy.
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

- Ciężarówki mają już odpoczynek tygodniowy (tachograf), więc wolna niedziela zmienia tylko busy. Bez niej bus ≈ solówka.
  Odpoczynek tygodniowy dla kierowcy busa (kodeks pracy: 35 h raz w tygodniu) to kolejny krok, do zrobienia w `hos.ts`.
- Zysk na kurs: bus ok. 260 zł, solówka ok. 430 zł, zestaw ok. 580 zł, czyli większy pojazd to mniej planowania na złotówkę.
- Zysk na 1000 zł ceny maleje z klasą (bus 38, solówka 11,5, zestaw 7,7 zł na tydzień): mała flota jest tania, duża wymaga kapitału.
- Bus z plandeką (10 palet) zarabia mniej niż blaszak: droższy, pali więcej, a ogłoszenia busowe mają najwyżej 5 palet.
  Do przemyślenia: ładunki na 6–10 palet dla busów z plandeką.

## Na później (bez decyzji)

- Kolejne etapy (2, 3) i co jeszcze odblokowują (np. stali klienci, kontrakty).
- Strojenie progów banku i giełdy po kilku dniach grania.
