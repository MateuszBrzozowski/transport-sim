import { describe, expect, it } from 'vitest'
import { fmtMoney, fmtMoneyCompact, fmtWeekday, plural, timeRange } from './format'

// Niedziela 6 grudnia 2026, 20:00.
const NOW = new Date(2026, 11, 6, 20).getTime()
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).getTime()

describe('timeRange (filtr załadunku)', () => {
  it('jutro od 6:00 do końca doby', () => {
    expect(timeRange(NOW, 1, '06:00', '')).toEqual([at(7, 6), at(8, 0)])
  })
  it('dziś cały dzień', () => {
    expect(timeRange(NOW, 0, '', '')).toEqual([at(6, 0), at(7, 0)])
  })
  it('„do” przed „od” wypada następnego dnia', () => {
    expect(timeRange(NOW, 1, '22:00', '06:00')).toEqual([at(7, 22), at(8, 6)])
  })
})

describe('dzień tygodnia', () => {
  it('skróty od poniedziałku do niedzieli', () => {
    const days = Array.from({ length: 7 }, (_, i) => fmtWeekday(new Date(2026, 10, 30 + i, 12).getTime()))
    expect(days).toEqual(['pon.', 'wt.', 'śr.', 'czw.', 'pt.', 'sob.', 'niedz.'])
  })
})

describe('odmiana po liczbie', () => {
  it('1 zlecenie, 2–4 zlecenia, 5–21 zleceń, 22 zlecenia', () => {
    const f = (n: number) => plural(n, 'zlecenie', 'zlecenia', 'zleceń')
    expect([1, 2, 4, 5, 12, 13, 21, 22, 0].map(f)).toEqual(['zlecenie', 'zlecenia', 'zlecenia', 'zleceń', 'zleceń', 'zleceń', 'zleceń', 'zlecenia', 'zleceń'])
  })
})

describe('kwoty', () => {
  it('bez „−0 zł” po zaokrągleniu', () => {
    expect(fmtMoney(-0.3)).toBe('0 zł')
    expect(fmtMoney(-0.6)).toBe('−1 zł')
    expect(fmtMoney(0.2, true)).toBe('0 zł')
  })
  it('skrócone na osi', () => {
    expect(fmtMoneyCompact(5000)).toBe('5000')
    expect(fmtMoneyCompact(-20000)).toBe('−20 tys.')
    expect(fmtMoneyCompact(1_250_000)).toBe('1,3 mln')
  })
})
