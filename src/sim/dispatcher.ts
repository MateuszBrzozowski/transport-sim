import type { BankLevel, Requirement } from './company'
import { unloadPhase } from './job'
import type { Vehicle } from './types'

/**
 * Dyspozytor w bazie (docs/rozwoj.md): ile zleceń można ustawić w kolejce jednego pojazdu.
 * Bez dyspozytora pojazd ma jedno zlecenie naraz, czyli gra na bieżąco; dyspozytor (pensja dzienna) pozwala planować
 * z wyprzedzeniem. Kolejne poziomy odblokowuje rozwój firmy, żeby pensja była do udźwignięcia.
 * Powrót do bazy i jazda po naczepę się nie liczą.
 */

export type DispatcherLevel = 1 | 2 | 3 | 4

export interface DispatcherTier {
  level: DispatcherLevel
  name: string
  /** Ile zleceń naraz w kolejce pojazdu (Infinity = bez limitu). */
  slots: number
  wageDay: number
  /** Wymagania: dostarczone zlecenia i poziom banku. */
  needs: { delivered: number; bank: BankLevel }
}

/** Bez dyspozytora: jedno zlecenie na pojazd. */
export const NO_DISPATCHER_SLOTS = 1

/** Pensje względem zysku busa (ok. 200–250 zł na dobę u prawdziwego gracza, model ekonomii). */
export const DISPATCHER_TIERS: DispatcherTier[] = [
  { level: 1, name: 'Dyspozytor na pół etatu', slots: 2, wageDay: 120, needs: { delivered: 1, bank: 1 } },
  { level: 2, name: 'Dyspozytor', slots: 3, wageDay: 220, needs: { delivered: 25, bank: 1 } },
  { level: 3, name: 'Doświadczony dyspozytor', slots: 5, wageDay: 350, needs: { delivered: 0, bank: 2 } },
  { level: 4, name: 'Dział planowania', slots: Infinity, wageDay: 550, needs: { delivered: 0, bank: 3 } },
]

export const dispatcherTier = (level: DispatcherLevel) => DISPATCHER_TIERS[level - 1]

/** Dyspozytor zatrudniony w firmie: poziom, pensja (stała od zatrudnienia) i do kiedy opłacony. */
export interface Dispatcher {
  level: DispatcherLevel
  wageDay: number
  since: number
  paidUntil: number
}

/** Limit zleceń w kolejce pojazdu przy danym dyspozytorze (null = brak). */
export const queueLimit = (d: Pick<Dispatcher, 'level'> | null) => (d ? dispatcherTier(d.level).slots : NO_DISPATCHER_SLOTS)

/**
 * Zlecenia, które zajmują miejsce w kolejce pojazdu w chwili `now`: przydzielone i jeszcze przed rozładunkiem.
 * Zlecenie w trakcie rozładunku już miejsca nie zajmuje, żeby następne dało się przydzielić bez pilnowania co do minuty.
 */
export function queueUsed(v: Pick<Vehicle, 'jobs'>, now: number): number {
  return v.jobs.filter((j) => j.kind === 'order' && (unloadPhase(j)?.startAt ?? Infinity) > now).length
}

/** Czemu do kolejki pojazdu nie da się dodać `adding` zleceń (null = da się). */
export function queueRefusal(v: Pick<Vehicle, 'jobs'>, d: Pick<Dispatcher, 'level'> | null, now: number, adding = 1): string | null {
  const limit = queueLimit(d)
  const used = queueUsed(v, now)
  if (used + adding <= limit) return null
  return d
    ? `kolejka pełna (${used}/${limit}), wyższy poziom dyspozytora da więcej`
    : `kolejka pełna (${used}/${limit}): bez dyspozytora jedno zlecenie naraz`
}

/** Czego brakuje do poziomu (puste = można zatrudnić). */
export function dispatcherMissing(tier: DispatcherTier, delivered: number, bank: BankLevel): string[] {
  const out: string[] = []
  if (delivered < tier.needs.delivered) out.push(`dostarczone zlecenia: ${delivered}/${tier.needs.delivered}`)
  if (bank < tier.needs.bank) out.push(`poziom banku ${tier.needs.bank}`)
  return out
}

/** Wymagania poziomu z postępem (do pasków w Flota → Kierowcy); pomija te spełnione od startu. */
export function dispatcherRequirements(tier: DispatcherTier, delivered: number, bank: BankLevel): Requirement[] {
  const out: Requirement[] = []
  if (tier.needs.delivered > 0) out.push({ label: 'Dostarczone zlecenia', have: delivered, need: tier.needs.delivered, unit: 'count' })
  if (tier.needs.bank > 1) out.push({ label: 'Poziom banku', have: bank, need: tier.needs.bank, unit: 'count' })
  return out
}

/** Poziomy, które firma może teraz zatrudnić. */
export const availableLevels = (delivered: number, bank: BankLevel): DispatcherLevel[] =>
  DISPATCHER_TIERS.filter((t) => dispatcherMissing(t, delivered, bank).length === 0).map((t) => t.level)
