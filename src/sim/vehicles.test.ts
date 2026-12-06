import { describe, expect, it } from 'vitest'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE } from '../data/places'
import { CARGO_TYPES } from './cargo'
import { slotOffers } from './market'
import type { Offer } from './types'
import {
  TRAILER_MODELS,
  VEHICLE_MODELS,
  cannotCarry,
  capacityOf,
  coupleTrailer,
  dispatchOptions,
  scaleRoute,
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
    expect(cannotCarry(capacityOf({ ...byName('CIĄ-01'), trailerId: null }, null), order({}))).toBe('brak naczepy')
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

describe('dispatchOptions', () => {
  it('ciągnik w bazie proponuje pasującą wolną naczepę z bazy', () => {
    const { vehicles, trailers } = fleet()
    const opts = dispatchOptions(order({ bodies: ['silo'], weightKg: 20000, pallets: 0 }), vehicles, trailers, 0)
    const ok = opts.filter((o) => !o.problem)
    expect(ok.map((o) => o.trailerId)).toEqual(['t5', 't5'])
    expect(opts.find((o) => o.vehicleId === 'v1')!.problem).toContain('silos')
  })
  it('ciągnik poza bazą jedzie tylko z własną naczepą', () => {
    const { vehicles, trailers } = fleet()
    const away = vehicles.map((v) => (v.name === 'CIĄ-01' ? { ...v, atBase: false } : v))
    const opts = dispatchOptions(order({ bodies: ['silo'], weightKg: 20000, pallets: 0 }), away, trailers, 0)
    expect(opts.find((o) => o.vehicleId === byName('CIĄ-01').id)!.problem).toContain('silos')
  })
  it('zajęty pojazd też jest propozycją: wolny od końca kolejki', () => {
    const { vehicles, trailers } = fleet()
    const job = { kind: 'return' as const, orderId: null, endPlaceName: 'Łódź', phases: [{ kind: 'wait' as const, label: '', pos: DEFAULT_BASE.pos, startAt: 0, endAt: 5000 }] }
    const busy = vehicles.map((v) => ({ ...v, jobs: [job] }))
    const opts = dispatchOptions(order({}), busy, trailers, 1000)
    expect(opts.length).toBe(vehicles.length)
    expect(opts.every((o) => o.from.at === 5000)).toBe(true)
    // Zajęty ciągnik nie zmienia naczepy.
    expect(opts.filter((o) => o.vehicleId === byName('CIĄ-01').id).map((o) => o.trailerId)).toEqual(['t1'])
  })
})

describe('coupleTrailer', () => {
  it('zamienia naczepę: stara zostaje wolna w bazie, nowa jest podpięta', () => {
    const { vehicles, trailers } = fleet()
    const tractor = byName('CIĄ-01')
    const next = coupleTrailer(vehicles, trailers, tractor.id, 't4')
    expect(next.vehicles.find((v) => v.id === tractor.id)!.trailerId).toBe('t4')
    expect(next.trailers.find((t) => t.id === 't4')!.vehicleId).toBe(tractor.id)
    expect(next.trailers.find((t) => t.id === 't1')).toMatchObject({ vehicleId: null, atBase: true })
  })
  it('nie pozwala zabrać naczepy innemu ciągnikowi ani zmieniać poza bazą', () => {
    const { vehicles, trailers } = fleet()
    expect(() => coupleTrailer(vehicles, trailers, byName('CIĄ-01').id, 't2')).toThrow()
    const away = vehicles.map((v) => ({ ...v, atBase: false }))
    expect(() => coupleTrailer(away, trailers, byName('CIĄ-01').id, 't4')).toThrow()
    expect(() => coupleTrailer(vehicles, trailers, byName('BUS-01').id, 't4')).toThrow()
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
