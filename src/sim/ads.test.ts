import { describe, expect, it } from 'vitest'
import { ADS_MAX_LIFE_MS, ADS_SLOT_MS, activeAds, adById, slotAds } from './ads'
import { townById } from '../data/places'
import { haversineM } from './geo'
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

describe('ogłoszenia z okolic bazy i pojazdów', () => {
  const km = (a: [number, number], b: [number, number]) => haversineM(a, b) / 1000
  const kutno = townById('kutno').pos
  it('w okolicach bazy jest dużo ogłoszeń; każde da się odtworzyć z id', () => {
    const all = activeAds(3, T0, new Set(), { base: 'kutno', vehicles: [] })
    const near = all.filter((o) => km(o.from.pos, kutno) <= 50)
    const without = activeAds(3, T0).filter((o) => km(o.from.pos, kutno) <= 50)
    expect(near.length).toBeGreaterThan(40)
    expect(near.length).toBeGreaterThan(4 * Math.max(1, without.length))
    for (const o of near.slice(0, 20)) expect(offerById(3, o.id)).toEqual(o)
  })
  it('przy pojeździe: załadunek w okolicy, część kursów w stronę bazy', () => {
    const all = activeAds(4, T0, new Set(), { base: 'kutno', vehicles: ['gdansk'] }).filter((o) => o.id.startsWith('av'))
    const gdansk = townById('gdansk').pos
    expect(all.length).toBeGreaterThan(20)
    expect(all.every((o) => km(o.from.pos, gdansk) <= 45)).toBe(true)
    const home = all.filter((o) => km(o.to.pos, kutno) <= 35).length / all.length
    expect(home).toBeGreaterThan(0.2)
    for (const o of all.slice(0, 10)) expect(adById(4, o.id)).toEqual(o)
  })
  it('busowe do 10 palet: część tylko dla busa z plandeką (ponad 5 palet)', () => {
    const vans = activeAds(5, T0).filter((o) => loadTier(o) === 'van')
    expect(vans.every((o) => o.pallets <= 10)).toBe(true)
    const big = vans.filter((o) => o.pallets > 5).length / vans.length
    expect(big).toBeGreaterThan(0.03)
    expect(big).toBeLessThan(0.3)
  })
})
