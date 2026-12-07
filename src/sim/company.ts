import type { DailyTotals } from './stats'
import { dayKey } from './stats'
import type { VehicleClass } from './vehicles'

/**
 * Rozwój firmy: zaufanie banku (na co da leasing) i dostęp do giełdy. Wszystko liczone z historii firmy
 * (sumy dzienne, wiek firmy, saldo), jak reszta gry z czasu, bez osobnych liczników.
 *
 * Realia (docs/rozwoj.md): nowa firma bez historii dostaje leasing zwykle tylko na pojazdy do 3,5 t,
 * do ok. 150–300 tys. zł netto, z wyższą wpłatą; na ciągniki leasingodawcy chcą 6–12 miesięcy stażu.
 * W grze (czas 1:1) staż jest skrócony do dni, a resztę „historii” dają dostarczone zlecenia i obrót.
 * Progi wstępne, do strojenia w trakcie grania.
 */

const DAY = 24 * 3_600_000

export interface CompanyStats {
  /** Dni od założenia firmy. */
  ageDays: number
  /** Dostarczone zlecenia, od początku. */
  delivered: number
  /** Przychód ze zleceń z ostatnich 30 dni (zł). */
  revenue30: number
  balance: number
}

export function companyStats(daily: DailyTotals, foundedAt: number, now: number, balance: number): CompanyStats {
  let delivered = 0
  for (const day of Object.values(daily)) delivered += day.orders ?? 0
  const recent = new Set<string>()
  for (let i = 0; i < 30; i++) recent.add(dayKey(now - i * DAY))
  let revenue30 = 0
  for (const k of recent) revenue30 += daily[k]?.income ?? 0
  return { ageDays: Math.max(0, (now - foundedAt) / DAY), delivered, revenue30, balance }
}

/** Wymaganie (do pokazania postępu): ile jest, ile trzeba. */
export interface Requirement {
  label: string
  have: number
  need: number
  /** Jak pokazać liczby: dni, sztuki, złote. */
  unit: 'days' | 'count' | 'money'
}

export const reqMet = (r: Requirement) => r.have >= r.need

interface Needs {
  days: number
  delivered: number
  revenue30: number
}

function requirements(s: CompanyStats, n: Needs): Requirement[] {
  return [
    { label: 'Wiek firmy', have: s.ageDays, need: n.days, unit: 'days' },
    { label: 'Dostarczone zlecenia', have: s.delivered, need: n.delivered, unit: 'count' },
    { label: 'Przychód z 30 dni', have: s.revenue30, need: n.revenue30, unit: 'money' },
    { label: 'Saldo nieujemne', have: s.balance, need: 0, unit: 'money' },
  ]
}

// ── Bank: leasing ──────────────────────────────────────────────────────

export type BankLevel = 1 | 2 | 3

export interface BankTier {
  level: BankLevel
  name: string
  /** Na jakie pojazdy bank da leasing (naczepy razem z ciągnikami). */
  classes: VehicleClass[]
  /** Najwyżej tyle może być do spłaty we wszystkich leasingach naraz (zł). */
  limit: number
  /** Ile trzeba mieć, żeby bank przyznał ten poziom (poziom 1 jest od startu). */
  needs: Needs
}

export const BANK_TIERS: BankTier[] = [
  { level: 1, name: 'Nowa firma', classes: ['van'], limit: 300_000, needs: { days: 0, delivered: 0, revenue30: 0 } },
  { level: 2, name: 'Firma z historią', classes: ['van', 'rigid'], limit: 1_200_000, needs: { days: 14, delivered: 60, revenue30: 30_000 } },
  { level: 3, name: 'Stały klient banku', classes: ['van', 'rigid', 'tractor'], limit: 4_000_000, needs: { days: 45, delivered: 250, revenue30: 120_000 } },
]

export const bankTier = (level: BankLevel) => BANK_TIERS[level - 1]

/** Na co leasing, po ludzku. */
export const LEASE_CLASS_NAMES: Record<VehicleClass, string> = { van: 'busy (kat. B)', rigid: 'solówki (kat. C)', tractor: 'ciągniki i naczepy (kat. C+E)' }

/** Wymagania poziomu banku (z saldem nieujemnym w chwili przyznania). */
export const bankRequirements = (s: CompanyStats, level: BankLevel) => requirements(s, bankTier(level).needs)

/**
 * Poziom banku: najwyższy, którego wymagania firma spełnia teraz albo spełniła wcześniej (`reached`),
 * nie niższy niż `floor` scenariusza. Bank nie odbiera poziomu po gorszym miesiącu.
 */
export function bankLevel(s: CompanyStats, reached: BankLevel, floor: BankLevel = 1): BankLevel {
  let level = Math.max(reached, floor) as BankLevel
  for (const t of BANK_TIERS) if (t.level > level && bankRequirements(s, t.level).every(reqMet)) level = t.level
  return level
}

/** Klasa pojazdu, na którą trzeba poziomu banku; naczepy jak ciągniki. */
export const leaseClass = (unit: 'vehicle' | 'trailer', cls: VehicleClass | null): VehicleClass => (unit === 'trailer' ? 'tractor' : cls!)

/** Najniższy poziom banku, który da leasing na tę klasę. */
export const levelFor = (cls: VehicleClass): BankLevel => BANK_TIERS.find((t) => t.classes.includes(cls))!.level

/**
 * Czemu bank nie da leasingu (null = da): klasa pojazdu ponad poziom albo przekroczony limit.
 * `owed`: ile już jest do spłaty w leasingach, `financed`: ile finansuje nowa umowa (cena − wpłata).
 */
export function leaseRefusal(level: BankLevel, cls: VehicleClass, owed: number, financed: number): string | null {
  const t = bankTier(level)
  if (!t.classes.includes(cls)) return `leasing na ten pojazd dopiero od poziomu ${levelFor(cls)} („${bankTier(levelFor(cls)).name}”)`
  if (owed + financed > t.limit) return `przekroczony limit leasingu (${Math.round(t.limit / 1000)} tys. zł do spłaty naraz)`
  return null
}

// ── Giełda ─────────────────────────────────────────────────────────────

/** Ile trzeba mieć, żeby giełda przyjęła firmę (weryfikacja przewoźnika). */
export const MARKET_NEEDS: Needs = { days: 7, delivered: 25, revenue30: 10_000 }

/**
 * Abonament giełdy na miesiąc (zł). Szacunek: Trans.eu dla przewoźnika ok. 125 EUR / mies. (PricingSaaS),
 * pakiet dla spedycji 769 zł netto (FAQ Trans.eu, 2026).
 */
export const MARKET_FEE_MONTH = 550

export const marketRequirements = (s: CompanyStats) => requirements(s, MARKET_NEEDS)

/** Abonament giełdy za dobę (naliczany o północy, jak koszty floty). */
export const MARKET_FEE_DAY = (MARKET_FEE_MONTH * 12) / 365.25

/** Abonament za odcinek od `from` do `to`, licząc od wykupienia `since` (null = bez abonamentu). */
export function marketFee(since: number | null, from: number, to: number): number {
  if (since === null || since >= to) return 0
  return (MARKET_FEE_DAY * (to - Math.max(from, since))) / DAY
}
