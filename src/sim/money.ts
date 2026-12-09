import { driveElapsedS, unloadPhase } from './job'
import type { Job, Offer, Phase, Vehicle } from './types'
import { catalogVehicle } from '../data/catalog'
import { type Body, type VehicleClass, vehicleModel } from './vehicles'

/**
 * Pieniądze: stawki ofert, paliwo, koszty stałe i kary. Kwoty w złotych.
 * Wartości orientacyjne (docs/zlecenia.md, „Pieniądze”), do strojenia.
 */

/** Na razie duże, do testów (zakupy we flocie); docelowe saldo startowe i bank: później. */
export const START_BALANCE = 10_000_000

// ── Stawki ─────────────────────────────────────────────────────────────

/** Wielkość ładunku, od której zależy stawka (nie od pojazdu, którym gracz go powiezie). */
export type LoadTier = 'van' | 'rigid' | 'full'

/**
 * Stawka = opłata za kurs + km × stawka za km. Opłata za kurs pokrywa załadunek, rozładunek i dojazd,
 * więc krótkie kursy są droższe za km, a długie tańsze, jak na rynku.
 *
 * Rynek krajowy 2026, netto (docs/rozwoj.md, „Model ekonomii”): bus 2,30–4 zł/km, lokalnie ryczałtem 100–400 zł;
 * solówka 5–7 zł/km; zestaw poniżej 150 km 6–9, 150–400 km 5–7, ponad 400 km 4,5–6,5 zł/km.
 * Strojone modelem ekonomii (`npm run economy`, 2026-12-09) razem z kosztami „Drogi i serwis”: bus i solówka w widełkach,
 * zestaw w górnej części (gra nie ma tras międzynarodowych ani stałych kontraktów, które w rzeczywistości dają mu przewagę).
 * Na kurs 100 km: bus ok. 340 zł, solówka ok. 710 zł, zestaw ok. 1070 zł.
 */
export const PER_TRIP: Record<LoadTier, number> = { van: 120, rigid: 250, full: 450 }
export const RATE_PER_KM: Record<LoadTier, number> = { van: 2.2, rigid: 4.6, full: 6.2 }
/** Dopłata za specjalną zabudowę (ułamek stawki). */
export const BODY_SURCHARGE: Partial<Record<Body, number>> = { reefer: 0.2, tank: 0.25, silo: 0.25, lowbed: 0.4 }
/**
 * Ładunek busowy na więcej niż 5 palet (zmieści go tylko bus z plandeką, nie blaszak) jest droższy o tyle (ułamek stawki):
 * bus 10-paletowy bierze za km więcej niż furgon, ale mniej niż solówka.
 */
export const VAN_BIG_LOAD = { pallets: 5, surcharge: 0.3 }
/**
 * Wypełnienie pojazdu w klasie ładunku: masa albo palety względem pełnego auta (co większe). Ładunek solówkowy i pełny
 * płaci od 80% stawki (mały ładunek w swojej klasie, przewoźnik może coś dobrać) do 110% (pełne auto: 8 t / 18 palet
 * w solówce, 24 t / 33 palety w zestawie). Bus ma zamiast tego dopłatę za ponad 5 palet (`VAN_BIG_LOAD`).
 */
export const FULL_LOAD: Partial<Record<LoadTier, { kg: number; pallets: number }>> = { rigid: { kg: 8000, pallets: 18 }, full: { kg: 24000, pallets: 33 } }
export const FILL_PRICE = { min: 0.8, max: 1.1 }

/** Wypełnienie 0–1 w klasie ładunku (null: bus, bez skali wypełnienia). */
export function loadFill(o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies'>): number | null {
  const cap = FULL_LOAD[loadTier(o)]
  if (!cap) return null
  return Math.min(1, Math.max(o.weightKg / cap.kg, o.pallets / cap.pallets))
}

/** Mnożnik stawki za wypełnienie (1 dla busa). */
export function fillFactor(o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies'>): number {
  const fill = loadFill(o)
  return fill === null ? 1 : FILL_PRICE.min + (FILL_PRICE.max - FILL_PRICE.min) * fill
}

/** Zabudowy, które są tylko na naczepach: zawsze pełny ładunek. */
const TRAILER_ONLY: Body[] = ['tank', 'silo', 'lowbed']
/** Szum stawki: ±15%. */
export const PRICE_NOISE = 0.15

export function loadTier(o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies'>): LoadTier {
  if (o.bodies.every((b) => TRAILER_ONLY.includes(b))) return 'full'
  if (o.weightKg <= 1200 && o.pallets <= 10) return 'van'
  if (o.weightKg <= 8000 && o.pallets <= 18) return 'rigid'
  return 'full'
}

/**
 * Stawka oferty. `noise` w [-1, 1] przesuwa ją o ±15%.
 * Dopłata wg najtańszej z dopuszczalnych zabudów (towar na plandekę lub chłodnię = bez dopłaty); mnożnik za wypełnienie (`fillFactor`).
 */
export function offerPrice(o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies' | 'estKm'>, noise: number): number {
  const tier = loadTier(o)
  const base = PER_TRIP[tier] + o.estKm * RATE_PER_KM[tier]
  const big = tier === 'van' && o.pallets > VAN_BIG_LOAD.pallets ? VAN_BIG_LOAD.surcharge : 0
  const surcharge = Math.min(...o.bodies.map((b) => BODY_SURCHARGE[b] ?? 0)) + big
  return Math.round((base * fillFactor(o) * (1 + surcharge) * (1 + noise * PRICE_NOISE)) / 10) * 10
}

/** Krótki kurs: większość stawki to opłata za kurs, więc zł/km nic nie mówi. */
export const isFlatPrice = (o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies' | 'estKm'>) => {
  const tier = loadTier(o)
  return o.estKm * RATE_PER_KM[tier] < PER_TRIP[tier]
}

// ── Koszty jazdy: paliwo, drogi i serwis ───────────────────────────────

/** Cena oleju napędowego netto, zł/l (ok. 6,1 zł brutto na stacji; firma odlicza VAT, a stawki i ceny w grze są netto). */
export const FUEL_PRICE = 5
/** Ciągnik z naczepą pali więcej niż solo (model podaje spalanie solo). */
export const TRACTOR_WITH_TRAILER_L100 = 30

/** Spalanie l/100 km pojazdu w danym zestawie (typ × mnożnik marki ze sklepu). */
export function fuelL100(v: Vehicle, withTrailer: boolean): number {
  const m = vehicleModel(v)
  const base = m.cls === 'tractor' && withTrailer ? TRACTOR_WITH_TRAILER_L100 : m.fuelL100
  return Math.round(base * catalogVehicle(v.catalogId).fuel * 10) / 10
}

/**
 * Serwis, opony i części, zł/km (szacunek: bus ok. 0,15–0,25, solówka 0,3–0,4, ciągnik 0,35–0,45; naczepa: opony i hamulce).
 */
export const WEAR_PER_KM: Record<VehicleClass, number> = { van: 0.2, rigid: 0.35, tractor: 0.4 }
export const TRAILER_WEAR_PER_KM = 0.1
/**
 * e-TOLL, zł na każdy km trasy (pojazdy powyżej 3,5 t). Stawka dla DMC od 12 t, EURO 6 to ok. 0,4 zł/km, ale płatne są
 * tylko autostrady i część dróg ekspresowych i krajowych; przyjmujemy, że ok. połowa trasy. Bus do 3,5 t nie płaci.
 */
export const TOLL_PER_KM: Record<VehicleClass, number> = { van: 0, rigid: 0.2, tractor: 0.2 }

/** Drogi i serwis, zł/km: e-TOLL i zużycie pojazdu (z naczepą, gdy ją ciągnie). */
export function roadPerKm(v: Vehicle, withTrailer: boolean): number {
  const cls = vehicleModel(v).cls
  return WEAR_PER_KM[cls] + TOLL_PER_KM[cls] + (cls === 'tractor' && withTrailer ? TRAILER_WEAR_PER_KM : 0)
}

/** Koszty przejechanych km: paliwo (`cost`) i drogi z serwisem (`road`); `total` to oba razem. */
export interface Fuel {
  km: number
  litres: number
  cost: number
  road: number
  total: number
}

export function fuelFor(v: Vehicle, withTrailer: boolean, meters: number): Fuel {
  const km = meters / 1000
  const litres = (km * fuelL100(v, withTrailer)) / 100
  const cost = Math.round(litres * FUEL_PRICE)
  const road = Math.round(km * roadPerKm(v, withTrailer))
  return { km, litres, cost, road, total: cost + road }
}

/** Ile metrów przejechał pojazd w etapach jazdy do chwili `until` (część etapu proporcjonalnie do czasu jazdy, bez postojów). */
export function drivenMeters(phases: Phase[], until = Infinity): number {
  let m = 0
  for (const p of phases) {
    if (p.kind !== 'drive' || p.startAt >= until) continue
    const d = p.route.durationS
    const part = until >= p.endAt || d <= 0 ? 1 : driveElapsedS(p, until) / d
    m += p.route.distanceM * part
  }
  return m
}

/** Paliwo za zadanie (albo jego część do `until`). Ciągnik jedzie z naczepą, którą ma w trakcie zadania. */
export const jobFuel = (v: Vehicle, job: Job, until = Infinity) => fuelFor(v, !!v.trailerId, drivenMeters(job.phases, until))

// ── Koszty stałe ───────────────────────────────────────────────────────
// Ubezpieczenie i leasing floty: sim/ownership.ts (`fleetCharges`). Tu wspólne naliczanie o północy (pensje kierowców).

const DAY = 24 * 3_600_000

/** Najbliższa północ (czasu lokalnego) po `t`. */
export function nextMidnight(t: number): number {
  const d = new Date(t)
  d.setHours(24, 0, 0, 0)
  return d.getTime()
}

/**
 * Koszty stałe naliczane o północy, za czas od `paidUntil` (pierwsza doba gry: proporcjonalnie).
 * Liczone z czasu: po powrocie do gry nalicza wszystkie minione północe.
 */
export function fixedCharges(paidUntil: number, now: number, daily: number): { charges: { at: number; amount: number }[]; paidUntil: number } {
  const charges: { at: number; amount: number }[] = []
  let from = paidUntil
  for (let m = nextMidnight(from); m <= now; m = nextMidnight(m)) {
    charges.push({ at: m, amount: Math.round((daily * (m - from)) / DAY) })
    from = m
  }
  return { charges, paidUntil: from }
}

// ── Kary ───────────────────────────────────────────────────────────────

/** Rezygnacja po darmowym terminie: połowa stawki, co najmniej 500 zł (żeby się nie opłacało). */
export const cancelPenalty = (price: number) => Math.max(500, Math.round(price * 0.5))

/** Spóźniony rozładunek: 10% stawki + 5% za każdą rozpoczętą godzinę, najwyżej 50%. */
export function latePenalty(price: number, deliverBy: number, unloadStart: number): number {
  if (unloadStart <= deliverBy) return 0
  const hours = Math.ceil((unloadStart - deliverBy) / 3_600_000)
  return Math.round(price * Math.min(0.5, 0.1 + 0.05 * hours))
}

/** Kara za spóźnienie wynikająca z etapów zadania. */
export function jobLatePenalty(order: Pick<Offer, 'price' | 'deliverBy'>, job: Job): number {
  const unload = unloadPhase(job)
  return unload ? latePenalty(order.price, order.deliverBy, unload.startAt) : 0
}

// ── Księga ─────────────────────────────────────────────────────────────

export type LedgerKind = 'income' | 'fuel' | 'road' | 'fixed' | 'lease' | 'fleet' | 'staff' | 'penalty'

export const LEDGER_NAMES: Record<LedgerKind, string> = {
  income: 'Przychody',
  fuel: 'Paliwo',
  road: 'Drogi i serwis',
  fixed: 'Ubezpieczenie',
  lease: 'Leasing',
  fleet: 'Zakup i sprzedaż',
  staff: 'Kierowcy',
  penalty: 'Kary',
}

/** Operacja na koncie: wpływ (dodatnia) albo koszt (ujemna). */
export interface LedgerEntry {
  at: number
  amount: number
  kind: LedgerKind
  text: string
}

/** Sumy operacji wg rodzaju od chwili `since`. */
export function ledgerSums(ledger: LedgerEntry[], since: number): Record<LedgerKind, number> & { total: number } {
  const sums = { income: 0, fuel: 0, road: 0, fixed: 0, lease: 0, fleet: 0, staff: 0, penalty: 0, total: 0 }
  for (const e of ledger) {
    if (e.at < since) continue
    sums[e.kind] += e.amount
    sums.total += e.amount
  }
  return sums
}
