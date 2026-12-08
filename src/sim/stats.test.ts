import { describe, expect, it } from 'vitest'
import type { LedgerEntry } from './money'
import { addDelivered, addToDaily, changePct, dayKey, gameDay, periodStats, periods } from './stats'

const at = (d: number, h = 12, m = 0) => new Date(2026, 11, d, h, m).getTime()
const e = (t: number, amount: number, kind: LedgerEntry['kind']): LedgerEntry => ({ at: t, amount, kind, text: '' })

describe('sumy dzienne', () => {
  it('operacja o północy należy do dnia, który się skończył (koszty stałe za dobę)', () => {
    expect(dayKey(at(7, 0))).toBe('2026-12-06')
    expect(dayKey(at(7, 0) + 1)).toBe('2026-12-07')
    expect(dayKey(at(7, 23, 59))).toBe('2026-12-07')
  })

  it('sumuje wg dnia i rodzaju, nie zmienia wejścia', () => {
    const empty = {}
    const d = addToDaily(empty, [e(at(7, 10), 1000, 'income'), e(at(7, 15), 500, 'income'), e(at(7, 16), -200, 'fuel'), e(at(8, 0), -300, 'lease')])
    expect(empty).toEqual({})
    expect(d['2026-12-07']).toEqual({ income: 1500, fuel: -200, lease: -300 })
  })

  it('dostarczone zlecenia: liczba, spóźnione, km', () => {
    const d = addDelivered({}, [
      { doneAt: at(7, 10), lateLoad: false, lateDelivery: false, estKm: 100 },
      { doneAt: at(7, 20), lateLoad: true, lateDelivery: false, estKm: 50 },
    ])
    expect(d['2026-12-07']).toEqual({ orders: 2, late: 1, km: 150 })
  })
})

describe('okresy', () => {
  it('ostatnie 3 tygodnie od poniedziałku, bieżący na końcu', () => {
    const list = periods(at(9), 'week', 3)
    expect(list.map((p) => p.label)).toEqual(['23.11', '30.11', '7.12'])
    expect(list[2].start).toBe(new Date(2026, 11, 7).getTime())
    expect(list[2].end).toBe(new Date(2026, 11, 14).getTime())
  })

  it('miesiące i dni', () => {
    expect(periods(at(9), 'month', 2).map((p) => p.label)).toEqual(['lis', 'gru'])
    expect(periods(at(9), 'day', 2).map((p) => p.label)).toEqual(['8.12', '9.12'])
  })

  it('zestawienie: wynik bez zakupów floty, koszty dodatnie, zlecenia z sum dziennych', () => {
    let d = addToDaily({}, [
      e(at(7, 10), 2000, 'income'),
      e(at(7, 11), -300, 'fuel'),
      e(at(8, 0), -500, 'lease'), // rata za 7.12
      e(at(8, 0), -100, 'fixed'),
      e(at(8, 0), -375, 'staff'),
      e(at(7, 12), -100_000, 'fleet'),
      e(at(14, 10), 900, 'income'), // następny tydzień
    ])
    d = addDelivered(d, [{ doneAt: at(7, 10), lateLoad: false, lateDelivery: true, estKm: 120 }])
    const [w1, w2] = periodStats(d, periods(at(14), 'week', 2))
    expect(w1).toMatchObject({ income: 2000, fuel: 300, lease: 500, insurance: 100, staff: 375, costs: 1275, result: 725, fleet: -100_000 })
    expect(w1).toMatchObject({ delivered: 1, late: 1, loadedKm: 120 })
    expect(w2).toMatchObject({ income: 900, result: 900, delivered: 0 })
  })

  it('zmiana procentowa', () => {
    expect(changePct(150, 100)).toBe(50)
    expect(changePct(-50, -100)).toBe(50)
    expect(changePct(10, 0)).toBe(null)
  })
})

describe('dzień gry', () => {
  it('dzień założenia to 1, nowy dzień od północy', () => {
    expect(gameDay(at(8, 23, 50), at(8, 23, 59))).toBe(1)
    expect(gameDay(at(8, 23, 50), at(9, 0, 1))).toBe(2)
    expect(gameDay(at(1, 6), at(15, 5))).toBe(15)
  })

  it('zmiana czasu nie przesuwa licznika', () => {
    const t = (m: number, d: number) => new Date(2026, m, d, 12).getTime()
    expect(gameDay(t(2, 28), t(2, 30))).toBe(3)
    expect(gameDay(t(9, 24), t(9, 26))).toBe(3)
  })
})
