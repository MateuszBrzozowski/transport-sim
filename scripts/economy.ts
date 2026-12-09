/**
 * Model ekonomii: ile zarabia pojazd danej klasy, gdy gracz rozsądnie dobiera kursy.
 * Do strojenia progów rozwoju (docs/rozwoj.md). Nie jest częścią gry ani testów.
 *
 * Uruchomienie: `npm run economy` (vitest z osobną konfiguracją, bo projekt nie ma tsx).
 *
 * „Gracz” jest zachłanny: gdy pojazd kończy kurs, bierze z widocznych ofert tę, która daje najwięcej
 * zysku (stawka − paliwo) na godzinę od teraz do końca rozładunku, i zdąży w oknie. Gdy nic nie pasuje,
 * czeka godzinę. Szacunek kursu liczy `planChain` (ten sam co koszyk), z czasem pracy kierowcy.
 * Prawdziwy gracz planuje z wyprzedzeniem i wraca na noc do bazy, więc wynik to rząd wielkości, nie co do złotówki.
 */
import { writeFileSync } from 'node:fs'
import { describe, it } from 'vitest'
import { activeAds } from '../src/sim/ads'
import { planChain, stepFit } from '../src/sim/chain'
import { MARKET_FEE_DAY } from '../src/sim/company'
import { LICENSE_FOR, NIGHT_AWAY, WAGE_DAY } from '../src/sim/drivers'
import { haversineM } from '../src/sim/geo'
import { freshHos, withTacho, type Hos } from '../src/sim/hos'
import { activeOffers } from '../src/sim/market'
import { type LoadTier, loadTier, PER_TRIP, RATE_PER_KM } from '../src/sim/money'
import { DEFAULT_LEASE, insuranceDayFor, leaseTerms, monthlyPerDay } from '../src/sim/ownership'
import type { LngLat, Offer, Trailer, Vehicle } from '../src/sim/types'
import { hasTacho, vehicleModel, type VehicleClass } from '../src/sim/vehicles'
import { catalogTrailer, catalogVehicle } from '../src/data/catalog'
import { townById } from '../src/data/places'

const H = 3_600_000
const DAY = 24 * H
/** Poniedziałek 00:00 (czas lokalny), od którego liczymy. */
const START = new Date(2026, 10, 2).getTime()
const DAYS = 28
const BASE = townById('lodz')
/** Oferty z załadunkiem dalej niż tyle od teraz gracz pomija (nie planuje na kilka dni). */
const HORIZON = 20 * H

interface Setup {
  label: string
  catalogId: string
  trailerCatalogId?: string
  ads: boolean
  market: boolean
}

const ALL_SETUPS: Setup[] = [
  { label: 'Bus blaszak, ogłoszenia', catalogId: 'ford-transit', ads: true, market: false },
  { label: 'Bus plandeka, ogłoszenia', catalogId: 'iveco-daily-tarp', ads: true, market: false },
  { label: 'Bus blaszak, ogł. + giełda', catalogId: 'ford-transit', ads: true, market: true },
  { label: 'Bus plandeka, ogł. + giełda', catalogId: 'iveco-daily-tarp', ads: true, market: true },
  { label: 'Solówka firanka, ogłoszenia', catalogId: 'man-tgm-tarp', ads: true, market: false },
  { label: 'Solówka firanka, ogł. + giełda', catalogId: 'man-tgm-tarp', ads: true, market: true },
  { label: 'Zestaw firanka, giełda', catalogId: 'volvo-fh', trailerCatalogId: 'schmitz-varios', ads: false, market: true },
]

/** `ECON_SETUPS=bus` liczy tylko warianty, których nazwa zawiera ten tekst (bez wielkości liter). */
const SETUPS = ALL_SETUPS.filter((s) => !process.env.ECON_SETUPS || s.label.toLowerCase().includes(process.env.ECON_SETUPS.toLowerCase()))

function makeVehicle(catalogId: string, trailerId: string | null): Vehicle {
  const c = catalogVehicle(catalogId)
  return {
    id: 'v1',
    name: '101',
    catalogId,
    plate: 'EL 0000',
    finance: { price: c.price, since: START, lease: null },
    model: c.type,
    trailerId,
    pos: BASE.pos,
    atBase: true,
    locName: BASE.name,
    jobs: [],
    loggedPhase: -1,
  }
}

function makeTrailer(catalogId: string): Trailer {
  const c = catalogTrailer(catalogId)
  return {
    id: 't1',
    name: '501',
    catalogId,
    plate: 'EL 0001',
    finance: { price: c.price, since: START, lease: null },
    model: c.type,
    vehicleId: 'v1',
    pos: BASE.pos,
    atBase: true,
    locName: BASE.name,
  }
}

/** Wariant zasad do porównania: dzień wolny i inne stawki (opłata za kurs, zł/km) niż w grze. */
interface Variant {
  label: string
  sundayOff: boolean
  rates?: Partial<Record<LoadTier, [perTrip: number, perKm: number]>>
}

const ALL_VARIANTS: Variant[] = [
  { label: 'Zasady z gry', sundayOff: false },
  { label: 'Niedziela wolna', sundayOff: true },
]
/** `ECON_VARIANTS=0,3` liczy tylko wybrane warianty (indeksy), bo cały model trwa kilka minut. */
const VARIANTS = process.env.ECON_VARIANTS ? process.env.ECON_VARIANTS.split(',').map((i) => ALL_VARIANTS[Number(i)]) : ALL_VARIANTS

/** Stawka oferty w wariancie: ta sama oferta przeliczona z innej opłaty za kurs i stawki za km. */
function priceIn(variant: Variant, o: Offer): number {
  const tier = loadTier(o)
  const r = variant.rates?.[tier]
  if (!r) return o.price
  return Math.round((o.price * (r[0] + o.estKm * r[1])) / (PER_TRIP[tier] + o.estKm * RATE_PER_KM[tier]))
}

const isSunday = (t: number) => new Date(t).getDay() === 0
const mondayMorning = (t: number) => new Date(t).setHours(24 + 6, 0, 0, 0)

interface Result {
  income: number
  fuel: number
  road: number
  orders: number
  loadedKm: number
  emptyKm: number
  nightsAway: number
}

function run(setup: Setup, seed: number, variant: Variant): Result {
  const trailer = setup.trailerCatalogId ? makeTrailer(setup.trailerCatalogId) : null
  const v = makeVehicle(setup.catalogId, trailer?.id ?? null)
  const tacho = hasTacho(v)
  let hos: Hos | null = withTacho(freshHos(START), tacho)
  let t = START + 6 * H
  let pos: LngLat = BASE.pos
  let place = BASE.name
  const taken = new Set<string>()
  const end = START + DAYS * DAY
  const r: Result = { income: 0, fuel: 0, road: 0, orders: 0, loadedKm: 0, emptyKm: 0, nightsAway: 0 }
  // Pozycja o 2:00 każdej nocy (do diet za noclegi poza bazą).
  let night = START + DAY + 2 * H
  const nights: LngLat[] = []

  while (t < end) {
    if (variant.sundayOff && isSunday(t)) {
      const next = mondayMorning(t)
      while (night < next && night < end) {
        nights.push(pos)
        night += DAY
      }
      t = next
      continue
    }
    const town = place
    const offers: Offer[] = []
    if (setup.ads) offers.push(...activeAds(seed, t, taken, { base: BASE.id, vehicles: [townIdOf(town)] }))
    if (setup.market) offers.push(...activeOffers(seed, t, taken))
    let best: { offer: Offer; score: number; chain: ReturnType<typeof planChain> } | null = null
    for (const o of offers) {
      if (o.loadFrom > t + HORIZON) continue
      // Szybki odsiew: dojazd ponad 250 km w linii prostej nie ma sensu.
      if (haversineM(pos, o.from.pos) > 250_000) continue
      const chain = planChain(v, trailer, { at: t, pos, atBase: false, locName: place, trailerId: trailer?.id ?? null }, [o], hos, true)
      const s = chain.steps[0]
      const fit = stepFit(s)
      if (fit === 'cannot' || fit === 'late') continue
      // Kurs musi się skończyć przed niedzielą, jeśli niedziela wolna.
      if (variant.sundayOff && (isSunday(s.unloadEnd) || isSunday(s.departAt))) continue
      const score = (s.profit - o.price + priceIn(variant, o)) / ((s.unloadEnd - t) / H)
      if (!best || score > best.score) best = { offer: o, score, chain }
    }
    let next: number
    if (best) {
      const s = best.chain.steps[0]
      taken.add(best.offer.id)
      r.income += priceIn(variant, best.offer)
      r.fuel += s.fuel.cost
      r.road += s.fuel.road
      r.orders++
      r.loadedKm += best.offer.estKm
      r.emptyKm += s.emptyM / 1000
      next = s.unloadEnd
      hos = best.chain.end.hos
      // Pozycje o 2:00 w czasie kursu: przed załadunkiem w A (pojazd jedzie tam wcześniej), potem w B.
      while (night < next && night < end) {
        nights.push(night < s.loadStart ? best.offer.from.pos : best.offer.to.pos)
        night += DAY
      }
      pos = best.offer.to.pos
      place = best.offer.to.townId
    } else {
      next = t + H
      while (night < next && night < end) {
        nights.push(pos)
        night += DAY
      }
    }
    t = next
  }
  r.nightsAway = nights.filter((p) => haversineM(p, BASE.pos) > 30_000).length
  return r
}

/** Miejsce zapisujemy jako id miejscowości (start: baza). */
const townIdOf = (place: string) => (place === BASE.name ? BASE.id : place)

const zl = (n: number) => Math.round(n).toLocaleString('pl-PL').padStart(8)

describe('ekonomia', () => {
  it('zysk tygodniowy wg klasy pojazdu', () => {
    const SEEDS = [11, 23, 37]
    const rows: string[] = []
    for (const variant of VARIANTS) {
      rows.push('', `== ${variant.label} ==`)
      rows.push(
        ['Wariant'.padEnd(32), 'Cena', 'Kursy/tydz', 'km ład.', 'km pust.', 'Przychód', 'Paliwo', 'Drogi', 'Kierowca', 'Diety', 'Leasing', 'Ubezp.', 'Giełda', 'ZYSK/tydz', 'Zysk/kurs', 'Zysk/1000 zł', 'Wpłata'].join(' | '),
      )
      for (const setup of SETUPS) {
        const res = SEEDS.map((s) => run(setup, s, variant))
        const avg = (f: (r: Result) => number) => res.reduce((a, r) => a + f(r), 0) / res.length / (DAYS / 7)
        const v = catalogVehicle(setup.catalogId)
        const tr = setup.trailerCatalogId ? catalogTrailer(setup.trailerCatalogId) : null
        const cls: VehicleClass = vehicleModel({ model: v.type } as Vehicle).cls
        const price = v.price + (tr?.price ?? 0)
        const lease = leaseTerms(v.price, DEFAULT_LEASE, START)
        const leaseT = tr ? leaseTerms(tr.price, DEFAULT_LEASE, START) : null
        const week = {
          income: avg((r) => r.income),
          fuel: avg((r) => r.fuel),
          road: avg((r) => r.road),
          wage: WAGE_DAY[LICENSE_FOR[cls]] * 7,
          diets: avg((r) => r.nightsAway) * NIGHT_AWAY,
          lease: (monthlyPerDay(lease.monthly) + (leaseT ? monthlyPerDay(leaseT.monthly) : 0)) * 7,
          ins: (insuranceDayFor(cls, v.price) + (tr ? insuranceDayFor('trailer', tr.price) : 0)) * 7,
          market: setup.market ? MARKET_FEE_DAY * 7 : 0,
        }
        const profit = week.income - week.fuel - week.road - week.wage - week.diets - week.lease - week.ins - week.market
        const orders = avg((r) => r.orders)
        const down = lease.down + (leaseT?.down ?? 0)
        rows.push(
          [
            setup.label.padEnd(32),
            zl(price),
            orders.toFixed(1).padStart(5),
            zl(avg((r) => r.loadedKm)),
            zl(avg((r) => r.emptyKm)),
            zl(week.income),
            zl(week.fuel),
            zl(week.road),
            zl(week.wage),
            zl(week.diets),
            zl(week.lease),
            zl(week.ins),
            zl(week.market),
            zl(profit),
            zl(profit / orders),
            (profit / (price / 1000)).toFixed(1).padStart(6),
            zl(down),
          ].join(' | '),
        )
      }
    }
    writeFileSync(process.env.ECON_OUT ?? 'scripts/economy.out.txt', `\nModel ekonomii: ${DAYS} dni, baza ${BASE.name}, średnia z ${SEEDS.length} ziaren, kwoty na tydzień\n` + rows.join('\n'))
  }, 600_000)
})

