import { describe, expect, it } from 'vitest'
import { DEFAULT_BASE } from '../data/places'
import { startingFleet } from '../data/fleet'
import { FREE_CANCEL_GRACE_MS, acceptOffer, cancelTerms, lateness, orderStage } from './contract'
import { buildPhases } from './job'
import type { Job, Offer, Route, Vehicle } from './types'

const H = 3_600_000
const T0 = 1_000 * H

const offer: Offer = {
  id: '1-0',
  no: 16,
  from: { townId: 'a', name: 'A', pos: [0, 0] },
  to: { townId: 'b', name: 'B', pos: [0, 1] },
  reach: 'regional',
  estKm: 100,
  cargo: 'Meble',
  bodies: ['tarp'],
  weightKg: 1000,
  pallets: 4,
  price: 1000,
  loadS: 1800,
  unloadS: 1800,
  loadFrom: T0 + 5 * H,
  loadTo: T0 + 8 * H,
  deliverBy: T0 + 12 * H,
  publishedAt: T0 - H,
  expiresAt: T0 + 2 * H,
}

const route = (durationS: number): Route => ({ coords: [[0, 0], [0, 1]], cumTime: [0, durationS], distanceM: 1000, durationS })

/** Zadanie: dojazd trwający `toAH` godzin, potem czekanie na okno, załadunek, transport 2 h, rozładunek. */
const jobFor = (start: number, toAH: number): Job => ({
  kind: 'order',
  orderId: offer.id,
  endPlaceName: 'B',
  phases: buildPhases(start, [0, 0], [
    { kind: 'drive', label: 'Dojazd', route: route(toAH * 3600) },
    { kind: 'wait', label: 'Czeka', until: offer.loadFrom },
    { kind: 'load', label: 'Załadunek', durationS: offer.loadS },
    { kind: 'drive', label: 'Transport', route: route(2 * 3600) },
    { kind: 'unload', label: 'Rozładunek', durationS: offer.unloadS },
  ]),
})

const withJob = (job: Job): Vehicle[] => {
  const { vehicles } = startingFleet(DEFAULT_BASE)
  return vehicles.map((v, i) => (i === 0 ? { ...v, jobs: [job] } : v))
}

describe('przyjęcie i rezygnacja', () => {
  it('darmowa rezygnacja: do 2 h przed oknem załadunku', () => {
    const o = acceptOffer(offer, T0)
    expect(o.freeCancelUntil).toBe(offer.loadFrom - 2 * H)
    expect(cancelTerms(o, [], T0 + 3 * H)).toEqual({ allowed: true, free: true })
    expect(cancelTerms(o, [], T0 + 3 * H + 1)).toEqual({ allowed: true, free: false })
  })

  it('przy pilnym zleceniu jest co najmniej 15 min na oddanie pomyłki', () => {
    const o = acceptOffer(offer, offer.loadFrom - H)
    expect(o.freeCancelUntil).toBe(offer.loadFrom - H + FREE_CANCEL_GRACE_MS)
  })

  it('po załadunku nie można zrezygnować', () => {
    const vehicles = withJob(jobFor(T0, 1))
    const o = { ...acceptOffer(offer, T0), status: 'assigned' as const, vehicleId: vehicles[0].id }
    expect(cancelTerms(o, vehicles, offer.loadFrom - 1).allowed).toBe(true)
    expect(cancelTerms(o, vehicles, offer.loadFrom + 1).allowed).toBe(false)
  })
})

describe('etap i spóźnienia', () => {
  it('etap wynika z czasu', () => {
    const vehicles = withJob(jobFor(T0, 1))
    const o = { ...acceptOffer(offer, T0), status: 'assigned' as const, vehicleId: vehicles[0].id }
    expect(orderStage(o, vehicles, T0 + 0.5 * H)).toBe('to-pickup')
    expect(orderStage(o, vehicles, T0 + 2 * H)).toBe('waiting')
    expect(orderStage(o, vehicles, offer.loadFrom + 60_000)).toBe('loading')
    expect(orderStage(o, vehicles, offer.loadFrom + H)).toBe('transit')
    expect(orderStage(acceptOffer(offer, T0), vehicles, T0)).toBe('accepted')
  })

  it('przyjęte bez pojazdu po oknie załadunku jest spóźnione, ale nie znika', () => {
    const o = acceptOffer(offer, T0)
    expect(lateness(o, [], offer.loadTo).load).toBe(false)
    expect(lateness(o, [], offer.loadTo + 1).load).toBe(true)
    expect(orderStage(o, [], offer.loadTo + H)).toBe('accepted')
  })

  it('plan z dojazdem po oknie od razu pokazuje spóźnienie', () => {
    const vehicles = withJob(jobFor(T0, 9))
    const o = { ...acceptOffer(offer, T0), status: 'assigned' as const, vehicleId: vehicles[0].id }
    expect(lateness(o, vehicles, T0)).toEqual({ load: true, delivery: false })
  })
})
