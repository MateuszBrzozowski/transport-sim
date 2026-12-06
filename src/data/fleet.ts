import type { Place, Trailer, Vehicle } from '../sim/types'
import type { TrailerModelId, VehicleModelId } from '../sim/vehicles'

/** Na start firma ma każdy typ po jednym (do testów), ciągniki dwa. */
const VEHICLES: [string, VehicleModelId, string | null][] = [
  ['BUS-01', 'van', null],
  ['BUS-02', 'van_tarp', null],
  ['SOL-01', 'rigid_tarp', null],
  ['SOL-02', 'rigid_reefer', null],
  ['WYW-01', 'rigid_tipper', null],
  ['HDS-01', 'rigid_hds', null],
  ['CIĄ-01', 'tractor', 't1'],
  ['CIĄ-02', 'tractor', 't2'],
]

const TRAILERS: [string, TrailerModelId][] = [
  ['NAC-01', 'semi_tarp'],
  ['NAC-02', 'semi_reefer'],
  ['NAC-03', 'semi_tipper'],
  ['NAC-04', 'semi_tank'],
  ['NAC-05', 'semi_silo'],
  ['NAC-06', 'semi_lowbed'],
]

export function startingFleet(base: Place): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const vehicles: Vehicle[] = VEHICLES.map(([name, model, trailerId], i) => ({
    id: `v${i + 1}`,
    name,
    model,
    trailerId,
    pos: base.pos,
    atBase: true,
    locName: base.name,
    jobs: [],
    loggedPhase: -1,
  }))
  const trailers: Trailer[] = TRAILERS.map(([name, model], i) => {
    const id = `t${i + 1}`
    return {
      id,
      name,
      model,
      vehicleId: vehicles.find((v) => v.trailerId === id)?.id ?? null,
      pos: base.pos,
      atBase: true,
      locName: base.name,
    }
  })
  return { vehicles, trailers }
}
