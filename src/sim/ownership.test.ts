import { describe, expect, it } from 'vitest'
import { CATALOG_TRAILERS, CATALOG_VEHICLES } from '../data/catalog'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE, TOWNS } from '../data/places'
import { TOWN_PLATE, normalizePlate, normalizePrefix, randomPlate } from '../data/plates'
import { mulberry32 } from './rng'
import {
  DEFAULT_LEASE,
  MONTH,
  type Unit,
  fleetCharges,
  fleetDaily,
  leasePayoff,
  leaseTerms,
  leaseTotal,
  marketValue,
  nextSideNo,
  purchase,
  saleTerms,
  unitCosts,
} from './ownership'
import { VEHICLE_MODELS, TRAILER_MODELS } from './vehicles'

const DAY = 24 * 3_600_000
const T0 = new Date(2026, 11, 6, 18, 0).getTime()

describe('leasing', () => {
  it('rata: 545 tys. zł, wpłata 10%, 60 mies., 8% → ok. 10 tys. zł miesięcznie', () => {
    const l = leaseTerms(545_000, DEFAULT_LEASE, T0)
    expect(l.down).toBe(54_500)
    expect(l.buyout).toBe(5_450)
    expect(l.monthly).toBeGreaterThan(9_800)
    expect(l.monthly).toBeLessThan(10_000)
    expect(new Date(l.endsAt)).toEqual(new Date(2031, 11, 6, 18, 0))
    // Odsetki: całość drożej niż cena, ale nie absurdalnie.
    expect(leaseTotal(l)).toBeGreaterThan(545_000)
    expect(leaseTotal(l)).toBeLessThan(545_000 * 1.25)
  })

  it('większa wpłata i krótszy okres: wyższa rata, niższy koszt całkowity', () => {
    const long = leaseTerms(500_000, { down: 0.1, months: 60 }, T0)
    const short = leaseTerms(500_000, { down: 0.3, months: 36 }, T0)
    expect(short.monthly).toBeGreaterThan(long.monthly)
    expect(leaseTotal(short)).toBeLessThan(leaseTotal(long))
  })

  it('do spłaty: na starcie kwota finansowana, na końcu sam wykup', () => {
    const l = leaseTerms(500_000, DEFAULT_LEASE, T0)
    expect(leasePayoff(500_000, l, T0, T0)).toBe(450_000)
    expect(leasePayoff(500_000, l, T0, T0 + 30 * MONTH)).toBeLessThan(300_000)
    expect(leasePayoff(500_000, l, T0, T0 + 59.999 * MONTH)).toBeCloseTo(l.buyout, -2)
    expect(leasePayoff(500_000, l, T0, l.endsAt + DAY)).toBe(l.buyout)
  })

  it('zakup: gotówka płaci całość od razu, leasing wpłatę własną', () => {
    expect(purchase(100_000, { kind: 'cash' }, T0)).toEqual({ finance: { price: 100_000, since: T0, lease: null }, upfront: 100_000 })
    const l = purchase(100_000, { kind: 'lease', choice: { down: 0.2, months: 36 } }, T0)
    expect(l.upfront).toBe(20_000)
    expect(l.finance.lease?.months).toBe(36)
  })
})

describe('koszty floty', () => {
  const tractor = (lease: boolean): Unit => {
    const v = startingFleet(DEFAULT_BASE, T0).vehicles.find((x) => x.name === '301')!
    return { kind: 'vehicle', unit: lease ? v : { ...v, finance: { ...v.finance, lease: null } } }
  }

  it('ubezpieczenie OC + AC: ciągnik ok. 50 zł/dobę', () => {
    const d = fleetDaily([tractor(false)], T0)
    expect(d.lease).toBe(0)
    expect(d.insurance).toBeGreaterThan(40)
    expect(d.insurance).toBeLessThan(60)
  })

  it('flota startowa (ok. 4,8 mln zł) w leasingu: raty ok. 2,9 tys. zł/dobę', () => {
    const { vehicles, trailers } = startingFleet(DEFAULT_BASE, T0)
    const units: Unit[] = [...vehicles.map((unit): Unit => ({ kind: 'vehicle', unit })), ...trailers.map((unit): Unit => ({ kind: 'trailer', unit }))]
    const d = fleetDaily(units, T0)
    expect(d.lease).toBeGreaterThan(2_500)
    expect(d.lease).toBeLessThan(3_200)
  })

  it('nalicza o północy, pierwsza doba proporcjonalnie; po końcu leasingu tylko ubezpieczenie', () => {
    const u = tractor(true)
    const day = fleetDaily([u], T0)
    const first = fleetCharges([u], T0, T0 + DAY)
    expect(first.charges).toHaveLength(1)
    // 18:00 → północ: 6 h z doby.
    expect(first.charges[0].lease).toBeCloseTo(day.lease / 4, -1)
    const ends = u.unit.finance.lease!.endsAt
    const after = fleetCharges([u], ends + DAY, ends + 3 * DAY)
    expect(after.charges.every((c) => c.lease === 0 && c.insurance > 0)).toBe(true)
  })

  it('jednostka kupiona w trakcie doby płaci od zakupu', () => {
    const u = tractor(false)
    const bought: Unit = { ...u, unit: { ...u.unit, finance: { ...u.unit.finance, since: T0 + 3 * 3_600_000 } } } as Unit
    const c = unitCosts(bought, T0, T0 + 6 * 3_600_000)
    expect(c.insurance).toBeCloseTo(fleetDaily([u], T0).insurance / 8, 0)
  })
})

describe('sprzedaż', () => {
  it('wartość: od razu −20%, potem ok. −15% rocznie, nie mniej niż 20%', () => {
    const f = { price: 500_000, since: T0, lease: null }
    expect(marketValue(f, T0)).toBe(400_000)
    expect(marketValue(f, T0 + 365.25 * DAY)).toBe(340_000)
    expect(marketValue(f, T0 + 30 * 365.25 * DAY)).toBe(100_000)
  })

  it('w leasingu: z wartości spłacamy leasingodawcę, tuż po zakupie wychodzi na minus', () => {
    const { finance } = purchase(500_000, { kind: 'lease', choice: DEFAULT_LEASE }, T0)
    const s = saleTerms(finance, T0 + DAY)
    expect(s.payoff).toBeGreaterThan(440_000)
    expect(s.net).toBeLessThan(0)
    expect(saleTerms({ ...finance, lease: null }, T0).payoff).toBe(0)
  })
})

describe('numery boczne', () => {
  it('pierwszy wolny w przedziale klasy', () => {
    expect(nextSideNo('tractor', new Set(['301', '302']))).toBe('303')
    expect(nextSideNo('tractor', new Set(['302']))).toBe('301')
    expect(nextSideNo('van', new Set())).toBe('101')
    expect(nextSideNo('trailer', new Set(['501']))).toBe('502')
    const full = new Set(Array.from({ length: 99 }, (_, i) => String(301 + i)))
    expect(nextSideNo('tractor', full)).toBe('3001')
  })
})

describe('tablice rejestracyjne', () => {
  it('każda miejscowość ma podpowiedź wyróżnika', () => {
    expect(TOWNS.filter((t) => !TOWN_PLATE[t.id]).map((t) => t.id)).toEqual([])
  })

  it('losowy numer: wyróżnik, spacja, 4–5 znaków, bez powtórek', () => {
    const rand = mulberry32(7)
    const taken = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const p = randomPlate('EL', rand, taken)
      expect(p).toMatch(/^EL [1-9A-Z][0-9A-Z]{4}$/)
      expect(taken.has(p)).toBe(false)
      taken.add(p)
    }
    expect(randomPlate('EZG', rand, taken)).toMatch(/^EZG [0-9A-Z]{4,5}$/)
  })

  it('wpisy gracza są porządkowane', () => {
    expect(normalizePrefix(' el1 ')).toBe('EL')
    expect(normalizePrefix('abcd')).toBe('ABC')
    expect(normalizePlate(' el  12345 ')).toBe('EL 12345')
  })
})

describe('katalog', () => {
  it('każdy typ pojazdu i naczepy da się kupić, identyfikatory są unikalne', () => {
    for (const type of Object.keys(VEHICLE_MODELS)) expect(CATALOG_VEHICLES.some((c) => c.type === type)).toBe(true)
    for (const type of Object.keys(TRAILER_MODELS)) expect(CATALOG_TRAILERS.some((c) => c.type === type)).toBe(true)
    const ids = [...CATALOG_VEHICLES, ...CATALOG_TRAILERS].map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('flota startowa: numery boczne i rejestracje z wyróżnikiem bazy, unikalne', () => {
    const { vehicles, trailers } = startingFleet(DEFAULT_BASE, T0, 42)
    const plates = [...vehicles, ...trailers].map((u) => u.plate)
    expect(new Set(plates).size).toBe(plates.length)
    expect(plates.every((p) => p.startsWith('EL '))).toBe(true)
    expect(vehicles.map((v) => v.name)).toEqual(['101', '102', '201', '202', '203', '204', '301', '302'])
  })
})
