import { describe, expect, it } from 'vitest'
import { TOWNS } from '../data/places'
import { haversineM } from './geo'
import { MAX_LIFE_MS, SLOT_MS, activeOffers, marketRate, offerById, slotOffers } from './market'
import { loadTier } from './money'
import { TRAILER_MODELS, VEHICLE_MODELS, cannotCarry } from './vehicles'

const H = 3_600_000
// Wtorek 08.12.2026 i niedziela 13.12.2026, czas lokalny.
const tue = (h: number) => new Date(2026, 11, 8, h).getTime()
const sun = (h: number) => new Date(2026, 11, 13, h).getTime()

/** Oferty opublikowane w ciągu doby od `from`. */
const day = (seed: number, from: number) => {
  const first = Math.floor(from / SLOT_MS)
  return Array.from({ length: (24 * H) / SLOT_MS }, (_, i) => slotOffers(seed, first + i)).flat()
}

describe('giełda', () => {
  it('jest powtarzalna: to samo ziarno i czas dają te same oferty', () => {
    expect(activeOffers(42, tue(10))).toEqual(activeOffers(42, tue(10)))
    expect(activeOffers(42, tue(10)).map((o) => o.id)).not.toEqual(activeOffers(43, tue(10)).map((o) => o.id))
  })

  it('w dzień roboczy ofert jest dużo, w nocy mniej, w niedzielę mało', () => {
    const noon = activeOffers(1, tue(13)).length
    expect(noon).toBeGreaterThan(150)
    // W nocy wiszą głównie oferty wystawione wieczorem na rano.
    expect(activeOffers(1, tue(5)).length).toBeLessThan(noon * 0.7)
    expect(activeOffers(1, sun(13)).length).toBeLessThan(noon / 2)
    expect(marketRate(tue(10))).toBeGreaterThan(marketRate(tue(2)))
  })

  it('oferta jest widoczna tylko od publikacji do wygaśnięcia, a wzięta znika', () => {
    const o = activeOffers(5, tue(10))[0]
    expect(activeOffers(5, o.publishedAt - 1).some((x) => x.id === o.id)).toBe(false)
    expect(activeOffers(5, o.expiresAt).some((x) => x.id === o.id)).toBe(false)
    expect(activeOffers(5, tue(10), new Set([o.id])).some((x) => x.id === o.id)).toBe(false)
    expect(offerById(5, o.id)).toEqual(o)
  })

  it('terminy mają sens: wygasa przed oknem załadunku, rozładunek po załadunku', () => {
    for (const o of day(9, tue(0))) {
      expect(o.expiresAt).toBeGreaterThan(o.publishedAt)
      expect(o.expiresAt - o.publishedAt).toBeLessThanOrEqual(MAX_LIFE_MS)
      expect(o.expiresAt).toBeLessThanOrEqual(o.loadTo - 30 * 60_000)
      expect(o.loadFrom).toBeGreaterThan(o.publishedAt)
      expect(o.loadTo).toBeGreaterThan(o.loadFrom)
      expect(o.deliverBy).toBeGreaterThan(o.loadTo)
      // Zwykłe ładują w godzinach 6–18; pilne (ładunek od ręki) o każdej porze.
      if (o.rush) continue
      const h = new Date(o.loadFrom).getHours()
      expect(h).toBeGreaterThanOrEqual(6)
      expect(h).toBeLessThan(18)
    }
  })

  it('są kursy lokalne (także po mieście), regionalne i krajowe w zgodzie z odległością', () => {
    const offers = day(3, tue(0))
    const share = (r: string) => offers.filter((o) => o.reach === r).length / offers.length
    expect(share('local')).toBeGreaterThan(0.2)
    expect(share('regional')).toBeGreaterThan(0.2)
    expect(share('national')).toBeGreaterThan(0.2)
    expect(offers.some((o) => o.reach === 'local' && o.from.townId === o.to.townId)).toBe(true)
    for (const o of offers) {
      const a = TOWNS.find((t) => t.id === o.from.townId)!
      const b = TOWNS.find((t) => t.id === o.to.townId)!
      const km = haversineM(a.pos, b.pos) / 1000
      if (o.reach === 'local') expect(km).toBeLessThan(30)
      if (o.reach === 'regional') expect(km).toBeGreaterThanOrEqual(30)
      if (o.reach === 'national') expect(km).toBeGreaterThanOrEqual(150)
      if (o.from.townId === o.to.townId) expect(haversineM(o.from.pos, o.to.pos)).toBeGreaterThan(1500)
    }
  })

  it('węzły logistyczne dostają więcej ładunków, niż wynika z liczby mieszkańców', () => {
    const offers = day(4, tue(0))
    const fromTown = (id: string) => offers.filter((o) => o.from.townId === id).length
    // Stryków (ok. 3,5 tys. mieszkańców) ma więcej załadunków niż 60-tysięczne Pabianice.
    expect(fromTown('strykow')).toBeGreaterThan(fromTown('pabianice'))
    expect(fromTown('lodz')).toBeGreaterThan(60)
  })

  it('flota jednego rodzaju ma z czego wybierać: każdy pojazd i naczepa dostaje swoją pulę ofert', () => {
    const offers = day(6, tue(0))
    const caps = [
      ...Object.values(VEHICLE_MODELS).flatMap((m) => (m.capacity ? [{ name: m.name, cap: m.capacity }] : [])),
      ...Object.values(TRAILER_MODELS).map((m) => ({ name: m.name, cap: m.capacity })),
    ]
    for (const { name, cap } of caps) {
      const fits = offers.filter((o) => !cannotCarry(cap, o)).length
      expect(fits, name).toBeGreaterThan(150)
    }
    // Busy to start gry: co czwarta oferta to drobny ładunek, który mieści się w busie.
    const vans = offers.filter((o) => loadTier(o) === 'van')
    expect(vans.length / offers.length).toBeGreaterThan(0.2)
    // Drobne ładunki jeżdżą głównie blisko.
    expect(vans.filter((o) => o.reach === 'national').length / vans.length).toBeLessThan(0.25)
  })
})

describe('pilne oferty na giełdzie', () => {
  const slots = Array.from({ length: (24 * H) / SLOT_MS }, (_, i) => Math.floor(tue(0) / SLOT_MS) + i)
  it('kilka procent giełdy, o każdej porze, załadunek od ręki, krótko wiszą, dopłata w stawce', () => {
    const all = slots.flatMap((s) => slotOffers(31, s))
    const rush = all.filter((o) => o.rush)
    expect(rush.length / all.length).toBeGreaterThan(0.01)
    expect(rush.length / all.length).toBeLessThan(0.1)
    for (const o of rush) {
      expect(o.loadFrom - o.publishedAt).toBeLessThanOrEqual(2.75 * H)
      expect(o.expiresAt - o.publishedAt).toBeLessThanOrEqual(H)
      expect(o.rush!).toBeGreaterThanOrEqual(50)
      expect(o.rush!).toBeLessThan(o.price)
      expect(offerById(31, o.id)).toEqual(o)
    }
  })
})
