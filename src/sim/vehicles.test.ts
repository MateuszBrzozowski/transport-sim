import { describe, expect, it } from 'vitest'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE } from '../data/places'
import { CARGO_TYPES } from './cargo'
import { slotOffers } from './market'
import { queueEnd } from './job'
import type { Job, LngLat, Offer, Vehicle } from './types'
import {
  TRAILER_MODELS,
  VEHICLE_MODELS,
  cannotCarry,
  capacityOf,
  coupleTrailer,
  dispatchOptions,
  estDriveMs,
  isTrailerFree,
  scaleRoute,
  swapOptions,
  swapTrailer,
} from './vehicles'

const order = (o: Partial<Offer>): Pick<Offer, 'bodies' | 'weightKg' | 'pallets' | 'from'> => ({
  bodies: ['tarp'],
  weightKg: 1000,
  pallets: 2,
  from: { townId: 'lodz', name: 'Łódź', pos: DEFAULT_BASE.pos },
  ...o,
})

const fleet = () => startingFleet(DEFAULT_BASE)
const byName = (name: string) => fleet().vehicles.find((v) => v.name === name)!

describe('cannotCarry', () => {
  const cap = VEHICLE_MODELS.rigid_tarp.capacity
  it('przepuszcza pasujący ładunek', () => {
    expect(cannotCarry(cap, order({}))).toBeNull()
  })
  it('odrzuca złą zabudowę, za dużą masę i za dużo palet', () => {
    expect(cannotCarry(cap, order({ bodies: ['reefer'] }))).toContain('chłodnia')
    expect(cannotCarry(cap, order({ weightKg: 9000 }))).toContain('za ciężkie')
    expect(cannotCarry(cap, order({ pallets: 19 }))).toContain('palet')
  })
  it('ciągnik bez naczepy nie zabierze nic', () => {
    expect(cannotCarry(capacityOf({ ...byName('301'), trailerId: null }, null), order({}))).toBe('brak naczepy')
  })
})

describe('oferty z giełdy a flota', () => {
  it('każdą ofertę da się przewieźć jakimś pojazdem albo naczepą', () => {
    const caps = [
      ...Object.values(VEHICLE_MODELS).flatMap((m) => (m.capacity ? [m.capacity] : [])),
      ...Object.values(TRAILER_MODELS).map((m) => m.capacity),
    ]
    const offers = Array.from({ length: 300 }, (_, i) => slotOffers(7, 5_900_000 + i)).flat()
    expect(offers.length).toBeGreaterThan(100)
    for (const o of offers) expect(caps.some((c) => cannotCarry(c, o) === null)).toBe(true)
  })
  it('każdy rodzaj towaru w maksymalnej ilości ma pasujący pojazd', () => {
    const caps = Object.values(TRAILER_MODELS).map((m) => m.capacity)
    for (const c of CARGO_TYPES) {
      const pallets = c.kgPerPallet ? Math.min(33, Math.ceil(c.maxKg / c.kgPerPallet)) : 0
      expect(caps.some((cap) => !cannotCarry(cap, { bodies: c.bodies, weightKg: c.maxKg, pallets })), c.name).toBe(true)
    }
  })
})

const SILO = { bodies: ['silo' as const], weightKg: 20000, pallets: 0 }
const GDANSK: LngLat = [18.65, 54.35]

/** Zadanie `trailer`: dojazd (tu: postój w miejscu) po naczepę i podpięcie jej. */
const fetchJob = (trailerId: string, pos: LngLat, endAt = 5000): Job => ({
  kind: 'trailer',
  orderId: null,
  trailerId,
  endAtBase: true,
  endPlaceName: 'Łódź',
  phases: [{ kind: 'wait', label: '', pos, startAt: 0, endAt }],
})
const withJobs = (vehicles: Vehicle[], name: string, jobs: Job[]) => vehicles.map((v) => (v.name === name ? { ...v, jobs } : v))

describe('dispatchOptions', () => {
  it('bierze pojazdy w obecnym zestawie: nic samo nie przepina', () => {
    const { vehicles, trailers } = fleet()
    const opts = dispatchOptions(order(SILO), vehicles, trailers, 0)
    expect(opts.length).toBe(vehicles.length)
    expect(opts.every((o) => o.problem)).toBe(true)
    expect(opts.find((o) => o.vehicleId === byName('301').id)).toMatchObject({ trailerId: 't1' })
  })
  it('zajęty pojazd też jest propozycją: wolny od końca kolejki', () => {
    const { vehicles, trailers } = fleet()
    const job = { kind: 'return' as const, orderId: null, endPlaceName: 'Łódź', phases: [{ kind: 'wait' as const, label: '', pos: DEFAULT_BASE.pos, startAt: 0, endAt: 5000 }] }
    const busy = vehicles.map((v) => ({ ...v, jobs: [job] }))
    const opts = dispatchOptions(order({}), busy, trailers, 1000)
    expect(opts.every((o) => o.from.at === 5000)).toBe(true)
  })
  it('ciągnik jadący po naczepę pasuje z nią (zlecenie trafi do kolejki po podpięciu)', () => {
    const { vehicles, trailers } = fleet()
    const fetching = withJobs(vehicles, '301', [fetchJob('t5', DEFAULT_BASE.pos)])
    const opt = dispatchOptions(order(SILO), fetching, trailers, 0).find((o) => o.vehicleId === byName('301').id)!
    expect(opt).toMatchObject({ trailerId: 't5', problem: null })
    expect(opt.from.at).toBe(5000)
  })
})

describe('swapOptions', () => {
  it('proponuje ciągniki bez zadań z wolną pasującą naczepą', () => {
    const { vehicles, trailers } = fleet()
    const swaps = swapOptions(order(SILO), vehicles, trailers)
    expect(swaps.map((s) => [s.vehicleId, s.trailerId, s.here])).toEqual([
      [byName('301').id, 't5', true],
      [byName('302').id, 't5', true],
    ])
  })
  it('pomija ciągnik z zadaniami i naczepę, po którą ktoś już jedzie', () => {
    const { vehicles, trailers } = fleet()
    const busy = withJobs(vehicles, '301', [fetchJob('t5', DEFAULT_BASE.pos)])
    expect(swapOptions(order(SILO), busy, trailers)).toEqual([])
  })
  it('ciągnik daleko od naczepy: najpierw dojazd', () => {
    const { vehicles, trailers } = fleet()
    const away = vehicles.map((v) => (v.name === '302' ? { ...v, pos: GDANSK, atBase: false } : v))
    const swaps = swapOptions(order(SILO), away, trailers)
    expect(swaps[0]).toMatchObject({ vehicleId: byName('301').id, here: true, estMs: 0 })
    expect(swaps[1]).toMatchObject({ vehicleId: byName('302').id, here: false })
    expect(swaps[1].estMs).toBeGreaterThan(3 * 3_600_000)
  })
  it('nie proponuje przepięcia, gdy obecny zestaw już pasuje', () => {
    const { vehicles, trailers } = fleet()
    expect(swapOptions(order({ weightKg: 20000 }), vehicles, trailers).map((s) => s.vehicleId)).not.toContain(byName('301').id)
  })
})

describe('queueEnd a naczepa', () => {
  it('po zadaniu `trailer` ciągnik ma nową naczepę, a ona jest zarezerwowana', () => {
    const { vehicles, trailers } = fleet()
    const fetching = withJobs(vehicles, '301', [fetchJob('t5', DEFAULT_BASE.pos)])
    const v = fetching.find((x) => x.name === '301')!
    expect(queueEnd(v, 0)).toMatchObject({ trailerId: 't5', atBase: true })
    expect(isTrailerFree(trailers.find((t) => t.id === 't5')!, fetching)).toBe(false)
    expect(isTrailerFree(trailers.find((t) => t.id === 't4')!, fetching)).toBe(true)
  })
})

describe('coupleTrailer', () => {
  it('zamienia naczepę: stara zostaje wolna w tym miejscu, nowa jest podpięta', () => {
    const { vehicles, trailers } = fleet()
    const tractor = byName('301')
    const next = coupleTrailer(vehicles, trailers, tractor.id, 't4')
    expect(next.vehicles.find((v) => v.id === tractor.id)!.trailerId).toBe('t4')
    expect(next.trailers.find((t) => t.id === 't4')!.vehicleId).toBe(tractor.id)
    expect(next.trailers.find((t) => t.id === 't1')).toMatchObject({ vehicleId: null, atBase: true })
  })
  it('nie pozwala zabrać cudzej naczepy, przepinać z zadaniami ani gdy naczepa stoi gdzie indziej', () => {
    const { vehicles, trailers } = fleet()
    const id = byName('301').id
    expect(() => coupleTrailer(vehicles, trailers, id, 't2')).toThrow()
    expect(() => coupleTrailer(vehicles, trailers, byName('101').id, 't4')).toThrow()
    expect(() => coupleTrailer(withJobs(vehicles, '301', [fetchJob('t5', DEFAULT_BASE.pos)]), trailers, id, 't4')).toThrow()
    const far = vehicles.map((v) => (v.id === id ? { ...v, pos: GDANSK, atBase: false } : v))
    expect(() => coupleTrailer(far, trailers, id, 't4')).toThrow()
    // Odpinanie bez podpinania: na razie tylko w bazie.
    expect(() => coupleTrailer(far, trailers, id, null)).toThrow()
  })
})

describe('swapTrailer', () => {
  it('stara naczepa zostaje w miejscu podpięcia nowej', () => {
    const { vehicles, trailers } = fleet()
    const id = byName('301').id
    const spot = { pos: GDANSK, atBase: false, locName: 'Gdańsk' }
    const next = swapTrailer(vehicles, trailers, id, 't4', spot)
    expect(next.trailers.find((t) => t.id === 't1')).toMatchObject({ vehicleId: null, ...spot })
    expect(next.trailers.find((t) => t.id === 't4')).toMatchObject({ vehicleId: id, ...spot })
  })
})

describe('scaleRoute', () => {
  it('wydłuża czas, nie zmienia drogi', () => {
    const r = scaleRoute({ coords: [[0, 0], [0, 1]], cumTime: [0, 100], distanceM: 5000, durationS: 100 }, 1.25)
    expect(r.durationS).toBe(125)
    expect(r.cumTime).toEqual([0, 125])
    expect(r.distanceM).toBe(5000)
  })
})

describe('szacunek czasu jazdy bez serwera tras', () => {
  // Czasy z OSRM (profil osobowy) zmierzone 07.12.2026; szacunek ma być raczej dłuższy niż krótszy.
  const bus = () => fleet().vehicles.find((v) => v.name === '101')!
  const RUMIA: LngLat = [18.40, 54.57]
  const GDYNIA: LngLat = [18.53, 54.52]
  it('krótka trasa przez miasto nie wychodzi za krótko (Rumia–Gdynia: OSRM 20 min)', () => {
    expect(estDriveMs(bus(), RUMIA, GDYNIA) / 60_000).toBeGreaterThanOrEqual(18)
  })
  it('stoi na miejscu: zero', () => {
    expect(estDriveMs(bus(), RUMIA, RUMIA)).toBe(0)
  })
  it('ciągnik jedzie wolniej niż bus', () => {
    const tractor = fleet().vehicles.find((v) => v.name === '301')!
    expect(estDriveMs(tractor, RUMIA, GDYNIA)).toBeGreaterThan(estDriveMs(bus(), RUMIA, GDYNIA))
  })
})
