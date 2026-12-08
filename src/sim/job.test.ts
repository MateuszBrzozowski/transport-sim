import { describe, expect, it } from 'vitest'
import { type Leg, atBaseAt, baseArrivalAt, buildPhases, cutQueue, isLoaded, jobEndsAt, phaseIndexAt, queueEnd, vehicleView } from './job'
import { DAILY_REST, H, type Hos, MIN, NIGHT_REST, advance, freshHos, withTacho } from './hos'
import type { Job, Route, Vehicle } from './types'

const line = (from: [number, number], to: [number, number], durationS: number): Route => ({
  coords: [from, to],
  cumTime: [0, durationS],
  distanceM: 1000,
  durationS,
})

const T0 = 1_000_000
const toA = line([0, 0], [0, 1], 100)
const aToB = line([0, 1], [1, 1], 200)

const job: Job = {
  kind: 'order',
  orderId: 'o1',
  endPlaceName: 'B',
  phases: buildPhases(T0, [0, 0], [
    { kind: 'drive', label: 'Dojazd do: A', route: toA },
    { kind: 'load', label: 'Załadunek: A', durationS: 50 },
    { kind: 'drive', label: 'Transport do: B', route: aToB },
    { kind: 'unload', label: 'Rozładunek: B', durationS: 30 },
  ]),
}

const truck: Vehicle = { id: 'v', name: 'T', catalogId: 'ford-transit', plate: 'EL 1', finance: { price: 0, since: 0, lease: null }, model: 'van', trailerId: null, pos: [0, 0], atBase: false, locName: '', jobs: [job], loggedPhase: 0 }
const s = (sec: number) => T0 + sec * 1000

describe('buildPhases', () => {
  it('układa etapy jeden po drugim', () => {
    expect(job.phases.map((p) => [(p.startAt - T0) / 1000, (p.endAt - T0) / 1000])).toEqual([
      [0, 100],
      [100, 150],
      [150, 350],
      [350, 380],
    ])
    expect(jobEndsAt(job)).toBe(s(380))
  })

  it('załadunek dzieje się na końcu trasy dojazdu', () => {
    const load = job.phases[1]
    expect(load.kind === 'load' && load.pos).toEqual([0, 1])
  })
})

describe('phaseIndexAt', () => {
  it('wskazuje bieżący etap, a po końcu ostatni', () => {
    expect(phaseIndexAt(job, s(0))).toBe(0)
    expect(phaseIndexAt(job, s(120))).toBe(1)
    expect(phaseIndexAt(job, s(150))).toBe(2)
    expect(phaseIndexAt(job, s(9999))).toBe(3)
  })
})

describe('vehicleView', () => {
  it('w trakcie jazdy jedzie po trasie', () => {
    const v = vehicleView(truck, s(50))
    expect(v.mode).toBe('drive')
    expect(v.pos).toEqual([0, 0.5])
    expect(v.label).toBe('Dojazd do: A')
  })

  it('podczas załadunku stoi w punkcie A', () => {
    const v = vehicleView(truck, s(125))
    expect(v.mode).toBe('work')
    expect(v.pos).toEqual([0, 1])
    expect(v.phaseProgress).toBeCloseTo(0.5)
  })

  it('bez zadania stoi w miejscu postoju', () => {
    expect(vehicleView({ ...truck, jobs: [], atBase: true }, s(0)).mode).toBe('base')
    expect(vehicleView({ ...truck, jobs: [], locName: 'Gdańsk' }, s(0)).label).toContain('Gdańsk')
  })
})

describe('oczekiwanie na okno załadunku', () => {
  const legs = (until: number) =>
    buildPhases(T0, [0, 0], [
      { kind: 'drive', label: 'Dojazd', route: toA },
      { kind: 'wait', label: 'Czeka', until },
      { kind: 'load', label: 'Załadunek', durationS: 50 },
    ])

  it('pojazd przed oknem czeka do jego początku', () => {
    const phases = legs(s(400))
    expect(phases.map((p) => p.kind)).toEqual(['drive', 'wait', 'load'])
    expect(phases[1].startAt).toBe(s(100))
    expect(phases[2].startAt).toBe(s(400))
  })

  it('spóźniony pojazd nie czeka', () => {
    expect(legs(s(50)).map((p) => p.kind)).toEqual(['drive', 'load'])
  })

  it('w trakcie czekania stoi w A w trybie „wait”', () => {
    const v = vehicleView({ ...truck, jobs: [{ ...job, phases: legs(s(400)) }] }, s(200))
    expect(v.mode).toBe('wait')
    expect(v.pos).toEqual([0, 1])
  })
})

describe('kolejka zadań', () => {
  const second: Job = {
    kind: 'order',
    orderId: 'o2',
    endPlaceName: 'C',
    phases: buildPhases(jobEndsAt(job), [1, 1], [{ kind: 'drive', label: 'Do C', route: line([1, 1], [2, 1], 100) }]),
  }
  const queued: Vehicle = { ...truck, jobs: [job, second] }

  it('koniec kolejki to miejsce i czas końca ostatniego zadania', () => {
    expect(queueEnd(queued, s(10))).toMatchObject({ at: s(480), pos: [2, 1], atBase: false, locName: 'C' })
    expect(queueEnd({ ...truck, jobs: [] }, s(10))).toMatchObject({ at: s(10), pos: [0, 0] })
  })

  it('pokazuje drugie zadanie, gdy pierwsze minęło, a nie zostało rozliczone', () => {
    expect(vehicleView(queued, s(400)).label).toBe('Do C')
  })

  it('zdjęcie zadania z kolejki zdejmuje też późniejsze', () => {
    const { vehicle, releasedOrderIds } = cutQueue(queued, 0, s(50), () => 'X')
    expect(releasedOrderIds).toEqual(['o1', 'o2'])
    expect(vehicle.jobs).toEqual([])
    // Zatrzymuje się w połowie dojazdu.
    expect(vehicle.pos).toEqual([0, 0.5])
    expect(vehicle.locName).toBe('X')
  })

  it('zdjęcie zadania czekającego w kolejce nie rusza bieżącego', () => {
    const { vehicle, releasedOrderIds } = cutQueue(queued, 1, s(50), () => 'X')
    expect(releasedOrderIds).toEqual(['o2'])
    expect(vehicle.jobs).toEqual([job])
    expect(vehicle.pos).toEqual(truck.pos)
  })

  it('towar jest załadowany od początku załadunku', () => {
    expect(isLoaded(job, s(99))).toBe(false)
    expect(isLoaded(job, s(100))).toBe(true)
  })
})

describe('powrót do bazy z odpoczynkiem', () => {
  const home = line([1, 1], [0, 0], 600)
  const H = 3_600_000

  it('odpoczynek w bazie po dojeździe: bus śpi 9 h, ciężarówka bez stanu pracy 11 h', () => {
    const bus = withTacho(freshHos(T0), false)
    const p = buildPhases(T0, [1, 1], [{ kind: 'drive', label: 'Powrót do bazy', route: home }, { kind: 'rest', label: 'w bazie' }], bus)
    expect(p[1]).toMatchObject({ kind: 'rest', rest: 'daily', label: 'Odpoczynek w bazie', pos: [0, 0], startAt: s(600), endAt: s(600) + NIGHT_REST })
    const q = buildPhases(T0, [1, 1], [{ kind: 'drive', label: 'Powrót do bazy', route: home }, { kind: 'rest', label: 'w bazie' }])
    expect(q[1].endAt - q[1].startAt).toBe(DAILY_REST)
  })

  it('zdjęcie powrotu w czasie odpoczynku: pojazd zostaje w bazie', () => {
    const ret: Job = {
      kind: 'return',
      orderId: null,
      endPlaceName: 'Baza',
      restAtEnd: true,
      phases: buildPhases(T0, [1, 1], [{ kind: 'drive', label: 'Powrót do bazy', route: home }, { kind: 'rest', label: 'w bazie' }]),
    }
    const v = { ...truck, jobs: [ret] }
    expect(cutQueue(v, 0, s(600) + H, () => 'X').vehicle).toMatchObject({ atBase: true, pos: [0, 0], jobs: [] })
    expect(cutQueue(v, 0, s(300), () => 'X').vehicle.atBase).toBe(false)
  })

  it('w czasie odpoczynku pojazd jest w bazie (bez diety za noc), w czasie jazdy nie', () => {
    const ret: Job = {
      kind: 'return',
      orderId: null,
      endPlaceName: 'Baza',
      restAtEnd: true,
      phases: buildPhases(T0, [1, 1], [{ kind: 'drive', label: 'Powrót do bazy', route: home }, { kind: 'rest', label: 'w bazie' }]),
    }
    const v = { ...truck, atBase: false, jobs: [ret] }
    expect(baseArrivalAt(ret)).toBe(s(600))
    expect(atBaseAt(v, s(300))).toBe(false)
    expect(atBaseAt(v, s(600) + H)).toBe(true)
    expect(baseArrivalAt({ ...ret, phases: ret.phases.slice(0, 1) })).toBe(null)
  })
})

describe('odpoczynek dobowy w dojeździe do okna załadunku', () => {
  // Kierowca od 1:00 w pracy: o 16:00 kończy mu się dzień (24 h − 9 h skróconego odpoczynku = 15 h).
  const day = new Date(2026, 11, 9, 0, 0).getTime()
  const at = (h: number, m = 0) => day + h * H + m * MIN
  const tired = (): Hos => ({ ...advance(freshHos(at(1)), 15 * H, 'work'), at: at(16) })
  const road = (ms: number) => line([0, 0], [0, 1], ms / 1000)
  const order = (loadFrom: number) => [
    { kind: 'drive', label: 'Dojazd', route: road(80 * MIN) },
    { kind: 'wait', label: 'Czeka na okno', until: loadFrom },
    { kind: 'load', label: 'Załadunek', durationS: 30 * 60 },
    { kind: 'drive', label: 'Transport', route: line([0, 1], [1, 1], (5 * H + 10 * MIN) / 1000) },
    { kind: 'unload', label: 'Rozładunek', durationS: 45 * 60 },
  ] satisfies Leg[]

  it('odpoczynek trwa do wyjazdu na styk z oknem: dojazd, załadunek i transport w jednym dniu pracy', () => {
    const phases = buildPhases(at(16), [0, 0], order(at(24 + 11)), tired())
    const toA = phases[0]
    expect(toA.kind === 'drive' && toA.rests?.map((r) => r.kind)).toEqual(['daily'])
    expect(toA.endAt).toBe(at(24 + 11))
    expect(phases.map((p) => p.kind)).toEqual(['drive', 'load', 'drive', 'unload'])
    const transport = phases[2]
    // Tylko przerwa 45 min, bez drugiego odpoczynku dobowego.
    expect(transport.kind === 'drive' && transport.rests?.map((r) => r.kind)).toEqual(['break'])
    expect(phases[3].endAt).toBe(at(24 + 11, 30) + 5 * H + 10 * MIN + 45 * MIN + 45 * MIN)
  })

  it('czekanie, które samo jest odpoczynkiem dobowym, zostaje pod załadunkiem', () => {
    const phases = buildPhases(at(16), [0, 0], order(at(48 + 11)), tired())
    expect(phases.map((p) => p.kind)).toEqual(['drive', 'wait', 'load', 'drive', 'unload'])
    const toA = phases[0]
    expect(toA.kind === 'drive' && toA.rests?.[0].ms).toBeLessThan(11 * H)
  })

  it('bez odpoczynku w dojeździe pojazd jedzie od razu i czeka pod załadunkiem', () => {
    const phases = buildPhases(at(8), [0, 0], order(at(14)), freshHos(at(8)))
    expect(phases.map((p) => p.kind)).toEqual(['drive', 'wait', 'load', 'drive', 'unload'])
    expect(phases[0].startAt).toBe(at(8))
  })
})
