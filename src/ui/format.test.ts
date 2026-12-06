import { describe, expect, it } from 'vitest'
import { fmtWeekday, timeRange } from './format'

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
