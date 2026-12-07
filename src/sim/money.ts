import { driveElapsedS, unloadPhase } from './job'
import type { Job, Offer, Phase, Vehicle } from './types'
import { catalogVehicle } from '../data/catalog'
import { type Body, vehicleModel } from './vehicles'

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
 * więc krótkie kursy są droższe za km, a długie tańsze (jak na rynku: ok. 5–6,5 zł/km dla zestawu w kraju).
 *
 * Strojone modelem ekonomii (`npm run economy`, docs/rozwoj.md, 2026-12-07): bus na dolnej granicy rynku,
 * solówka i zestaw na górnej, żeby większy pojazd zarabiał więcej niż bus (wcześniej solówka dawała 1/5 busa).
 * Na kurs 100 km: bus ok. 310 zł, solówka ok. 750 zł, zestaw ok. 1050 zł.
 */
export const PER_TRIP: Record<LoadTier, number> = { van: 120, rigid: 300, full: 450 }
/** Bus: ok. 1,9–2,8 zł/km w kraju wg poradników branżowych (2025); solówka ok. 3,5–4,5; zestaw ok. 5–6,5. */
export const RATE_PER_KM: Record<LoadTier, number> = { van: 1.9, rigid: 4.5, full: 6 }
/** Dopłata za specjalną zabudowę (ułamek stawki). */
export const BODY_SURCHARGE: Partial<Record<Body, number>> = { reefer: 0.2, tank: 0.25, silo: 0.25, lowbed: 0.4 }
/**
 * Ładunek busowy na więcej niż 5 palet (zmieści go tylko bus z plandeką, nie blaszak) jest droższy o tyle (ułamek stawki):
 * bus 10-paletowy bierze za km więcej niż furgon, ale mniej niż solówka.
 */
export const VAN_BIG_LOAD = { pallets: 5, surcharge: 0.3 }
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
 * Dopłata wg najtańszej z dopuszczalnych zabudów (towar na plandekę lub chłodnię = bez dopłaty).
 */
export function offerPrice(o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies' | 'estKm'>, noise: number): number {
  const tier = loadTier(o)
  const base = PER_TRIP[tier] + o.estKm * RATE_PER_KM[tier]
  const big = tier === 'van' && o.pallets > VAN_BIG_LOAD.pallets ? VAN_BIG_LOAD.surcharge : 0
  const surcharge = Math.min(...o.bodies.map((b) => BODY_SURCHARGE[b] ?? 0)) + big
  return Math.round((base * (1 + surcharge) * (1 + noise * PRICE_NOISE)) / 10) * 10
}

/** Krótki kurs: większość stawki to opłata za kurs, więc zł/km nic nie mówi. */
export const isFlatPrice = (o: Pick<Offer, 'weightKg' | 'pallets' | 'bodies' | 'estKm'>) => {
  const tier = loadTier(o)
  return o.estKm * RATE_PER_KM[tier] < PER_TRIP[tier]
}

// ── Paliwo ─────────────────────────────────────────────────────────────

/** Cena oleju napędowego, zł/l. */
export const FUEL_PRICE = 6.2
/** Ciągnik z naczepą pali więcej niż solo (model podaje spalanie solo). */
export const TRACTOR_WITH_TRAILER_L100 = 30

/** Spalanie l/100 km pojazdu w danym zestawie (typ × mnożnik marki ze sklepu). */
export function fuelL100(v: Vehicle, withTrailer: boolean): number {
  const m = vehicleModel(v)
  const base = m.cls === 'tractor' && withTrailer ? TRACTOR_WITH_TRAILER_L100 : m.fuelL100
  return Math.round(base * catalogVehicle(v.catalogId).fuel * 10) / 10
}

export interface Fuel {
  km: number
  litres: number
  cost: number
}

export function fuelFor(v: Vehicle, withTrailer: boolean, meters: number): Fuel {
  const km = meters / 1000
  const litres = (km * fuelL100(v, withTrailer)) / 100
  return { km, litres, cost: Math.round(litres * FUEL_PRICE) }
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

export type LedgerKind = 'income' | 'fuel' | 'fixed' | 'lease' | 'fleet' | 'staff' | 'penalty'

export const LEDGER_NAMES: Record<LedgerKind, string> = {
  income: 'Przychody',
  fuel: 'Paliwo',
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
  const sums = { income: 0, fuel: 0, fixed: 0, lease: 0, fleet: 0, staff: 0, penalty: 0, total: 0 }
  for (const e of ledger) {
    if (e.at < since) continue
    sums[e.kind] += e.amount
    sums.total += e.amount
  }
  return sums
}
