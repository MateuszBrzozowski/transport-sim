import { mulberry32 } from '../sim/rng'
import { DEFAULT_LEASE, leaseTerms } from '../sim/ownership'
import type { Place, Trailer, Vehicle } from '../sim/types'
import { catalogTrailer, catalogVehicle } from './catalog'
import { randomPlate, suggestPlatePrefix } from './plates'

/** Pojazd startowy: numer boczny, model z katalogu, numer boczny podpiętej naczepy (albo null). */
type StartVehicle = [name: string, catalogId: string, trailer: string | null]
/** Naczepa startowa: numer boczny, model z katalogu. */
type StartTrailer = [name: string, catalogId: string]

export type ScenarioId = 'test' | 'van'

/**
 * Scenariusz floty startowej. Na razie dotyczy tylko floty (saldo jest wspólne, `START_BALANCE`);
 * gdy dojdą bank i kredyty, tu jest miejsce na saldo i zobowiązania startowe scenariusza.
 */
export interface Scenario {
  id: ScenarioId
  name: string
  description: string
  vehicles: StartVehicle[]
  trailers: StartTrailer[]
}

/**
 * Numery boczne: busy 1xx, solówki 2xx, ciągniki 3xx, naczepy 5xx. Cała flota startowa jest w leasingu
 * od chwili startu firmy (wpłata własna już zapłacona). Kierowców jest tylu, ilu pojazdów.
 */
export const SCENARIOS: Scenario[] = [
  {
    id: 'test',
    name: 'Flota testowa',
    description: 'Każdy typ po jednym, ciągniki dwa, sześć naczep. Do sprawdzania wszystkich mechanik.',
    vehicles: [
      ['101', 'ford-transit', null],
      ['102', 'iveco-daily-tarp', null],
      ['201', 'man-tgm-tarp', null],
      ['202', 'daf-xd-reefer', null],
      ['203', 'volvo-fmx-tipper', null],
      ['204', 'scania-p-hds', null],
      ['301', 'volvo-fh', '501'],
      ['302', 'scania-r', '502'],
    ],
    trailers: [
      ['501', 'schmitz-varios'],
      ['502', 'schmitz-sko'],
      ['503', 'wielton-nw'],
      ['504', 'kassbohrer-tank'],
      ['505', 'feldbinder-silo'],
      ['506', 'faymonville-lowbed'],
    ],
  },
  {
    id: 'van',
    name: 'Mała firma z busem',
    description: 'Jeden bus i jeden kierowca. Początek firmy: resztę floty kupujesz w sklepie.',
    vehicles: [['101', 'ford-transit', null]],
    trailers: [],
  },
]

export const DEFAULT_SCENARIO: ScenarioId = 'test'

export const scenarioById = (id: ScenarioId): Scenario => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0]

/** Wyróżnik tablic dla bazy (podpowiedź); gdy brak, „EL”. */
export const defaultPlatePrefix = (base: Place) => suggestPlatePrefix(base.id) ?? 'EL'

export function startingFleet(
  base: Place,
  now = 0,
  seed = 1,
  scenario: ScenarioId = DEFAULT_SCENARIO,
): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const sc = scenarioById(scenario)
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

  const trailerIdOf = (name: string) => `t${sc.trailers.findIndex(([n]) => n === name) + 1}`
  const vehicles: Vehicle[] = sc.vehicles.map(([name, catalogId, trailer], i) => {
    const c = catalogVehicle(catalogId)
    return {
      id: `v${i + 1}`,
      name,
      catalogId,
      plate: plate(),
      finance: finance(c.price),
      model: c.type,
      trailerId: trailer ? trailerIdOf(trailer) : null,
      ...spot,
      jobs: [],
      loggedPhase: -1,
    }
  })
  const trailers: Trailer[] = sc.trailers.map(([name, catalogId], i) => {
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
