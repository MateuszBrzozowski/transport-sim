import { describe, expect, it } from 'vitest'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE } from '../data/places'
import { slotOffers } from './market'
import {
  cancelPenalty,
  drivenMeters,
  fixedCharges,
  fillFactor,
  fuelFor,
  jobFuel,
  latePenalty,
  ledgerSums,
  loadFill,
  loadTier,
  offerPrice,
} from './money'
import type { Job, Phase } from './types'

const H = 3_600_000
const fleet = () => startingFleet(DEFAULT_BASE)
const byName = (name: string) => fleet().vehicles.find((v) => v.name === name)!

describe('stawki', () => {
  it('wielkość ładunku decyduje o stawce za km', () => {
    expect(loadTier({ weightKg: 1000, pallets: 5, bodies: ['box'] })).toBe('van')
    expect(loadTier({ weightKg: 6000, pallets: 12, bodies: ['tarp'] })).toBe('rigid')
    expect(loadTier({ weightKg: 20000, pallets: 33, bodies: ['tarp'] })).toBe('full')
    // Cysterna to zawsze pełny ładunek naczepy.
    expect(loadTier({ weightKg: 5000, pallets: 0, bodies: ['tank'] })).toBe('full')
  })
  it('opłata za kurs + km × stawka, z dopłatą za zabudowę', () => {
    const tarp = { weightKg: 20000, pallets: 33, bodies: ['tarp' as const] }
    // Łódź–Częstochowa, pełne auto (33 palety): 110% stawki
    expect(offerPrice({ ...tarp, estKm: 125 }, 0)).toBe(1350)
    expect(offerPrice({ ...tarp, estKm: 400 }, 0)).toBe(3220)
    expect(offerPrice({ ...tarp, estKm: 10 }, 0)).toBe(560)
    expect(offerPrice({ ...tarp, bodies: ['reefer'], estKm: 400 }, 0)).toBe(3870)
    // Towar na plandekę lub chłodnię: bez dopłaty (wg tańszej zabudowy).
    expect(offerPrice({ ...tarp, bodies: ['tarp', 'reefer'], estKm: 400 }, 0)).toBe(3220)
    expect(offerPrice({ ...tarp, estKm: 400 }, 1)).toBe(3710)
    expect(offerPrice({ weightKg: 800, pallets: 4, bodies: ['box'], estKm: 125 }, 0)).toBe(400)
    // Bus: ponad 5 palet (tylko plandeka) +30%.
    expect(offerPrice({ weightKg: 800, pallets: 8, bodies: ['tarp', 'box'], estKm: 125 }, 0)).toBe(510)
  })
  it('wypełnienie auta: od 80% stawki (mały ładunek w klasie) do 110% (pełne auto)', () => {
    const at = (weightKg: number, pallets: number) => offerPrice({ weightKg, pallets, bodies: ['tarp'], estKm: 400 }, 0)
    // Zestaw: 450 + 400 × 6,20 = 2930 zł przy 100%.
    expect(loadFill({ weightKg: 12000, pallets: 15, bodies: ['tarp'] })).toBe(0.5)
    expect(at(12000, 15)).toBe(2780)
    expect(at(24000, 20)).toBe(3220)
    expect(at(10000, 33)).toBe(3220)
    expect(at(22000, 33)).toBeGreaterThan(at(15000, 22))
    // Solówka: 4 t na 9 paletach to pół auta.
    expect(fillFactor({ weightKg: 4000, pallets: 9, bodies: ['tarp'] })).toBeCloseTo(0.95)
    // Bus bez skali wypełnienia.
    expect(loadFill({ weightKg: 300, pallets: 1, bodies: ['box'] })).toBeNull()
    expect(fillFactor({ weightKg: 300, pallets: 1, bodies: ['box'] })).toBe(1)
  })
  it('krótkie kursy droższe za km niż długie', () => {
    const tarp = { weightKg: 20000, pallets: 33, bodies: ['tarp' as const] }
    expect(offerPrice({ ...tarp, estKm: 125 }, 0) / 125).toBeGreaterThan(offerPrice({ ...tarp, estKm: 600 }, 0) / 600)
  })
  it('oferty z giełdy mają sensowne stawki', () => {
    const offers = [0, 1, 2, 3, 4].flatMap((s) => slotOffers(7, 5_000_000 + s))
    expect(offers.length).toBeGreaterThan(0)
    for (const o of offers) {
      expect(o.price).toBeGreaterThanOrEqual(100)
      // Na dłuższych kursach zł/km bliskie rynkowemu (najwyżej: laweta +40%, szum +15%, opłata za kurs).
      if (o.estKm >= 200) expect(o.price / o.estKm).toBeLessThan((6.2 + 450 / 200) * 1.1 * 1.4 * 1.15 + 0.1)
    }
  })
})

describe('paliwo', () => {
  it('ciągnik z naczepą pali więcej niż solo', () => {
    const tractor = byName('301')
    // 30 l × 5 zł; drogi i serwis: 0,4 ciągnik + 0,1 naczepa + 0,2 e-TOLL za km.
    expect(fuelFor(tractor, true, 100_000)).toEqual({ km: 100, litres: 30, cost: 150, road: 70, total: 220 })
    expect(fuelFor(tractor, false, 100_000).road).toBe(60)
    // Bus do 3,5 t nie płaci e-TOLL.
    expect(fuelFor(byName('101'), false, 100_000).road).toBe(20)
    expect(fuelFor(tractor, false, 100_000).litres).toBe(25)
    expect(fuelFor(byName('101'), false, 100_000).litres).toBe(10)
  })
  it('przejechany dystans: przerwana jazda liczy się proporcjonalnie', () => {
    const route = { coords: [], cumTime: [], distanceM: 100_000, durationS: 3600 }
    const phases: Phase[] = [
      { kind: 'drive', label: '', route, startAt: 0, endAt: H },
      { kind: 'load', label: '', pos: [0, 0], startAt: H, endAt: 2 * H },
      { kind: 'drive', label: '', route, startAt: 2 * H, endAt: 3 * H },
    ]
    expect(drivenMeters(phases)).toBe(200_000)
    expect(drivenMeters(phases, 2.5 * H)).toBe(150_000)
    expect(drivenMeters(phases, 0)).toBe(0)
    const job: Job = { kind: 'order', orderId: 'x', endPlaceName: '', phases }
    expect(jobFuel(byName('301'), job).litres).toBe(60)
  })
})

describe('koszty stałe', () => {
  it('nalicza o północy; pierwsza doba proporcjonalnie', () => {
    const start = new Date(2026, 11, 6, 18, 0).getTime()
    const none = fixedCharges(start, start + H, 2400)
    expect(none.charges).toEqual([])
    expect(none.paidUntil).toBe(start)
    const later = fixedCharges(start, new Date(2026, 11, 8, 9, 0).getTime(), 2400)
    expect(later.charges.map((c) => c.amount)).toEqual([600, 2400])
    expect(later.paidUntil).toBe(new Date(2026, 11, 8, 0, 0).getTime())
  })
})

describe('kary', () => {
  it('rezygnacja: połowa stawki, co najmniej 500 zł', () => {
    expect(cancelPenalty(3000)).toBe(1500)
    expect(cancelPenalty(400)).toBe(500)
  })
  it('spóźnienie: 10% + 5% za rozpoczętą godzinę, najwyżej 50%', () => {
    expect(latePenalty(1000, 10 * H, 10 * H)).toBe(0)
    expect(latePenalty(1000, 10 * H, 10 * H + 1)).toBe(150)
    expect(latePenalty(1000, 10 * H, 13 * H)).toBe(250)
    expect(latePenalty(1000, 10 * H, 40 * H)).toBe(500)
  })
})

describe('ledgerSums', () => {
  it('sumuje wg rodzaju od podanej chwili', () => {
    const ledger = [
      { at: 5, amount: 1000, kind: 'income' as const, text: '' },
      { at: 6, amount: -200, kind: 'fuel' as const, text: '' },
      { at: 1, amount: -50, kind: 'fixed' as const, text: '' },
    ]
    expect(ledgerSums(ledger, 2)).toMatchObject({ income: 1000, fuel: -200, fixed: 0, total: 800 })
  })
})
