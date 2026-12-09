import { describe, expect, it } from 'vitest'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE } from '../data/places'
import { chainLegs, legKey, nextStart, planChain, stepFit, stepFrom } from './chain'
import { freshHos } from './hos'
import { queueEnd } from './job'
import { ARRIVE_EARLY_MS } from './queue'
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
const bus = () => fleet().vehicles.find((v) => v.name === '102')!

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
  it('wynik: stawka − koszty jazdy (z pustym dojazdem) − kara', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const far = offer('1', CZESTOCHOWA, LODZ)
    const [s] = planChain(v, null, start, [far]).steps
    expect(s.emptyM).toBeGreaterThan(100_000)
    expect(s.profit).toBe(1000 - s.fuel.total - s.penalty)
    expect(s.fuel.total).toBe(s.fuel.cost + s.fuel.road)
    expect(s.fuel.km).toBeCloseTo((s.emptyM + 100_000) / 1000)
  })
})

describe('planChain: wyjazd „tak, żeby zdążyć”', () => {
  it('pojazd stoi i rusza tak, żeby być na załadunku 30 min przed oknem; bez tego czeka pod załadunkiem', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const far = offer('1', CZESTOCHOWA, LODZ, { loadFrom: T0 + 10 * H, loadTo: T0 + 14 * H, deliverBy: T0 + 24 * H })
    const now = planChain(v, null, start, [far], freshHos(T0))
    const onTime = planChain(v, null, start, [far], freshHos(T0), true)
    expect(now.steps[0]).toMatchObject({ departAt: T0, holdMs: 0 })
    expect(now.steps[0].waitMs).toBeGreaterThan(5 * H)
    expect(onTime.steps[0].holdMs).toBeGreaterThan(5 * H)
    expect(onTime.steps[0].arriveA).toBeLessThanOrEqual(far.loadFrom - ARRIVE_EARLY_MS)
    expect(onTime.steps[0].arriveA).toBeGreaterThan(far.loadFrom - ARRIVE_EARLY_MS - 60_000)
    expect(onTime.steps[0].loadStart).toBe(now.steps[0].loadStart)
  })

  it('gdy i tak nie zdąży, rusza od razu', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const soon = offer('1', CZESTOCHOWA, LODZ, { loadFrom: T0 + H })
    expect(planChain(v, null, start, [soon], null, true).steps[0].holdMs).toBe(0)
  })
})

describe('dokładne trasy', () => {
  it('odcinki z serwera zastępują szacunek; bez trasy zostaje szacunek', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const offers = [offer('1', CZESTOCHOWA, PIOTRKOW)]
    const est = planChain(v, null, start, offers)
    const legs = chainLegs(start.pos, est)
    expect(legs).toEqual([
      [start.pos, CZESTOCHOWA],
      [CZESTOCHOWA, PIOTRKOW],
    ])
    const route = (km: number) => ({ coords: [], cumTime: [], distanceM: km * 1000, durationS: km * 60 })
    const known = new Map([[legKey(CZESTOCHOWA, PIOTRKOW), route(150)]])
    const half = planChain(v, null, start, offers, null, false, (a, b) => known.get(legKey(a, b)) ?? null)
    expect(half.steps[0].exact).toBe(false)
    expect(half.steps[0].emptyM).toBe(est.steps[0].emptyM)
    expect(half.totals.loadedKm).toBe(150)
    known.set(legKey(start.pos, CZESTOCHOWA), route(130))
    const full = planChain(v, null, start, offers, null, false, (a, b) => known.get(legKey(a, b)) ?? null)
    expect(full.steps[0].exact).toBe(true)
    expect(full.steps[0].emptyM).toBe(130_000)
    expect(full.steps[0].arriveA - T0).toBe(130 * 60_000)
  })
})

describe('kurs dla pojazdu na giełdzie', () => {
  it('start po kursach z koszyka: miejsce i czas końca ostatniego', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const plan = planChain(v, null, start, [offer('1', LODZ, PIOTRKOW)])
    const next = nextStart(v, null, start, freshHos(T0), [offer('1', LODZ, PIOTRKOW)])
    expect(next.after).toBe(1)
    expect(next.start).toMatchObject({ at: plan.end.at, locName: 'B-1', atBase: false })
    expect(next.hos).not.toBeNull()
    expect(nextStart(v, null, start, null, []).start).toBe(start)
  })
  it('ocena: zdąży, na styk, nie zdąży, nie przewiezie', () => {
    const v = bus()
    const start = { ...queueEnd(v, T0), at: T0 }
    const from = nextStart(v, null, start, null, [])
    expect(stepFit(stepFrom(v, null, from, offer('ok', LODZ, PIOTRKOW)))).toBe('ok')
    const s = stepFrom(v, null, from, offer('x', LODZ, PIOTRKOW))
    expect(stepFit(stepFrom(v, null, from, offer('t', LODZ, PIOTRKOW, { deliverBy: s.unloadStart + 20 * 60_000 })))).toBe('tight')
    expect(stepFit(stepFrom(v, null, from, offer('l', LODZ, PIOTRKOW, { loadFrom: T0 - 9 * H, loadTo: T0 - H })))).toBe('late')
    expect(stepFit(stepFrom(v, null, from, offer('c', LODZ, PIOTRKOW, { bodies: ['tank'] })))).toBe('cannot')
  })
})
