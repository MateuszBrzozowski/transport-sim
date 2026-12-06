import { describe, expect, it } from 'vitest'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE } from '../data/places'
import { planChain } from './chain'
import { queueEnd } from './job'
import type { LngLat, Offer } from './types'

const H = 3_600_000
const T0 = 1_000 * H
const LODZ = DEFAULT_BASE.pos
const PIOTRKOW: LngLat = [19.7, 51.41]
const CZESTOCHOWA: LngLat = [19.12, 50.81]

const offer = (id: string, from: LngLat, to: LngLat, o: Partial<Offer> = {}): Offer => ({
  id,
  no: 1,
  from: { townId: 'a', name: 'A', pos: from },
  to: { townId: 'b', name: `B-${id}`, pos: to },
  reach: 'regional',
  estKm: 100,
  cargo: 'Meble',
  bodies: ['tarp', 'box'],
  weightKg: 800,
  pallets: 4,
  price: 1000,
  loadS: 1800,
  unloadS: 1800,
  loadFrom: T0,
  loadTo: T0 + 8 * H,
  deliverBy: T0 + 20 * H,
  publishedAt: T0 - H,
  expiresAt: T0 + H,
  ...o,
})

const fleet = () => startingFleet(DEFAULT_BASE)
const bus = () => fleet().vehicles.find((v) => v.name === 'BUS-02')!

describe('planChain', () => {
  it('kolejny kurs zaczyna się tam i wtedy, gdzie skończył się poprzedni', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const chain = planChain(v, null, start, [offer('1', LODZ, PIOTRKOW), offer('2', PIOTRKOW, CZESTOCHOWA)])
    const [a, b] = chain.steps
    expect(a.emptyM).toBeLessThan(1000)
    expect(b.emptyM).toBeLessThan(1000)
    expect(b.arriveA).toBe(a.unloadEnd)
    expect(chain.end).toMatchObject({ at: b.unloadEnd, place: 'B-2' })
    expect(chain.totals.loadedKm).toBe(200)
  })
  it('czeka na okno załadunku i oznacza spóźnienia', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const later = offer('1', LODZ, PIOTRKOW, { loadFrom: T0 + 3 * H })
    const tooEarly = offer('2', CZESTOCHOWA, LODZ, { loadTo: T0 + 4 * H, deliverBy: T0 + 5 * H })
    const chain = planChain(v, null, start, [later, tooEarly])
    expect(chain.steps[0].waitMs).toBeGreaterThan(2 * H)
    expect(chain.steps[1].lateLoad).toBe(true)
    expect(chain.steps[1].lateDelivery).toBe(true)
    expect(chain.steps[1].penalty).toBeGreaterThan(0)
    expect(chain.totals.late).toBe(1)
  })
  it('kurs, którego pojazd nie przewiezie, jest pomijany w planie', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const heavy = offer('1', LODZ, CZESTOCHOWA, { weightKg: 20000 })
    const chain = planChain(v, null, start, [heavy, offer('2', LODZ, PIOTRKOW)])
    expect(chain.steps[0].problem).toContain('za ciężkie')
    expect(chain.steps[1].emptyM).toBeLessThan(1000)
    expect(chain.totals.price).toBe(1000)
  })
  it('wynik: stawka − paliwo (z pustym dojazdem) − kara', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const far = offer('1', CZESTOCHOWA, LODZ)
    const [s] = planChain(v, null, start, [far]).steps
    expect(s.emptyM).toBeGreaterThan(100_000)
    expect(s.profit).toBe(1000 - s.fuel.cost - s.penalty)
    expect(s.fuel.km).toBeCloseTo((s.emptyM + 100_000) / 1000)
  })
})
