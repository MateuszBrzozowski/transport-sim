import { describe, expect, it } from 'vitest'
import { startingDrivers } from '../sim/drivers'
import { catalogTrailer, catalogVehicle } from './catalog'
import { SCENARIOS, defaultPlatePrefix, scenarioById, startingFleet } from './fleet'
import { DEFAULT_BASE, baseIn, townById } from './places'

describe('scenariusze floty startowej', () => {
  it('każdy scenariusz ma modele z katalogu, unikalne numery i poprawne naczepy', () => {
    for (const s of SCENARIOS) {
      s.vehicles.forEach(([, c]) => expect(() => catalogVehicle(c)).not.toThrow())
      s.trailers.forEach(([, c]) => expect(() => catalogTrailer(c)).not.toThrow())
      const names = [...s.vehicles.map(([n]) => n), ...s.trailers.map(([n]) => n)]
      expect(new Set(names).size).toBe(names.length)
      for (const [, , tr] of s.vehicles) if (tr) expect(s.trailers.some(([n]) => n === tr)).toBe(true)
    }
  })

  it('flota testowa: każdy typ, ciągniki z podpiętymi naczepami (domyślny scenariusz)', () => {
    const { vehicles, trailers } = startingFleet(DEFAULT_BASE)
    expect(vehicles).toHaveLength(8)
    expect(trailers).toHaveLength(6)
    for (const v of vehicles.filter((x) => x.trailerId)) {
      expect(trailers.find((t) => t.id === v.trailerId)?.vehicleId).toBe(v.id)
    }
    expect(vehicles.find((v) => v.name === '301')?.trailerId).toBe('t1')
    expect(trailers.find((t) => t.name === '502')?.vehicleId).toBe(vehicles.find((v) => v.name === '302')?.id)
  })

  it('mała firma: jeden bus w leasingu, bez naczep, jeden kierowca', () => {
    const base = baseIn(townById('krakow'))
    const { vehicles, trailers } = startingFleet(base, 1000, 7, 'van')
    expect(vehicles).toHaveLength(1)
    expect(trailers).toHaveLength(0)
    expect(vehicles[0]).toMatchObject({ name: '101', model: 'van', atBase: true, pos: base.pos, trailerId: null })
    expect(vehicles[0].finance.lease).toBeTruthy()
    expect(startingDrivers(7, vehicles, 1000)).toHaveLength(1)
  })

  it('baza w miejscowości ustawia wyróżnik tablic', () => {
    const base = baseIn(townById('krakow'))
    expect(base).toMatchObject({ id: 'krakow', name: 'Kraków' })
    expect(defaultPlatePrefix(base)).toBe('KK')
    const { vehicles } = startingFleet(base, 0, 3, 'test')
    expect(vehicles.every((v) => v.plate.startsWith('KK'))).toBe(true)
  })

  it('nieznany scenariusz daje pierwszy z listy', () => {
    expect(scenarioById('x' as never).id).toBe(SCENARIOS[0].id)
  })
})
