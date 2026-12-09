import { nextMidnight } from './money'
import type { Finance, Lease, Trailer, Vehicle } from './types'
import { type VehicleClass, vehicleModel } from './vehicles'

/**
 * Własność pojazdów i naczep: zakup za gotówkę albo w leasingu, ubezpieczenie, wartość przy sprzedaży, numery boczne.
 * Wszystko liczone z czasu (koszty dobowe naliczane o północy, rata leasingu proporcjonalnie do czasu), jak reszta gry.
 * Kwoty orientacyjne, źródła w docs/pojazdy.md („Sklep”).
 */

const DAY = 24 * 3_600_000
const YEAR = 365.25 * DAY
/** Miesiąc umowy leasingu (średnio). */
export const MONTH = YEAR / 12

// ── Leasing ────────────────────────────────────────────────────────────

/**
 * Oprocentowanie leasingu, rocznie. Szacunek: WIBOR 3M ok. 5% (2025, w dół w 2026) + marża leasingodawcy ok. 3%.
 */
export const LEASE_RATE = 0.08
/** Wpłata własna (część ceny). 5% ułatwia pierwszy zakup na starcie firmy; domyślnie 10% (`DEFAULT_LEASE`). */
export const LEASE_DOWN_OPTIONS = [0.05, 0.1, 0.2, 0.3]
/** Okres umowy w miesiącach. */
export const LEASE_MONTHS_OPTIONS = [36, 48, 60]
/** Wykup na koniec umowy (część ceny). */
export const LEASE_BUYOUT = 0.01

/** Ta sama data i godzina `n` miesięcy później (koniec umowy). */
export function addMonths(t: number, n: number): number {
  const d = new Date(t)
  d.setMonth(d.getMonth() + n)
  return d.getTime()
}

export interface LeaseChoice {
  down: number
  months: number
}

export const DEFAULT_LEASE: LeaseChoice = { down: 0.1, months: 60 }

/**
 * Warunki leasingu dla ceny `price`: rata miesięczna (annuitet), tak żeby po `months` ratach do spłaty został wykup.
 */
export function leaseTerms(price: number, choice: LeaseChoice, since: number): Lease {
  const down = Math.round(price * choice.down)
  const buyout = Math.round(price * LEASE_BUYOUT)
  const r = LEASE_RATE / 12
  const n = choice.months
  const financed = price - down
  const pvBuyout = buyout / (1 + r) ** n
  const monthly = Math.round(((financed - pvBuyout) * r) / (1 - (1 + r) ** -n))
  return { down, months: n, rate: LEASE_RATE, monthly, buyout, endsAt: addMonths(since, n) }
}

/** Ile jeszcze trzeba spłacić (kapitał + wykup), gdyby zamknąć leasing w chwili `t` (np. przy sprzedaży). */
export function leasePayoff(price: number, lease: Lease, since: number, t: number): number {
  if (t >= lease.endsAt) return lease.buyout
  const r = lease.rate / 12
  const k = Math.max(0, (t - since) / MONTH)
  const financed = price - lease.down
  const grow = (1 + r) ** k
  return Math.max(lease.buyout, Math.round(financed * grow - (lease.monthly * (grow - 1)) / r))
}

/** Całkowity koszt leasingu: wpłata + raty + wykup. */
export const leaseTotal = (l: Lease) => l.down + l.monthly * l.months + l.buyout

// ── Ubezpieczenie ──────────────────────────────────────────────────────

/**
 * OC rocznie, zł. Ciągnik: ok. 5 tys. zł (składka symulowana Warty 2025: ok. 1,05 mld zł na 211 tys. ciągników).
 * Pozostałe: szacunek.
 */
export const OC_YEAR: Record<VehicleClass | 'trailer', number> = { van: 1_500, rigid: 4_000, tractor: 5_000, trailer: 400 }
/** AC rocznie jako część wartości (ok. 2,5% wg bankier.pl, dla osobówek; dla ciężarówek szacunek). */
export const AC_RATE = 0.025

/** Jednostka floty, która kosztuje: pojazd albo naczepa. */
export type Unit = { kind: 'vehicle'; unit: Vehicle } | { kind: 'trailer'; unit: Trailer }

const unitClass = (u: Unit): VehicleClass | 'trailer' => (u.kind === 'trailer' ? 'trailer' : vehicleModel(u.unit).cls)

/** Ubezpieczenie OC + AC, zł za dobę, dla klasy i ceny. */
export const insuranceDayFor = (cls: VehicleClass | 'trailer', price: number) => (OC_YEAR[cls] + AC_RATE * price) / (YEAR / DAY)

/** Ubezpieczenie OC + AC jednostki, zł za dobę. */
export const insuranceDay = (u: Unit) => insuranceDayFor(unitClass(u), u.unit.finance.price)

/** Rata leasingu, zł za dobę (0, gdy bez leasingu). */
/** Rata miesięczna w przeliczeniu na dobę (tak naliczamy raty o północy). */
export const monthlyPerDay = (monthly: number) => (monthly * 12) / (YEAR / DAY)

export const leaseDay = (f: Finance) => (f.lease ? monthlyPerDay(f.lease.monthly) : 0)

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

/** Koszty jednostki za okres [from, to): ubezpieczenie i rata leasingu (do końca umowy). */
export function unitCosts(u: Unit, from: number, to: number): { insurance: number; lease: number } {
  const f = u.unit.finance
  const insured = overlap(from, to, f.since, Infinity) / DAY
  const leased = f.lease ? overlap(from, to, f.since, f.lease.endsAt) / DAY : 0
  return { insurance: insuranceDay(u) * insured, lease: leaseDay(f) * leased }
}

export interface FleetCharge {
  at: number
  insurance: number
  lease: number
}

/** Koszty floty o każdej północy po `paidUntil` (za czas od poprzedniego rozliczenia). Liczone z czasu, jak koszty stałe. */
export function fleetCharges(units: Unit[], paidUntil: number, now: number): { charges: FleetCharge[]; paidUntil: number } {
  const charges: FleetCharge[] = []
  let from = paidUntil
  for (let m = nextMidnight(from); m <= now; m = nextMidnight(m)) {
    let insurance = 0
    let lease = 0
    for (const u of units) {
      const c = unitCosts(u, from, m)
      insurance += c.insurance
      lease += c.lease
    }
    charges.push({ at: m, insurance: Math.round(insurance), lease: Math.round(lease) })
    from = m
  }
  return { charges, paidUntil: from }
}

/** Koszty floty za dobę w chwili `t` (do podsumowania w Finansach). */
export function fleetDaily(units: Unit[], t: number): { insurance: number; lease: number } {
  let insurance = 0
  let lease = 0
  for (const u of units) {
    if (u.unit.finance.since > t) continue
    insurance += insuranceDay(u)
    if (u.unit.finance.lease && t < u.unit.finance.lease.endsAt) lease += leaseDay(u.unit.finance)
  }
  return { insurance: Math.round(insurance), lease: Math.round(lease) }
}

// ── Sprzedaż ───────────────────────────────────────────────────────────

/** Nowy pojazd traci od razu ok. 20%, potem ok. 15% rocznie; nie mniej niż 20% ceny. */
const FIRST_DROP = 0.8
const YEARLY_KEEP = 0.85
const FLOOR = 0.2

/**
 * Wartość rynkowa (cena, za którą sprzedamy). Szacunek: DAF XF 480 z 2024 r. z przebiegiem 214 tys. km
 * za ok. 73 tys. EUR wobec ok. 115 tys. EUR nowego daje ok. 63% po 1,5 roku.
 */
export function marketValue(f: Finance, t: number): number {
  const years = Math.max(0, t - f.since) / YEAR
  return Math.round(f.price * Math.max(FLOOR, FIRST_DROP * YEARLY_KEEP ** years))
}

export interface SaleTerms {
  value: number
  /** Do spłaty leasingodawcy przy sprzedaży (0, gdy bez leasingu). */
  payoff: number
  /** Na konto: wartość minus spłata (może być ujemne). */
  net: number
}

export function saleTerms(f: Finance, t: number): SaleTerms {
  const value = marketValue(f, t)
  const payoff = f.lease && t < f.lease.endsAt ? leasePayoff(f.price, f.lease, f.since, t) : 0
  return { value, payoff, net: value - payoff }
}

// ── Numery boczne ──────────────────────────────────────────────────────

/** Przedziały numerów bocznych: busy 1xx, solówki 2xx, ciągniki 3xx, naczepy 5xx. */
export const SIDE_NO_BASE: Record<VehicleClass | 'trailer', number> = { van: 100, rigid: 200, tractor: 300, trailer: 500 }

/** Pierwszy wolny numer boczny w przedziale klasy (101, 102…; po 199 dalej 1100, 1101…). */
export function nextSideNo(cls: VehicleClass | 'trailer', taken: Set<string>): string {
  const base = SIDE_NO_BASE[cls]
  for (let n = base + 1; n < base + 100; n++) if (!taken.has(String(n))) return String(n)
  for (let n = base * 10 + 1; ; n++) if (!taken.has(String(n))) return String(n)
}

// ── Zakup i dostawa ────────────────────────────────────────────────────

/** Czas dostawy nowego pojazdu do bazy. Na razie od ręki; mechanika gotowa na dłuższy czas (np. zależny od modelu). */
export const DELIVERY_MS = 0

/** Pojazd albo naczepa kupione, ale jeszcze nie w bazie: płacimy za nie od zakupu, nie da się ich używać. */
export type Delivery = Unit & { readyAt: number }

export type Payment = { kind: 'cash' } | { kind: 'lease'; choice: LeaseChoice }

/** Własność dla zakupu w chwili `t`: cena, leasing i to, co trzeba zapłacić od razu. */
export function purchase(price: number, payment: Payment, t: number): { finance: Finance; upfront: number } {
  if (payment.kind === 'cash') return { finance: { price, since: t, lease: null }, upfront: price }
  const lease = leaseTerms(price, payment.choice, t)
  return { finance: { price, since: t, lease }, upfront: lease.down }
}
