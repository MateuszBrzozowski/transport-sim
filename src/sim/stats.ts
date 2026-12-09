import type { LedgerEntry, LedgerKind } from './money'
import type { Order } from './types'

/**
 * Statystyki do Finansów: sumy operacji po dniach (zapisywane, bo księga operacji jest przycinana)
 * i zestawienia po dniach, tygodniach albo miesiącach.
 */

/**
 * Jeden dzień: sumy operacji wg rodzaju (zł) i dostarczone zlecenia (`orders`, z tego spóźnione `late`,
 * `km` kursów z ładunkiem). Zlecenia liczymy tu, bo zamknięte zlecenia są z czasem usuwane z zapisu.
 */
export type DayTotals = Partial<Record<LedgerKind | 'orders' | 'late' | 'km', number>>
/** Klucz to dzień w czasie lokalnym, „2026-12-07”. */
export type DailyTotals = Record<string, DayTotals>

/**
 * Dzień, do którego należy operacja. Koszty stałe (raty, ubezpieczenie, pensje) księgujemy dokładnie o północy
 * za dobę, która właśnie minęła, więc operacja o 00:00:00 należy do dnia poprzedniego.
 */
export function dayKey(at: number): string {
  const d = new Date(at - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Który to dzień gry: dzień założenia firmy to 1, każda północ dodaje jeden (dni kalendarzowe). */
export function gameDay(foundedAt: number, now: number): number {
  const midnight = (t: number) => {
    const d = new Date(t)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  // Zaokrąglenie: doba przy zmianie czasu ma 23 albo 25 h.
  return Math.max(1, Math.round((midnight(now) - midnight(foundedAt)) / 86_400_000) + 1)
}

/** Dopisuje operacje do sum dziennych (nowy obiekt). */
export function addToDaily(daily: DailyTotals, entries: LedgerEntry[]): DailyTotals {
  if (!entries.length) return daily
  const next = { ...daily }
  for (const e of entries) {
    const k = dayKey(e.at)
    const day = { ...next[k] }
    day[e.kind] = (day[e.kind] ?? 0) + e.amount
    next[k] = day
  }
  return next
}

/** Dopisuje dostarczone zlecenia (dzień wg chwili dostawy). */
export function addDelivered(daily: DailyTotals, done: Pick<Order, 'doneAt' | 'lateLoad' | 'lateDelivery' | 'estKm'>[]): DailyTotals {
  if (!done.length) return daily
  const next = { ...daily }
  for (const o of done) {
    if (o.doneAt === undefined) continue
    const k = dayKey(o.doneAt)
    const day = { ...next[k] }
    day.orders = (day.orders ?? 0) + 1
    if (o.lateLoad || o.lateDelivery) day.late = (day.late ?? 0) + 1
    day.km = (day.km ?? 0) + o.estKm
    next[k] = day
  }
  return next
}

export type PeriodUnit = 'day' | 'week' | 'month'

export interface Period {
  start: number
  end: number
  /** Krótki opis na osi, np. „7.12”, „tydz. 30.11”, „gru”. */
  label: string
  /** Pełny opis do podpowiedzi i tabeli. */
  title: string
}

const startOf = (t: number, unit: PeriodUnit): Date => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  if (unit === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  if (unit === 'month') d.setDate(1)
  return d
}

const step = (d: Date, unit: PeriodUnit, n: number): Date => {
  const x = new Date(d)
  if (unit === 'day') x.setDate(x.getDate() + n)
  else if (unit === 'week') x.setDate(x.getDate() + 7 * n)
  else x.setMonth(x.getMonth() + n)
  return x
}

const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']
const MONTHS_FULL = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień']
const dm = (d: Date) => `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`

/** Ostatnie `count` okresów do chwili `now` włącznie (najstarszy pierwszy; ostatni jest w toku). */
export function periods(now: number, unit: PeriodUnit, count: number): Period[] {
  const cur = startOf(now, unit)
  const list: Period[] = []
  for (let i = count - 1; i >= 0; i--) {
    const s = step(cur, unit, -i)
    const e = step(s, unit, 1)
    const last = new Date(e.getTime() - 1)
    const label = unit === 'day' ? dm(s) : unit === 'week' ? dm(s) : MONTHS[s.getMonth()]
    const title =
      unit === 'day'
        ? s.toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' })
        : unit === 'week'
          ? `tydzień ${dm(s)}–${dm(last)}`
          : `${MONTHS_FULL[s.getMonth()]} ${s.getFullYear()}`
    list.push({ start: s.getTime(), end: e.getTime(), label, title })
  }
  return list
}

export interface PeriodStats {
  period: Period
  income: number
  fuel: number
  /** e-TOLL, serwis i opony. */
  road: number
  /** Ubezpieczenie (ledger „fixed”). */
  insurance: number
  lease: number
  staff: number
  penalty: number
  /** Zakup i sprzedaż pojazdów: poza wynikiem operacyjnym, pokazujemy osobno. */
  fleet: number
  /** Koszty działalności (dodatnia liczba): paliwo, drogi i serwis, ubezpieczenie, leasing, kierowcy, kary. */
  costs: number
  /** Przychody − koszty działalności (bez zakupów i sprzedaży floty). */
  result: number
  delivered: number
  late: number
  /** Km kursów z ładunkiem (z ofert), dla zł/km. */
  loadedKm: number
}

/** Zestawienie okresów z sum dziennych. */
export function periodStats(daily: DailyTotals, list: Period[]): PeriodStats[] {
  return list.map((period) => {
    const sum: Required<DayTotals> = { income: 0, fuel: 0, road: 0, fixed: 0, lease: 0, fleet: 0, staff: 0, penalty: 0, orders: 0, late: 0, km: 0 }
    // Dzień należy do okresu, jeśli jego początek jest w okresie (okresy zaczynają się o północy).
    for (let d = new Date(period.start); d.getTime() < period.end; d.setDate(d.getDate() + 1)) {
      const day = daily[dayKey(d.getTime() + 1)]
      if (!day) continue
      for (const k of Object.keys(day) as (keyof DayTotals)[]) sum[k] += day[k] ?? 0
    }
    const costs = -(sum.fuel + sum.road + sum.fixed + sum.lease + sum.staff + sum.penalty)
    return {
      period,
      income: sum.income,
      fuel: -sum.fuel,
      road: -sum.road,
      insurance: -sum.fixed,
      lease: -sum.lease,
      staff: -sum.staff,
      penalty: -sum.penalty,
      fleet: sum.fleet,
      costs,
      result: sum.income - costs,
      delivered: sum.orders,
      late: sum.late,
      loadedKm: sum.km,
    }
  })
}

/** Zmiana względem poprzedniego okresu w procentach (null, gdy nie ma z czym porównać). */
export function changePct(cur: number, prev: number): number | null {
  if (!prev) return null
  return ((cur - prev) / Math.abs(prev)) * 100
}
