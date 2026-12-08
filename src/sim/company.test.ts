import { describe, expect, it } from 'vitest'
import { bankLevel, companyStats, leaseLimit, leaseRefusal, LIMIT_BASE, marketFee, MARKET_FEE_DAY, marketRequirements, reqMet, revenueToFit } from './company'
import { dayKey } from './stats'

const DAY = 24 * 3_600_000
const T0 = new Date(2026, 11, 7, 12).getTime()

describe('companyStats', () => {
  it('wiek firmy, zlecenia od początku, przychód tylko z 30 dni', () => {
    const daily = {
      [dayKey(T0 - 40 * DAY)]: { income: 9_000, orders: 5 },
      [dayKey(T0 - 3 * DAY)]: { income: 2_000, orders: 2 },
      [dayKey(T0)]: { income: 500, orders: 1 },
    }
    const s = companyStats(daily, T0 - 50 * DAY, T0, 100)
    expect(s.ageDays).toBeCloseTo(50)
    expect(s.delivered).toBe(8)
    expect(s.revenue30).toBe(2_500)
    expect(s.revenueTotal).toBe(11_500)
  })

  it('wiek firmy w dniach kalendarzowych, jak dzień gry na górnym pasku', () => {
    const founded = new Date(2026, 11, 1, 20).getTime()
    expect(companyStats({}, founded, new Date(2026, 11, 1, 23).getTime(), 0).ageDays).toBe(0)
    // Dzień 6 rano: pełnych dób od założenia tylko 4,5, ale minęło 5 północy.
    expect(companyStats({}, founded, new Date(2026, 11, 6, 8).getTime(), 0).ageDays).toBe(5)
  })
})

describe('bank', () => {
  const stats = (ageDays: number, delivered: number, revenue30: number, balance = 1000) => ({ ageDays, delivered, revenue30, revenueTotal: revenue30, balance })
  it('poziom rośnie z historią, nie spada i nie jest niższy niż w scenariuszu', () => {
    expect(bankLevel(stats(1, 0, 0), 1)).toBe(1)
    expect(bankLevel(stats(12, 90, 45_000), 1)).toBe(2)
    expect(bankLevel(stats(12, 90, 45_000, -5), 1)).toBe(1)
    expect(bankLevel(stats(1, 0, 0), 2)).toBe(2)
    expect(bankLevel(stats(1, 0, 0), 1, 3)).toBe(3)
    expect(bankLevel(stats(100, 300, 200_000), 1)).toBe(3)
  })
  it('leasing: klasa pojazdu wg poziomu i limit kwoty do spłaty', () => {
    expect(leaseRefusal(1, 300_000, 'van', 0, 100_000)).toBeNull()
    expect(leaseRefusal(1, 300_000, 'rigid', 0, 100_000)).toMatch(/od poziomu 2/)
    expect(leaseRefusal(1, 300_000, 'van', 250_000, 100_000)).toMatch(/limit/)
    expect(leaseRefusal(3, 8_000_000, 'tractor', 0, 500_000)).toBeNull()
  })
  it('limit rośnie z przychodem do pułapu poziomu; scenariusz testowy ma od razu pułap', () => {
    expect(leaseLimit(1, { revenueTotal: 0 })).toBe(LIMIT_BASE)
    expect(leaseLimit(1, { revenueTotal: 10_000 })).toBe(LIMIT_BASE + 100_000)
    expect(leaseLimit(1, { revenueTotal: 1_000_000 })).toBe(750_000)
    expect(leaseLimit(2, { revenueTotal: 1_000_000 })).toBe(2_500_000)
    expect(leaseLimit(3, { revenueTotal: 0 }, true)).toBe(8_000_000)
  })
  it('ile przychodu brakuje do kolejnej umowy', () => {
    expect(revenueToFit(1, 300_000, 200_000, 100_000)).toBe(0)
    expect(revenueToFit(1, 300_000, 200_000, 105_000)).toBe(500)
    expect(revenueToFit(1, 700_000, 700_000, 105_000)).toBeNull()
  })
})

describe('giełda', () => {
  it('wymagania i abonament od chwili wykupienia', () => {
    expect(marketRequirements({ ageDays: 8, delivered: 30, revenue30: 12_000, revenueTotal: 12_000, balance: 0 }).every(reqMet)).toBe(true)
    expect(marketRequirements({ ageDays: 3, delivered: 30, revenue30: 12_000, revenueTotal: 12_000, balance: 0 }).every(reqMet)).toBe(false)
    expect(marketFee(null, T0, T0 + DAY)).toBe(0)
    expect(marketFee(T0 - DAY, T0, T0 + DAY)).toBeCloseTo(MARKET_FEE_DAY)
    expect(marketFee(T0 + DAY / 2, T0, T0 + DAY)).toBeCloseTo(MARKET_FEE_DAY / 2)
  })
})
