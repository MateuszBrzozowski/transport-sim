import { type Activity, DAILY_REST, type Hos, type PlannedRest, REST_NAMES, type RestKind, advance, dutyEnd, idleUntil, planDrive, readyAt, restBeforeWork, restLength } from './hos'
import { bearingBetween, poseAt } from './movement'
import type { DriveRest, Job, LngLat, Phase, Route, Vehicle } from './types'

export type Leg =
  | { kind: 'drive'; label: string; route: Route }
  | { kind: 'load' | 'unload'; label: string; durationS: number }
  /** Czekanie do chwili `until`; pomijane, gdy pojazd jest na miejscu później. `depart` = postój przed wyjazdem. */
  | { kind: 'wait'; label: string; until: number; depart?: boolean }
  /** Pełny odpoczynek dobowy w miejscu (sen kierowcy busa), np. po powrocie do bazy; `label` to miejsce („w bazie”). */
  | { kind: 'rest'; label: string }

/**
 * Układa etapy jeden po drugim, zaczynając od `startAt`.
 * Z czasem pracy kierowcy (`hos`, stan nie później niż `startAt`) wstawia przerwy i odpoczynki:
 * w środku jazdy (`rests`) albo jako osobny etap przed załadunkiem i rozładunkiem.
 * Gdy po jeździe pojazd czekałby na okno, a w jeździe jest odpoczynek dobowy, odpoczynek trwa dłużej
 * i kierowca dojeżdża na styk (`stretchRest`): czekanie nie zjada mu dnia pracy. `stretch` = false wyłącza to
 * (wyjazd „na czas” liczy chwilę wyjazdu z planu bez wydłużania).
 */
export function buildPhases(startAt: number, start: LngLat, legs: Leg[], hos: Hos | null = null, stretch = true): Phase[] {
  let t = startAt
  let pos = start
  let h = hos && idleUntil(hos, startAt)
  const phases: Phase[] = []
  for (const [i, leg] of legs.entries()) {
    if (leg.kind === 'drive') {
      const driveMs = leg.route.durationS * 1000
      let rests: DriveRest[] | undefined
      if (h) {
        let plan = planDrive(h, driveMs)
        const next = legs[i + 1]
        if (stretch && next?.kind === 'wait') plan = stretchRest(h, driveMs, plan, next.until) ?? plan
        h = plan.end
        if (plan.rests.length) rests = plan.rests.map((r) => ({ atS: r.atMs / 1000, ms: r.ms, kind: r.kind }))
      }
      const restMs = rests?.reduce((sum, r) => sum + r.ms, 0) ?? 0
      const phase: Phase = { ...leg, startAt: t, endAt: t + driveMs + restMs, ...(rests && { rests }) }
      t = phase.endAt
      pos = leg.route.coords[leg.route.coords.length - 1]
      phases.push(phase)
    } else if (leg.kind === 'wait') {
      if (leg.until <= t) continue
      phases.push({ kind: 'wait', label: leg.label, pos, startAt: t, endAt: leg.until, ...(leg.depart && { depart: true }) })
      t = leg.until
      if (h) h = idleUntil(h, t)
    } else if (leg.kind === 'rest') {
      const ms = h ? restLength(h, 'daily') : DAILY_REST
      const label = `Odpoczynek ${leg.label}`
      phases.push({ kind: 'rest', rest: 'daily', label, pos, startAt: t, endAt: t + ms })
      t += ms
      if (h) h = advance(h, ms, 'idle')
    } else {
      const workMs = leg.durationS * 1000
      const need = h && restBeforeWork(h, workMs)
      if (h && need) {
        const ms = readyAt(h, workMs) - h.at
        const label = need === 'daily' && h.dayStart !== null ? dutyRestLabel(h.dayStart, dutyEnd(h)) : restLabel(need)
        phases.push({ kind: 'rest', rest: need, label, pos, startAt: t, endAt: t + ms })
        t += ms
        h = advance(h, ms, 'idle')
      }
      phases.push({ kind: leg.kind, label: leg.label, pos, startAt: t, endAt: t + workMs })
      t += workMs
      if (h) h = advance(h, workMs, 'work')
    }
  }
  return phases
}

/**
 * Wydłuża ostatni odpoczynek dobowy (albo tygodniowy) w jeździe tak, żeby dojazd skończył się o `until`,
 * zamiast stać pod załadunkiem. Postój krótszy niż odpoczynek dobowy nie kończy dnia pracy, więc pod załadunkiem
 * tylko by go zjadał; dołożony do odpoczynku przesuwa początek dnia na później. Null, gdy nie ma czego wydłużać
 * albo samo czekanie jest odpoczynkiem dobowym (wtedy dzień zaczyna się od załadunku i tak jest lepiej).
 */
function stretchRest(h0: Hos, driveMs: number, plan: { rests: PlannedRest[]; end: Hos }, until: number): { rests: PlannedRest[]; end: Hos } | null {
  const arrive = h0.at + driveMs + plan.rests.reduce((sum, r) => sum + r.ms, 0)
  if (until <= arrive) return null
  const k = plan.rests.findLastIndex((r) => r.kind !== 'break')
  if (k === -1 || idleUntil(plan.end, until).dayStart === null) return null
  // Stan na początku tego odpoczynku: jazda i postoje przed nim bez zmian.
  let h = h0
  let done = 0
  for (const r of plan.rests.slice(0, k)) {
    h = advance(advance(h, r.atMs - done, 'drive'), r.ms, 'idle')
    done = r.atMs
  }
  const rest = { ...plan.rests[k], ms: plan.rests[k].ms + until - arrive }
  h = advance(advance(h, rest.atMs - done, 'drive'), rest.ms, 'idle')
  const after = planDrive(h, driveMs - rest.atMs)
  const rests = [...plan.rests.slice(0, k), rest, ...after.rests.map((r) => ({ ...r, atMs: r.atMs + rest.atMs }))]
  return { rests, end: after.end }
}

export const restLabel = (kind: RestKind) => REST_NAMES[kind]

/** Odpoczynek dobowy przed pracą, bo kończy się dzień pracy (24 h od jego początku minus odpoczynek). */
export const dutyRestLabel = (dayStart: number, end: number) =>
  `${REST_NAMES.daily}: dzień pracy od ${fmtClock(dayStart)}, odpoczynek najpóźniej od ${fmtClock(end)}`

/** Odcinek czasu z rodzajem zajęcia kierowcy. */
export interface Span {
  from: number
  to: number
  act: Activity
}

/** Co kierowca robi w etapie: odcinki jazdy, pracy i postoju. */
export function phaseSpans(p: Phase): Span[] {
  if (p.kind === 'load' || p.kind === 'unload') return [{ from: p.startAt, to: p.endAt, act: 'work' }]
  if (p.kind !== 'drive') return [{ from: p.startAt, to: p.endAt, act: 'idle' }]
  const spans: Span[] = []
  let t = p.startAt
  let s = 0
  for (const r of p.rests ?? []) {
    const d = (r.atS - s) * 1000
    if (d > 0) spans.push({ from: t, to: t + d, act: 'drive' })
    t += d
    spans.push({ from: t, to: t + r.ms, act: 'idle' })
    t += r.ms
    s = r.atS
  }
  if (p.endAt > t) spans.push({ from: t, to: p.endAt, act: 'drive' })
  return spans
}

/**
 * Czas pracy kierowcy w chwili `t`: stan zapisany `h` plus zadania pojazdu do `t`.
 * Bierze tylko to, co jest po `h.at`, więc zadania już wliczone nie liczą się drugi raz.
 */
export function hosAt(h: Hos, jobs: Job[], t: number): Hos {
  let cur = h
  for (const job of jobs) {
    for (const phase of job.phases) {
      if (phase.endAt <= cur.at) continue
      if (phase.startAt >= t) return idleUntil(cur, t)
      for (const span of phaseSpans(phase)) {
        const from = Math.max(span.from, cur.at)
        const to = Math.min(span.to, t)
        if (to <= from) continue
        cur = advance(idleUntil(cur, from), to - from, span.act)
      }
    }
  }
  return idleUntil(cur, t)
}

/** Sekundy jazdy po trasie w chwili `now` (postoje w środku jazdy nie przesuwają pojazdu). */
export function driveElapsedS(p: Extract<Phase, { kind: 'drive' }>, now: number): number {
  let t = p.startAt
  let s = 0
  for (const r of p.rests ?? []) {
    const restStart = t + (r.atS - s) * 1000
    if (now < restStart) return s + (now - t) / 1000
    if (now < restStart + r.ms) return r.atS
    t = restStart + r.ms
    s = r.atS
  }
  return Math.min(p.route.durationS, s + Math.max(0, now - t) / 1000)
}

/** Postój kierowcy trwający w chwili `now` w środku jazdy, albo null. */
export function driveRestAt(p: Extract<Phase, { kind: 'drive' }>, now: number): DriveRest | null {
  let t = p.startAt
  let s = 0
  for (const r of p.rests ?? []) {
    const restStart = t + (r.atS - s) * 1000
    if (now < restStart) return null
    if (now < restStart + r.ms) return r
    t = restStart + r.ms
    s = r.atS
  }
  return null
}

export const jobStartsAt = (job: Job) => job.phases[0].startAt

/** Kiedy pojazd naprawdę rusza (po postoju przed wyjazdem). Do tej chwili zadanie jest tylko zaplanowane. */
export function jobDepartsAt(job: Job): number {
  const first = job.phases[0]
  return first.kind === 'wait' && first.depart ? first.endAt : first.startAt
}

/** Pierwsza jazda zadania (dojazd). */
export function firstDrive(job: Pick<Job, 'phases'>): Extract<Phase, { kind: 'drive' }> {
  const p = job.phases.find((x) => x.kind === 'drive')
  if (p?.kind !== 'drive') throw new Error('Zadanie bez jazdy')
  return p
}
/** Rozpoznanie zadania w kolejce (rozwinięta karta, wyróżnienie na mapie): zlecenie po id, reszta po rodzaju i starcie. */
export const jobKey = (job: Job) => job.orderId ?? `${job.kind}@${job.phases[0].startAt}`

export const jobEndsAt = (job: Job) => job.phases[job.phases.length - 1].endAt

/** Indeks trwającego etapu; po zakończeniu zadania — ostatni. */
export function phaseIndexAt(job: Job, now: number): number {
  const i = job.phases.findIndex((p) => now < p.endAt)
  return i === -1 ? job.phases.length - 1 : i
}

export function phaseEndPos(phase: Phase): LngLat {
  return phase.kind === 'drive' ? phase.route.coords[phase.route.coords.length - 1] : phase.pos
}

/** Etap załadunku zadania (jeśli to zlecenie). */
export const loadPhase = (job: Job) => job.phases.find((p) => p.kind === 'load') ?? null
export const unloadPhase = (job: Job) => job.phases.find((p) => p.kind === 'unload') ?? null

/** Czy towar jest już na pojeździe (załadunek się zaczął). */
export function isLoaded(job: Job, now: number): boolean {
  const load = loadPhase(job)
  return !!load && now >= load.startAt
}

/** Czy pojazd po zadaniu stoi w bazie. */
export const jobEndsAtBase = (job: Job) => job.kind === 'return' || !!job.endAtBase

/**
 * Powrót z odpoczynkiem w bazie (`restAtEnd`): chwila dojazdu do bazy, czyli początek odpoczynku; null bez odpoczynku.
 * Od tej chwili pojazd stoi w bazie (zdarzenie „w bazie”, paliwo, bez diety za noc), choć zadanie trwa do końca odpoczynku.
 */
export function baseArrivalAt(job: Job): number | null {
  const last = job.phases[job.phases.length - 1]
  return job.kind === 'return' && last?.kind === 'rest' ? last.startAt : null
}

/** Gdzie i kiedy pojazd skończy wszystkie zadania z kolejki: stąd liczymy kolejne. */
export interface QueueEnd {
  at: number
  pos: LngLat
  atBase: boolean
  locName: string
  /** Naczepa ciągnika po całej kolejce (zadanie `trailer` ją zmienia). */
  trailerId: string | null
}

export function queueEnd(v: Vehicle, now: number): QueueEnd {
  const last = v.jobs[v.jobs.length - 1]
  const trailerId = v.jobs.findLast((j) => j.kind === 'trailer')?.trailerId ?? v.trailerId
  if (!last) return { at: now, pos: v.pos, atBase: v.atBase, locName: v.locName, trailerId }
  return {
    at: Math.max(now, jobEndsAt(last)),
    pos: phaseEndPos(last.phases[last.phases.length - 1]),
    atBase: jobEndsAtBase(last),
    locName: last.endPlaceName,
    trailerId,
  }
}

/** Zadanie, które trwa w chwili `now` (albo ostatnie, gdy wszystkie minęły, a nie zostały rozliczone). */
export function currentJob(v: Vehicle, now: number): Job | null {
  if (v.jobs.length === 0) return null
  return v.jobs.find((j) => now < jobEndsAt(j)) ?? v.jobs[v.jobs.length - 1]
}

export type VehicleMode = 'base' | 'free' | 'drive' | 'work' | 'wait' | 'rest'

export interface VehicleView {
  pos: LngLat
  bearing: number
  mode: VehicleMode
  label: string
  job: Job | null
  phaseIndex: number
  /** Postęp bieżącego etapu, 0..1 */
  phaseProgress: number
  /** Postęp całego zadania w czasie, 0..1 */
  jobProgress: number
}

export function vehicleView(v: Vehicle, now: number): VehicleView {
  const job = currentJob(v, now)
  if (!job) {
    return {
      pos: v.pos,
      bearing: 0,
      mode: v.atBase ? 'base' : 'free',
      label: v.atBase ? 'W bazie' : `Wolny, czeka (okolice: ${v.locName})`,
      job: null,
      phaseIndex: -1,
      phaseProgress: 0,
      jobProgress: 0,
    }
  }
  const phaseIndex = phaseIndexAt(job, now)
  const phase = job.phases[phaseIndex]
  const span = phase.endAt - phase.startAt
  const phaseProgress = span > 0 ? clamp01((now - phase.startAt) / span) : 1
  const total = jobEndsAt(job) - jobStartsAt(job)
  const jobProgress = total > 0 ? clamp01((now - jobStartsAt(job)) / total) : 1
  const base = { job, phaseIndex, phaseProgress, jobProgress, label: phase.label }

  if (phase.kind === 'drive') {
    const pose = poseAt(phase.route, driveElapsedS(phase, now))
    const rest = driveRestAt(phase, now)
    if (rest) return { ...base, label: `${restLabel(rest.kind)} (${phase.label})`, pos: pose.pos, bearing: pose.bearing, mode: 'rest' }
    return { ...base, pos: pose.pos, bearing: pose.bearing, mode: 'drive' }
  }
  const prev = job.phases.slice(0, phaseIndex).findLast((p) => p.kind === 'drive')
  const bearing =
    prev?.kind === 'drive' && prev.route.coords.length > 1
      ? bearingBetween(prev.route.coords[prev.route.coords.length - 2], prev.route.coords[prev.route.coords.length - 1])
      : 0
  // Postój przed wyjazdem w bazie: pojazd po prostu stoi w bazie.
  if (phase.kind === 'wait' && phase.depart && job === v.jobs[0] && v.atBase) {
    return { ...base, label: `W bazie, wyjazd ${fmtClock(phase.endAt)}`, pos: phase.pos, bearing: 0, mode: 'base' }
  }
  const mode: VehicleMode = phase.kind === 'wait' ? 'wait' : phase.kind === 'rest' ? 'rest' : 'work'
  return { ...base, pos: phase.pos, bearing, mode }
}

/** Czy pojazd jest w bazie w chwili `t` (z jego kolejki zadań; do diet kierowców). */
export function atBaseAt(v: Vehicle, t: number): boolean {
  const job = v.jobs.find((j) => t < jobEndsAt(j))
  if (!job) return v.jobs.length ? jobEndsAtBase(v.jobs[v.jobs.length - 1]) : v.atBase
  const arrived = baseArrivalAt(job)
  if (t >= jobDepartsAt(job)) return arrived !== null && t >= arrived
  const i = v.jobs.indexOf(job)
  return i === 0 ? v.atBase : jobEndsAtBase(v.jobs[i - 1])
}

/**
 * Zdejmuje z kolejki pojazdu zadanie `jobIndex` i wszystkie po nim (bo liczyły się od jego końca).
 * Gdy zdejmujemy bieżące zadanie, pojazd zatrzymuje się tam, gdzie jest.
 * Zwraca nowy pojazd i id zleceń, które straciły przydział.
 */
export function cutQueue(
  v: Vehicle,
  jobIndex: number,
  now: number,
  placeName: (pos: LngLat) => string,
): { vehicle: Vehicle; releasedOrderIds: string[] } {
  const removed = v.jobs.slice(jobIndex)
  const releasedOrderIds = removed.flatMap((j) => (j.orderId ? [j.orderId] : []))
  const kept = v.jobs.slice(0, jobIndex)
  const startedJob = removed[0] && now >= jobDepartsAt(removed[0]) ? removed[0] : null
  if (!startedJob) return { vehicle: { ...v, jobs: kept }, releasedOrderIds }
  const pos = vehicleView({ ...v, jobs: [startedJob] }, now).pos
  // Powrót przerwany w czasie odpoczynku w bazie (jazda już za nim): pojazd stoi w bazie.
  const atBase = jobEndsAtBase(startedJob) && startedJob.phases.every((p) => p.kind !== 'drive' || now >= p.endAt)
  return {
    vehicle: { ...v, jobs: kept, pos, atBase, locName: placeName(pos), loggedPhase: 0 },
    releasedOrderIds,
  }
}

const CLOCK = new Intl.DateTimeFormat('pl-PL', { hour: '2-digit', minute: '2-digit' })
const fmtClock = (ms: number) => CLOCK.format(ms)

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
