import { describe, expect, it } from 'vitest'
import { activeCandidates, canDrive, licenseText, startingDrivers } from './drivers'
import { BREAK, DAILY_REST, H, freshHos } from './hos'
import { atBaseAt, buildPhases, driveElapsedS, hosAt, vehicleView } from './job'
import { drivenMeters } from './money'
import type { Job, Route, Vehicle } from './types'

// Środa 2 grudnia 2026, 6:00.
const T0 = new Date(2026, 11, 2, 6).getTime()

/** Trasa z punktu (0,0) na wschód: `hours` jazdy, 80 km na godzinę. */
const road = (hours: number): Route => ({
  coords: [
    [0, 0],
    [hours, 0],
  ],
  cumTime: [0, hours * 3600],
  distanceM: hours * 80_000,
  durationS: hours * 3600,
})

const vehicle = (model: Vehicle['model'], jobs: Job[] = []): Vehicle => ({
  id: 'v1',
  name: 'T',
  model,
  catalogId: 'ford-transit',
  plate: 'EL 1',
  finance: { price: 0, since: 0, lease: null },
  trailerId: null,
  pos: [0, 0],
  atBase: true,
  locName: 'Baza',
  jobs,
  loggedPhase: -1,
})

describe('etapy z czasem pracy kierowcy', () => {
  const phases = buildPhases(T0, [0, 0], [{ kind: 'drive', label: 'Jazda', route: road(12) }], freshHos(T0))
  const drive = phases[0]
  if (drive.kind !== 'drive') throw new Error('oczekiwana jazda')

  it('jazda 12 h ma przerwę i odpoczynek dobowy w środku', () => {
    expect(drive.rests?.map((r) => [r.atS / 3600, r.kind])).toEqual([
      [4.5, 'break'],
      [9, 'daily'],
    ])
    expect(drive.endAt - drive.startAt).toBe(12 * H + BREAK + DAILY_REST)
  })

  it('w czasie postoju pojazd stoi, a widok pokazuje odpoczynek', () => {
    const inBreak = T0 + 4.5 * H + 10 * 60_000
    expect(driveElapsedS(drive, inBreak)).toBe(4.5 * 3600)
    const view = vehicleView(vehicle('van', [{ kind: 'return', orderId: null, endPlaceName: 'B', phases }]), inBreak)
    expect(view.mode).toBe('rest')
    expect(view.pos[0]).toBeCloseTo(4.5)
    const after = T0 + 5 * H + BREAK
    expect(driveElapsedS(drive, after)).toBe(5 * 3600)
  })

  it('paliwo liczy się z przejechanej drogi, nie z czasu postoju', () => {
    expect(drivenMeters(phases, T0 + 4.5 * H + 30 * 60_000)).toBeCloseTo(4.5 * 80_000)
    expect(drivenMeters(phases)).toBe(12 * 80_000)
  })

  it('czas pracy z zadań nie liczy się drugi raz', () => {
    const job: Job = { kind: 'return', orderId: null, endPlaceName: 'B', phases }
    const mid = T0 + 3 * H
    const once = hosAt(freshHos(T0), [job], mid)
    expect(once.dayDriveMs).toBe(3 * H)
    const end = T0 + 6 * H
    expect(hosAt(once, [job], end).dayDriveMs).toBe(hosAt(freshHos(T0), [job], end).dayDriveMs)
  })

  it('pojazd poza bazą w trakcie zadania, w bazie po powrocie', () => {
    const job: Job = { kind: 'return', orderId: null, endPlaceName: 'Baza', phases }
    const v = { ...vehicle('van', [job]), atBase: false }
    expect(atBaseAt(v, T0 + H)).toBe(false)
    expect(atBaseAt(v, drive.endAt + 1)).toBe(true)
  })
})

describe('kierowcy', () => {
  it('prawo jazdy: wyższa kategoria obejmuje niższe', () => {
    expect(canDrive('B', vehicle('van'))).toBe(true)
    expect(canDrive('B', vehicle('rigid_tarp'))).toBe(false)
    expect(canDrive('C', vehicle('rigid_tarp'))).toBe(true)
    expect(canDrive('C', vehicle('tractor'))).toBe(false)
    expect(canDrive('CE', vehicle('van'))).toBe(true)
  })

  it('na start po jednym kierowcy z pasującą kategorią na pojazd', () => {
    const vs = [vehicle('van'), { ...vehicle('rigid_tarp'), id: 'v2' }, { ...vehicle('tractor'), id: 'v3' }]
    const ds = startingDrivers(7, vs, T0)
    expect(ds.map((d) => [d.vehicleId, d.license])).toEqual([
      ['v1', 'B'],
      ['v2', 'C'],
      ['v3', 'CE'],
    ])
  })

  it('kandydaci wynikają z ziarna i czasu; zatrudnieni znikają z listy', () => {
    const now = T0 + 3 * 24 * H
    const a = activeCandidates(42, now, new Set())
    expect(activeCandidates(42, now, new Set())).toEqual(a)
    expect(a.length).toBeGreaterThan(0)
    expect(a.every((c) => c.since <= now && now < c.until)).toBe(true)
    expect(activeCandidates(42, now, new Set([a[0].id])).some((c) => c.id === a[0].id)).toBe(false)
  })
})

describe('rynek kandydatów a rozwój firmy', () => {
  it('pula startowa: kandydaci kat. B od założenia firmy, przez 72 h', () => {
    const market = { level: 1 as const, foundedAt: T0, startPool: 6 }
    const pool = activeCandidates(42, T0 + H, new Set(), market).filter((c) => c.id.startsWith('s-'))
    expect(pool).toHaveLength(6)
    expect(pool.every((c) => c.license === 'B')).toBe(true)
    expect(activeCandidates(42, T0 + 73 * H, new Set(), market).some((c) => c.id.startsWith('s-'))).toBe(false)
  })
  it('mała firma: wśród kandydatów przeważa kat. B', () => {
    let b = 0
    let all = 0
    for (let d = 0; d < 60; d++) {
      for (const c of activeCandidates(7, T0 + d * 48 * H, new Set(), { level: 1, foundedAt: 0, startPool: 0 })) {
        all++
        if (c.license === 'B') b++
      }
    }
    expect(b / all).toBeGreaterThan(0.55)
  })
})

describe('licenseText', () => {
  it('wyższa kategoria obejmuje niższe', () => {
    expect(licenseText('B')).toBe('B')
    expect(licenseText('C')).toBe('B, C')
    expect(licenseText('CE')).toBe('B, C, C+E')
  })
})
