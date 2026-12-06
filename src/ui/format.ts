// Formatery tworzymy raz: `toLocaleString` z opcjami za każdym razem buduje nowy i jest wolne
// (przy kilkuset wierszach tabeli to setki milisekund).
const DATE_TIME = new Intl.DateTimeFormat('pl-PL', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const TIME = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' })
const DATE = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit' })
const FULL_DATE = new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
const TONS = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })
const MONEY = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0 })
const RATE = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const fmtDateTime = (ms: number) => DATE_TIME.format(ms)

export const fmtTime = (ms: number) => TIME.format(ms)

/** Odmiana po liczbie: 1 zlecenie, 2 zlecenia, 5 zleceń. */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one
  const d = n % 10
  const t = n % 100
  return d >= 2 && d <= 4 && (t < 12 || t > 14) ? few : many
}
export const countOf = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`

const WEEKDAYS = ['niedz.', 'pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.']
/** Skrót dnia tygodnia, np. „pon.”. */
export const fmtWeekday = (ms: number) => WEEKDAYS[new Date(ms).getDay()]

/** Data z rokiem, np. „06.12.2031” (umowy, zakupy). */
export const fmtDate = (ms: number) => FULL_DATE.format(ms)

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m} min`
}

export const fmtKm = (meters: number) => `${(meters / 1000).toFixed(0)} km`

const dayKey = (ms: number) => {
  const d = new Date(ms)
  return d.getFullYear() * 400 + d.getMonth() * 32 + d.getDate()
}
const DAY = 86_400_000

/** „dziś”, „jutro” albo data, względem chwili `now` (czasu gry). */
export function fmtDay(ms: number, now: number): string {
  if (dayKey(ms) === dayKey(now)) return 'dziś'
  if (dayKey(ms) === dayKey(now + DAY)) return 'jutro'
  if (dayKey(ms) === dayKey(now - DAY)) return 'wczoraj'
  return DATE.format(ms)
}

/** Np. „jutro 08:00”. */
export const fmtWhen = (ms: number, now: number) => `${fmtDay(ms, now)} ${fmtTime(ms)}`

/** Okno czasowe, np. „dziś 08:00–14:00” albo „dziś 18:00 – jutro 02:00”. */
export function fmtWindow(from: number, to: number, now: number): string {
  if (dayKey(from) === dayKey(to)) return `${fmtDay(from, now)} ${fmtTime(from)}–${fmtTime(to)}`
  return `${fmtWhen(from, now)} – ${fmtWhen(to, now)}`
}

export const fmtTons = (kg: number) => `${TONS.format(kg / 1000)} t`

/** Np. „12 450 zł”, „−300 zł”; ze znakiem `+` dla wpływów, gdy `sign`. */
export function fmtMoney(zl: number, sign = false): string {
  // Znak z kwoty po zaokrągleniu: bez „−0 zł”.
  const r = Math.round(zl)
  return `${sign && r > 0 ? '+' : r < 0 ? '−' : ''}${MONEY.format(Math.abs(r))} zł`
}

/** Np. „4,85 zł/km”. */
export const fmtRate = (zlPerKm: number) => `${RATE.format(zlPerKm)} zł/km`

/**
 * Przedział czasu `[od, do)` w dniu `dayOffset` (0 = dziś) między godzinami `from`–`to` („HH:MM”, puste = początek / koniec doby).
 * Gdy „do” jest nie później niż „od”, „do” wypada następnego dnia (np. 22:00–06:00).
 */
export function timeRange(now: number, dayOffset: number, from: string, to: string): [number, number] {
  const at = (hhmm: string, fallback: number) => {
    const d = new Date(now)
    d.setDate(d.getDate() + dayOffset)
    const [h, m] = hhmm ? hhmm.split(':').map(Number) : [fallback, 0]
    d.setHours(h, m, 0, 0)
    return d.getTime()
  }
  const start = at(from, 0)
  let end = at(to, 24)
  if (end <= start) {
    const d = new Date(end)
    d.setDate(d.getDate() + 1)
    end = d.getTime()
  }
  return [start, end]
}

const COMPACT = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })
/** Kwota na osi wykresu: „0”, „500”, „12 tys.”, „1,2 mln”. */
export function fmtMoneyCompact(zl: number): string {
  const a = Math.abs(zl)
  const sign = zl < 0 ? '−' : ''
  if (a >= 1_000_000) return `${sign}${COMPACT.format(a / 1_000_000)} mln`
  if (a >= 10_000) return `${sign}${COMPACT.format(a / 1000)} tys.`
  return `${sign}${MONEY.format(a)}`
}
