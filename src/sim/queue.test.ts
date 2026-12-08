import { describe, expect, it } from 'vitest'
import { buildPhases, jobDepartsAt, jobEndsAt, jobStartsAt, queueEnd } from './job'
import { DAILY_REST, NIGHT_REST, advance, freshHos, withTacho } from './hos'
import { ARRIVE_EARLY_MS, type OrderTimes, approachNeeds, canRedirect, firstMovable, orderLegs, orderPhases, rebuildQueue, redirectTail, retimeJob, stayRoute } from './queue'
import type { Job, LngLat, Route, Vehicle } from './types'

const line = (from: LngLat, to: LngLat, durationS: number): Route => ({
  coords: [from, to],
  cumTime: [0, durationS],
  distanceM: 1000,
  durationS,
})

const T0 = 1_000_000
const s = (sec: number) => T0 + sec * 1000
const P: Record<string, LngLat> = { start: [0, 0], a1: [0, 1], b1: [1, 1], a2: [2, 2], b2: [3, 3], a3: [4, 4], b3: [5, 5] }

const order = (id: string, a: LngLat, b: LngLat, loadFrom = 0): OrderTimes & { id: string; ab: Route } => ({
  id,
  from: { townId: id + 'a', name: id + 'A', pos: a },
  to: { townId: id + 'b', name: id + 'B', pos: b },
  loadFrom,
  loadS: 10,
  unloadS: 10,
  ab: line(a, b, 100),
})
const o1 = order('o1', P.a1, P.b1)
const o2 = order('o2', P.a2, P.b2)
const o3 = order('o3', P.a3, P.b3, s(2000))
const orders = new Map([o1, o2, o3].map((o) => [o.id, o]))
const orderOf = (id: string) => orders.get(id) ?? null

/** Kolejka z dojazdami po 50 s, ułożona jedno po drugim od T0. */
function queue(list: (typeof o1)[]): Job[] {
  const jobs: Job[] = []
  let at = T0
  let pos = P.start
  for (const o of list) {
    const phases = buildPhases(at, pos, orderLegs(o, line(pos, o.from.pos, 50), o.ab))
    const job: Job = { kind: 'order', orderId: o.id, endPlaceName: o.to.name, phases }
    jobs.push(job)
    at = jobEndsAt(job)
    pos = o.to.pos
  }
  return jobs
}

const van = (jobs: Job[]): Vehicle => ({ id: 'v', name: 'V', catalogId: 'ford-transit', plate: 'EL 1', finance: { price: 0, since: 0, lease: null }, model: 'van', trailerId: null, pos: P.start, atBase: false, locName: '', jobs, loggedPhase: 0 })

describe('firstMovable', () => {
  it('trwające zadanie stoi, niezaczęte można przestawiać', () => {
    const v = van(queue([o1, o2, o3]))
    expect(firstMovable(v, s(10))).toBe(1)
    expect(firstMovable(v, s(-1))).toBe(0)
  })

  it('jazda po naczepę zawsze stoi', () => {
    const jobs = queue([o1, o2])
    const trailerJob: Job = { ...jobs[0], kind: 'trailer', orderId: null, trailerId: 't' }
    expect(firstMovable(van([trailerJob, jobs[1]]), s(-1))).toBe(1)
  })
})

describe('approachNeeds', () => {
  it('bez zmiany kolejności używa dotychczasowych dojazdów', () => {
    const v = van(queue([o1, o2, o3]))
    const needs = approachNeeds(v, 1, v.jobs.slice(1), s(10))
    expect(needs.every((n) => n.ready)).toBe(true)
  })

  it('po zamianie trzeba wyznaczyć dojazdy od nowych miejsc startu', () => {
    const v = van(queue([o1, o2, o3]))
    const needs = approachNeeds(v, 1, [v.jobs[2], v.jobs[1]], s(10))
    expect(needs.map((n) => [n.from, n.to, !!n.ready])).toEqual([
      [P.b1, P.a3, false],
      [P.b3, P.a2, false],
    ])
  })

  it('gdy pojazd stoi u celu, dojazd jest zerowy', () => {
    const v = van(queue([o1]))
    const atA = order('x', P.b1, P.b2)
    const job = queue([atA])[0]
    const [need] = approachNeeds(v, 1, [job], s(10))
    expect(need.ready).toEqual(stayRoute(P.b1))
  })
})

describe('rebuildQueue', () => {
  it('układa zadania od nowa jedno po drugim, z oknem załadunku', () => {
    const v = van(queue([o1, o2, o3]))
    const now = s(10)
    const tail = [v.jobs[2], v.jobs[1]]
    const approaches = approachNeeds(v, 1, tail, now).map((n) => n.ready ?? line(n.from, n.to, 70))
    const jobs = rebuildQueue(v, 1, tail, approaches, orderOf, now)
    expect(jobs.map((j) => j.orderId)).toEqual(['o1', 'o3', 'o2'])
    expect(jobs[0]).toBe(v.jobs[0])
    // o3 startuje po o1 i czeka na swoje okno załadunku.
    expect(jobStartsAt(jobs[1])).toBe(jobEndsAt(jobs[0]))
    expect(jobs[1].phases.find((p) => p.kind === 'load')!.startAt).toBe(s(2000))
    expect(jobStartsAt(jobs[2])).toBe(jobEndsAt(jobs[1]))
    // Trasa A→B zostaje ta sama, dojazd nowy.
    const drives = jobs[2].phases.filter((p) => p.kind === 'drive')
    expect(drives.map((p) => p.kind === 'drive' && p.route.coords[0])).toEqual([P.b3, P.a2])
    expect(queueEnd({ ...v, jobs }, now).pos).toEqual(P.b2)
  })

  it('zdjęcie zadania ze środka nie kasuje kolejnych', () => {
    const v = van(queue([o1, o2, o3]))
    const now = s(10)
    const tail = [v.jobs[2]]
    const approaches = approachNeeds(v, 1, tail, now).map((n) => n.ready ?? line(n.from, n.to, 70))
    const jobs = rebuildQueue(v, 1, tail, approaches, orderOf, now)
    expect(jobs.map((j) => j.orderId)).toEqual(['o1', 'o3'])
    expect(jobs[1].phases[0].kind === 'drive' && jobs[1].phases[0].route.coords[0]).toEqual(P.b1)
  })

  it('zadanie nie startuje w przeszłości', () => {
    const v = van(queue([o1, o2]))
    const now = s(5000)
    const jobs = rebuildQueue(v, 0, [v.jobs[1]], [line(P.start, P.a2, 50)], orderOf, now)
    expect(jobStartsAt(jobs[0])).toBe(now)
  })
})

describe('wyjazd na czas', () => {
  const T = 1_000_000_000
  const H = 3_600_000
  const road = (from: [number, number], to: [number, number], hours: number) => ({
    coords: [from, to] as [number, number][],
    cumTime: [0, hours * 3600],
    distanceM: hours * 80_000,
    durationS: hours * 3600,
  })
  const o = {
    from: { townId: 'a', name: 'A', pos: [0, 1] as [number, number] },
    to: { townId: 'b', name: 'B', pos: [1, 1] as [number, number] },
    loadFrom: T + 10 * H,
    loadS: 1800,
    unloadS: 1800,
  }
  const toA = road([0, 0], [0, 1], 2)
  const aToB = road([0, 1], [1, 1], 3)

  it('od razu: jedzie teraz i czeka pod załadunkiem', () => {
    const p = orderPhases(T, [0, 0], o, toA, aToB, null, false)
    expect(p[0].kind).toBe('drive')
    expect(p[1]).toMatchObject({ kind: 'wait', startAt: T + 2 * H, endAt: o.loadFrom })
  })

  it('na czas: stoi na miejscu i rusza tak, żeby być pół godziny przed oknem', () => {
    const p = orderPhases(T, [0, 0], o, toA, aToB, null, true)
    expect(p[0]).toMatchObject({ kind: 'wait', depart: true, startAt: T, endAt: o.loadFrom - ARRIVE_EARLY_MS - 2 * H })
    expect(p[1]).toMatchObject({ kind: 'drive', endAt: o.loadFrom - ARRIVE_EARLY_MS })
    const job = { kind: 'order' as const, orderId: 'o', endPlaceName: 'B', phases: p }
    expect(jobDepartsAt(job)).toBe(p[0].endAt)
  })

  it('na czas, ale i tak nie zdąży: rusza od razu', () => {
    const late = { ...o, loadFrom: T + H }
    expect(orderPhases(T, [0, 0], late, toA, aToB, null, true)[0].kind).toBe('drive')
  })

  it('z czasem pracy kierowcy: przerwy w drodze przesuwają wyjazd wcześniej', () => {
    const far = road([0, 0], [0, 1], 6)
    const p = orderPhases(T, [0, 0], { ...o, loadFrom: T + 20 * H }, far, aToB, freshHos(T), true)
    const drive = p.find((x) => x.kind === 'drive')!
    expect(drive.endAt).toBeLessThanOrEqual(T + 20 * H - ARRIVE_EARLY_MS)
    expect(drive.endAt).toBeGreaterThan(T + 20 * H - ARRIVE_EARLY_MS - 60_000)
  })

  it('na czas po długim dniu: odpoczynek dobowy w miejscu i wyjazd rano, nie wieczorem', () => {
    // Dzień pracy od T; o T+15,5 h kierowca jest w bazie i musi odpocząć, zanim gdziekolwiek pojedzie.
    // Załadunek kilka minut drogi dalej, okno od T+25 h: po 9 h odpoczynku dojedzie po T+24,5 h, ale przed oknem.
    const evening = T + 15.5 * H
    const tired = { ...freshHos(T), at: evening, restMs: 0, dayStart: T, dayDriveMs: 9 * H, contDriveMs: 30 * 60_000 }
    const near = road([0, 0], [0, 1], 0.1)
    const p = orderPhases(evening, [0, 0], { ...o, loadFrom: T + 25 * H }, near, aToB, tired, true)
    const job = { kind: 'order' as const, orderId: 'o', endPlaceName: 'B', phases: p }
    const drive = p.find((x) => x.kind === 'drive')!
    expect(p[0]).toMatchObject({ kind: 'wait', depart: true, startAt: evening })
    expect(jobDepartsAt(job)).toBe(evening + 9 * H)
    expect(drive.rests ?? []).toEqual([])
    expect(drive.endAt).toBeLessThan(o.loadFrom + 15 * H)
    // „Od razu” zostaje jak było: jazda z odpoczynkiem na początku.
    const now = orderPhases(evening, [0, 0], { ...o, loadFrom: T + 25 * H }, near, aToB, tired, false)
    expect(now[0]).toMatchObject({ kind: 'drive', startAt: evening })
  })

  it('na czas, gdy postój do wyjazdu byłby za krótki na odpoczynek: śpi na miejscu startu, wyjeżdża rano', () => {
    // Powrót do bazy o T+15,5 h (dzień pracy od T+2,5 h, jeszcze może jechać), załadunek kilka minut dalej od T+25 h.
    // Wyjazd o T+24,4 h dałby tylko 8,9 h postoju (za mało na odpoczynek dobowy), więc nie wolno wyjechać wieczorem.
    const evening = T + 15.5 * H
    const h = { ...freshHos(T), at: evening, restMs: 0, dayStart: T + 2.5 * H, dayDriveMs: 8 * H, contDriveMs: 30 * 60_000 }
    const near = road([0, 0], [0, 1], 0.1)
    const order = { ...o, loadFrom: T + 25 * H }
    const p = orderPhases(evening, [0, 0], order, near, aToB, h, true)
    const job = { kind: 'order' as const, orderId: 'o', endPlaceName: 'B', phases: p }
    const drive = p.find((x) => x.kind === 'drive')!
    expect(jobDepartsAt(job)).toBeGreaterThanOrEqual(evening + 9 * H)
    expect(drive.rests ?? []).toEqual([])
    expect(drive.endAt).toBeLessThanOrEqual(order.loadFrom)
  })
  it('na czas, powrót wieczorem, okno o świcie, którego nie da się zdążyć: śpi w bazie, nie pod załadunkiem', () => {
    // Dzień pracy od T (do T+15 h przy skróconym odpoczynku), powrót do bazy o T+13 h 07 min. Załadunek 5 min dalej od T+22 h:
    // wyjazd od razu = 8 h 46 min czekania pod klientem i dosypianie przed załadunkiem; lepiej 9 h w bazie i wyjazd rano.
    const evening = T + 13 * H + 7 * 60_000
    const h = { ...freshHos(T), at: evening, restMs: 0, dayStart: T, dayDriveMs: 8 * H, contDriveMs: 30 * 60_000 }
    const near = road([0, 0], [0, 1], 5 / 60)
    const order = { ...o, loadFrom: T + 22 * H }
    const direct = orderPhases(evening, [0, 0], order, near, aToB, h, false)
    const p = orderPhases(evening, [0, 0], order, near, aToB, h, true)
    const job = { kind: 'order' as const, orderId: 'o', endPlaceName: 'B', phases: p }
    const loadAt = (ph: typeof p) => ph.find((x) => x.kind === 'load')!.startAt
    expect(jobDepartsAt(job)).toBeGreaterThanOrEqual(evening + 9 * H)
    expect(p.some((x) => x.kind === 'rest')).toBe(false)
    expect(loadAt(p)).toBeLessThanOrEqual(loadAt(direct))
  })

  it('na czas, gdy kierowca śpi od kilku godzin: przespany czas się liczy, wyjazd pod okno, nie 9 h od teraz', () => {
    // Bus: dzień pracy od T (15 h jazdy), sen od T+15 h. Jest T+19,9 h (śpi 4,9 h, wyspany od T+24 h); załadunek 8 min drogi dalej od T+25,25 h.
    let h = advance(withTacho(freshHos(T), false), 15 * H, 'drive')
    h = advance(h, 4.9 * H, 'idle')
    const now = h.at
    const near = road([0, 0], [0, 1], 8 / 60)
    const order = { ...o, loadFrom: T + 25.25 * H }
    const p = orderPhases(now, [0, 0], order, near, aToB, h, true)
    const job = { kind: 'order' as const, orderId: 'o', endPlaceName: 'B', phases: p }
    const drive = p.find((x) => x.kind === 'drive')!
    expect(jobDepartsAt(job)).toBeLessThan(T + 25 * H)
    expect(jobDepartsAt(job)).toBeGreaterThanOrEqual(T + 15 * H + NIGHT_REST)
    expect(drive.rests ?? []).toEqual([])
    expect(drive.endAt).toBeLessThanOrEqual(order.loadFrom - ARRIVE_EARLY_MS)
    // „Od razu”: sen trwa do wyjazdu na styk z oknem (przespane 4,9 h się liczy), zamiast dospać 4,1 h i czekać pod załadunkiem.
    const direct = orderPhases(now, [0, 0], order, near, aToB, h, false)
    const d = direct.find((x) => x.kind === 'drive')!
    expect(d.kind === 'drive' && d.rests).toEqual([{ atS: 0, ms: order.loadFrom - 8 * 60_000 - now, kind: 'daily' }])
    expect(d.endAt).toBe(order.loadFrom)
  })
})

describe('powrót do bazy przy układaniu kolejki', () => {
  it('z odpoczynkiem w bazie następne zadanie zaczyna się po nim, bez: zaraz po dojeździe', () => {
    const home = line(P.b1, P.start, 100)
    const ret = (rest: boolean): Job => ({ kind: 'return', orderId: null, endPlaceName: 'Baza', ...(rest && { restAtEnd: true }), phases: buildPhases(s(0), P.b1, [{ kind: 'drive', label: 'Powrót do bazy', route: home }]) })
    const withRest = retimeJob(ret(true), s(0), home, null)
    expect(withRest.phases.map((p) => p.kind)).toEqual(['drive', 'rest'])
    expect(jobEndsAt(withRest)).toBe(s(100) + DAILY_REST)
    expect(retimeJob(ret(false), s(0), home, null).phases.map((p) => p.kind)).toEqual(['drive'])
  })
})

describe('przekierowanie (zlecenie od razu, bieżące potem)', () => {
  it('można, gdy pojazd jedzie pod załadunek albo czeka na okno; nie, gdy już ładuje', () => {
    const v = van(queue([o1, o2, o3]))
    expect(canRedirect(v, 1, s(10))).toBe(true)
    expect(canRedirect(v, 2, s(10))).toBe(true)
    expect(canRedirect(v, 0, s(10))).toBe(false)
    // Załadunek o1: od 50 s.
    expect(canRedirect(v, 1, s(55))).toBe(false)
    // Nic jeszcze nie ruszyło: zwykłe przestawianie, przekierowanie niepotrzebne.
    expect(canRedirect(v, 1, s(-1))).toBe(false)
  })

  it('czekanie na okno załadunku to jeszcze nie ładunek', () => {
    const late = order('late', P.a1, P.b1, s(1000))
    const jobs = queue([late, o2])
    const v = van(jobs)
    expect(jobs[0].phases.some((p) => p.kind === 'wait')).toBe(true)
    expect(canRedirect(v, 1, s(500))).toBe(true)
  })

  it('powrót do bazy też można przerwać; jazdy po naczepę nie', () => {
    const back: Job = { kind: 'return', orderId: null, endPlaceName: 'Baza', phases: buildPhases(T0, P.start, [{ kind: 'drive', label: 'Baza', route: line(P.start, P.a1, 100) }]) }
    // Zlecenie po powrocie: od końca powrotu (100 s).
    const j2: Job = { kind: 'order', orderId: o2.id, endPlaceName: o2.to.name, phases: buildPhases(s(100), P.a1, orderLegs(o2, line(P.a1, o2.from.pos, 50), o2.ab)) }
    expect(canRedirect(van([back, j2]), 1, s(10))).toBe(true)
    const trailerJob: Job = { ...back, kind: 'trailer', trailerId: 't' }
    expect(canRedirect(van([trailerJob, j2]), 1, s(10))).toBe(false)
  })

  it('kolejka po przekierowaniu: wybrane, przerwane, reszta po kolei', () => {
    const jobs = queue([o1, o2, o3])
    expect(redirectTail(jobs, 2)).toEqual([jobs[2], jobs[0], jobs[1]])
  })
})
