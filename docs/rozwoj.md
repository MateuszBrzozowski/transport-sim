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

## Bank (leasing)

Poziom liczony z historii firmy; bank nie odbiera przyznanego poziomu (`bankReached` w zapisie).
Wymagania dla kolejnego poziomu widać w Sklepie (pasek „Bank”).

| Poziom | Leasing na | Limit do spłaty naraz | Wymagania |
|---|---|---|---|
| 1 „Nowa firma” | busy (kat. B) | 300 tys. zł | od startu |
| 2 „Firma z historią” | + solówki (kat. C) | 1,2 mln zł | 14 dni firmy, 60 dostarczonych zleceń, 30 tys. zł przychodu z 30 dni, saldo ≥ 0 |
| 3 „Stały klient banku” | + ciągniki i naczepy (C+E) | 4 mln zł | 45 dni, 250 zleceń, 120 tys. zł z 30 dni, saldo ≥ 0 |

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

## Na później (bez decyzji)

- Kolejne etapy (2, 3) i co jeszcze odblokowują (np. stali klienci, kontrakty).
- Strojenie progów banku i giełdy po kilku dniach grania.
