import { mulberry32 } from '../sim/rng'
import { DEFAULT_LEASE, leaseTerms } from '../sim/ownership'
import type { Place, Trailer, Vehicle } from '../sim/types'
import { catalogTrailer, catalogVehicle } from './catalog'
import { randomPlate, suggestPlatePrefix } from './plates'

/**
 * Na start firma ma każdy typ po jednym (do testów), ciągniki dwa. Numery boczne: busy 1xx, solówki 2xx,
 * ciągniki 3xx, naczepy 5xx. Cała flota startowa jest w leasingu od chwili startu firmy (wpłata własna już zapłacona).
 */
const VEHICLES: [string, string, string | null][] = [
  ['101', 'ford-transit', null],
  ['102', 'iveco-daily-tarp', null],
  ['201', 'man-tgm-tarp', null],
  ['202', 'daf-xd-reefer', null],
  ['203', 'volvo-fmx-tipper', null],
  ['204', 'scania-p-hds', null],
  ['301', 'volvo-fh', 't1'],
  ['302', 'scania-r', 't2'],
]

const TRAILERS: [string, string][] = [
  ['501', 'schmitz-varios'],
  ['502', 'schmitz-sko'],
  ['503', 'wielton-nw'],
  ['504', 'kassbohrer-tank'],
  ['505', 'feldbinder-silo'],
  ['506', 'faymonville-lowbed'],
]

/** Wyróżnik tablic dla bazy (podpowiedź); gdy brak, „EL”. */
export const defaultPlatePrefix = (base: Place) => suggestPlatePrefix(base.id) ?? 'EL'

export function startingFleet(base: Place, now = 0, seed = 1): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const rand = mulberry32(seed ^ 0x9a7e)
  const prefix = defaultPlatePrefix(base)
  const plates = new Set<string>()
  const plate = () => {
    const p = randomPlate(prefix, rand, plates)
    plates.add(p)
    return p
  }
  const finance = (price: number) => ({ price, since: now, lease: leaseTerms(price, DEFAULT_LEASE, now) })
  const spot = { pos: base.pos, atBase: true, locName: base.name }

  const vehicles: Vehicle[] = VEHICLES.map(([name, catalogId, trailerId], i) => {
    const c = catalogVehicle(catalogId)
    return {
      id: `v${i + 1}`,
      name,
      catalogId,
      plate: plate(),
      finance: finance(c.price),
      model: c.type,
      trailerId,
      ...spot,
      jobs: [],
      loggedPhase: -1,
    }
  })
  const trailers: Trailer[] = TRAILERS.map(([name, catalogId], i) => {
    const id = `t${i + 1}`
    const c = catalogTrailer(catalogId)
    return {
      id,
      name,
      catalogId,
      plate: plate(),
      finance: finance(c.price),
      model: c.type,
      vehicleId: vehicles.find((v) => v.trailerId === id)?.id ?? null,
      ...spot,
    }
  })
  return { vehicles, trailers }
}
