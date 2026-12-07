import { describe, expect, it } from 'vitest'
import { ADS_MAX_LIFE_MS, ADS_SLOT_MS, activeAds, adById, slotAds } from './ads'
import { offerById } from './market'
import { loadTier } from './money'

const H = 3_600_000
// Wtorek 8 grudnia 2026, 10:00.
const T0 = new Date(2026, 11, 8, 10).getTime()

const day = (seed: number) => {
  const first = Math.floor(T0 / ADS_SLOT_MS)
  return Array.from({ length: (24 * H) / ADS_SLOT_MS }, (_, i) => slotAds(seed, first + i)).flat()
}

describe('ogłoszenia', () => {
  it('wynikają z ziarna i czasu; id i numery nie mylą się z giełdą', () => {
    const a = activeAds(5, T0)
    expect(activeAds(5, T0)).toEqual(a)
    expect(a.length).toBeGreaterThan(300)
    const one = a[0]
    expect(one.id.startsWith('a')).toBe(true)
    expect(one.no).toBeGreaterThanOrEqual(100_000)
    expect(adById(5, one.id)).toEqual(one)
    expect(offerById(5, one.id)).toEqual(one)
    expect(one.source).toBe('ads')
    expect(one.poster).toBeTruthy()
  })
  it('głównie busy, reszta solówki; bez zestawów naczepowych', () => {
    const ads = day(11)
    const tiers = ads.map((o) => loadTier(o))
    const vans = tiers.filter((t) => t === 'van').length / ads.length
    expect(vans).toBeGreaterThan(0.5)
    expect(ads.every((o) => !o.bodies.some((b) => ['tank', 'silo', 'lowbed'].includes(b)))).toBe(true)
  })
  it('przewaga kursów lokalnych i regionalnych', () => {
    const ads = day(12)
    const far = ads.filter((o) => o.reach === 'national').length / ads.length
    expect(far).toBeLessThan(0.2)
  })
  it('wiszą dłużej niż giełda (do 3 dni) i znikają przed końcem okna załadunku', () => {
    const ads = day(13)
    expect(ads.every((o) => o.expiresAt - o.publishedAt <= ADS_MAX_LIFE_MS)).toBe(true)
    expect(ads.every((o) => o.expiresAt <= o.loadTo)).toBe(true)
    const long = ads.filter((o) => o.expiresAt - o.publishedAt > 24 * H).length
    expect(long).toBeGreaterThan(0)
  })
  it('załadunek w dzień: okno kończy się najpóźniej o 20:00', () => {
    const ok = (o: { loadFrom: number; loadTo: number }) => o.loadTo - o.loadFrom <= 2 * H || o.loadTo <= new Date(o.loadFrom).setHours(20, 0, 0, 0)
    expect(day(14).every(ok)).toBe(true)
  })
})
