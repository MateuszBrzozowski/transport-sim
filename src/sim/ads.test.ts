import { describe, expect, it } from 'vitest'
import { ADS_MAX_LIFE_MS, ADS_SLOT_MS, type RushClass, type StarterVehicle, activeAds, adById, slotAds, slotRushAds, starterOver } from './ads'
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

describe('pilne ogłoszenia (ładunek od ręki)', () => {
  const first = Math.floor(new Date(2026, 11, 8, 0).getTime() / ADS_SLOT_MS)
  const slots = Array.from({ length: (24 * H) / ADS_SLOT_MS }, (_, i) => first + i)
  const rushDay = (seed: number, town: string, cls: RushClass, k = 0) => slots.flatMap((s) => slotRushAds(seed, s, 'kutno', town, cls, k))
  it('każdy pojazd ma swoje, także w bazie: trzy busy w bazie to trzy razy więcej', () => {
    const one = rushDay(21, 'kutno', 'van')
    expect(one.length).toBeGreaterThan(6)
    expect(one.length).toBeLessThan(25)
    const at = new Date(2026, 11, 8, 11).getTime()
    const count = (n: number) =>
      activeAds(21, at, new Set(), { base: 'kutno', vehicles: [], rush: Array.from({ length: n }, () => ({ town: 'kutno', cls: 'van' as const })) }).filter(
        (o) => o.rush,
      ).length
    expect(count(0)).toBe(0)
    expect(count(3)).toBeGreaterThan(count(1))
    expect(slots.flatMap((s) => slotAds(21, s)).some((o) => o.rush)).toBe(false)
  })
  it('pojawiają się o każdej porze, także w nocy', () => {
    const all = [21, 22, 23, 24].flatMap((seed) => rushDay(seed, 'kutno', 'van'))
    const hours = new Set(all.map((o) => new Date(o.publishedAt).getHours()))
    expect([...hours].some((h) => h < 6 || h >= 20)).toBe(true)
  })
  it('większość pasuje do klasy pojazdu', () => {
    const vans = [31, 32, 33].flatMap((seed) => rushDay(seed, 'lodz', 'van'))
    const rigids = [31, 32, 33].flatMap((seed) => rushDay(seed, 'lodz', 'rigid'))
    expect(vans.filter((o) => loadTier(o) === 'van').length / vans.length).toBeGreaterThan(0.6)
    expect(rigids.filter((o) => loadTier(o) !== 'van').length / rigids.length).toBeGreaterThan(0.6)
  })
  it('załadunek za 0,5–2,5 h, wiszą najwyżej godzinę, dopłata 10–40% (wliczona w stawkę)', () => {
    const rush = [...rushDay(22, 'kutno', 'van'), ...rushDay(23, 'lodz', 'rigid', 1)]
    for (const o of rush) {
      expect(o.loadFrom - o.publishedAt).toBeGreaterThanOrEqual(0.5 * H)
      expect(o.loadFrom - o.publishedAt).toBeLessThanOrEqual(2.75 * H)
      expect(o.expiresAt - o.publishedAt).toBeLessThanOrEqual(H)
      expect(o.expiresAt).toBeLessThanOrEqual(o.loadTo)
      const base = o.price - o.rush!
      expect(o.rush!).toBeGreaterThanOrEqual(Math.min(50, base * 0.1) - 10)
      expect(o.rush!).toBeLessThanOrEqual(Math.max(50, base * 0.4) + 10)
    }
  })
  it('każde da się odtworzyć z id', () => {
    const rush = [...rushDay(24, 'plock', 'rigid', 2), ...rushDay(24, 'kutno', 'any')]
    expect(rush.length).toBeGreaterThan(0)
    for (const o of rush) {
      expect(adById(24, o.id)).toEqual(o)
      expect(offerById(24, o.id)).toEqual(o)
    }
  })
})

describe('rozruch firmy (krótkie kursy lokalne na start)', () => {
  const t0 = new Date(2026, 11, 8, 19, 7).getTime()
  const kutno = townById('kutno').pos
  const vans = [0, 1, 2].map((i): StarterVehicle => ({ id: `v-${i}`, cls: 'van', since: t0 + i * 60_000 }))
  const at = (now: number, until: number | null = null, vehicles = vans) =>
    activeAds(41, now, new Set(), { base: 'kutno', vehicles: [], starter: { until, vehicles } }).filter((o) => o.id.startsWith('as.'))
  it('zaraz po zakupie każdy pojazd daje 3–4 ogłoszenia przy bazie, o każdej porze', () => {
    const one = at(t0 + 60_000, null, vans.slice(0, 1))
    expect(one.length).toBeGreaterThanOrEqual(3)
    expect(one.length).toBeLessThanOrEqual(4)
    expect(at(t0 + 3 * 60_000).length).toBeGreaterThanOrEqual(9)
  })
  it('krótkie kursy lokalne: do 20 km od bazy, okno załadunku już otwarte, krótki załadunek i rozładunek', () => {
    const ads = Array.from({ length: 12 }, (_, i) => at(t0 + 3 * 60_000 + i * 15 * 60_000)).flat()
    for (const o of ads) {
      expect(o.reach).toBe('local')
      expect(haversineM(o.from.pos, kutno) / 1000).toBeLessThanOrEqual(25)
      // Okno już otwarte: pojazd można wysłać od razu.
      expect(o.loadFrom).toBeLessThanOrEqual(o.publishedAt)
      expect(o.publishedAt - o.loadFrom).toBeLessThan(15 * 60_000)
      expect(o.loadS).toBeLessThanOrEqual(30 * 60)
      expect(o.unloadS).toBeLessThanOrEqual(30 * 60)
      expect(o.expiresAt - o.publishedAt).toBeLessThanOrEqual(2 * H)
      expect(o.rush).toBeUndefined()
    }
  })
  it('dopływają na bieżąco, póki trwa rozruch; po końcu nowe się nie pojawiają', () => {
    const later = t0 + 3 * H
    expect(at(later).length).toBeGreaterThan(0)
    const end = t0 + H
    expect(at(later, end).length).toBe(0)
    expect(at(end + 10 * 60_000, end).every((o) => o.publishedAt < end)).toBe(true)
  })
  it('pojazd kupiony po rozruchu nic nie dokłada', () => {
    const end = t0 + H
    const late: StarterVehicle = { id: 'v-late', cls: 'van', since: end + 60_000 }
    expect(at(end + 2 * 60_000, end, [late]).length).toBe(0)
  })
  it('każde da się odtworzyć z id', () => {
    const ads = [...at(t0 + 3 * 60_000), ...at(t0 + H)]
    for (const o of ads) expect(offerById(41, o.id)).toEqual(o)
  })
  it('koniec rozruchu: 2 dostarczone zlecenia na pojazd', () => {
    expect(starterOver(5, 3)).toBe(false)
    expect(starterOver(6, 3)).toBe(true)
    expect(starterOver(3, 0)).toBe(false)
  })
})
