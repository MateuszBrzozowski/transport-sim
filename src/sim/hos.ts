/**
 * Czas pracy kierowcy wg rozporządzenia (WE) 561/2006, w uproszczeniu (docs/kierowcy.md):
 * - po 4,5 h jazdy przerwa 45 min (bez dzielenia na 15 + 30),
 * - jazda dzienna do 9 h, dwa razy w tygodniu do 10 h,
 * - odpoczynek dobowy 11 h (do 3 razy między tygodniowymi skrócony do 9 h); musi się zmieścić w 24 h od początku dnia pracy,
 * - jazda w tygodniu (od poniedziałku 00:00) do 56 h, w dwóch kolejnych tygodniach do 90 h,
 * - odpoczynek tygodniowy 45 h najpóźniej po 6 dobach (144 h) od końca poprzedniego.
 *
 * Stan liczymy z czasu: `advance` przesuwa go o odcinek jazdy, pracy (załadunek, rozładunek) albo postoju.
 * Każdy postój jest odpoczynkiem (czekanie na załadunek, stanie w bazie, wolny pojazd).
 *
 * Busy (do 3,5 t, kraj) nie mają tachografu (`noTacho`): odpoczynek nocny 9 h, który musi się zmieścić
 * w 24 h od początku dnia pracy (dzień do 15 h), i wolne raz w tygodniu (kodeks pracy: 35 h, najpóźniej po 6 dobach).
 * Bez przymusowych przerw i limitów jazdy.
 */

export const MIN = 60_000
export const H = 60 * MIN

export const CONT_DRIVE = 4.5 * H
export const BREAK = 45 * MIN
export const DAY_DRIVE = 9 * H
export const DAY_DRIVE_EXT = 10 * H
export const EXT_PER_WEEK = 2
export const DAILY_REST = 11 * H
export const REDUCED_REST = 9 * H
export const REDUCED_MAX = 3
export const WEEK_DRIVE = 56 * H
export const TWO_WEEK_DRIVE = 90 * H
export const WEEKLY_REST = 45 * H
export const WEEKLY_DUE = 144 * H
/** Bus bez tachografu: odpoczynek nocny. */
export const NIGHT_REST = 9 * H
/** Bus bez tachografu: wolne raz w tygodniu (kodeks pracy, art. 133: 35 h nieprzerwanego odpoczynku). */
export const VAN_WEEKLY_REST = 35 * H

/** Odpoczynek tygodniowy w zasadach kierowcy: 45 h z tachografem, 35 h w busie. */
export const weeklyRestOf = (h: Pick<Hos, 'noTacho'>) => (h.noTacho ? VAN_WEEKLY_REST : WEEKLY_REST)

export type RestKind = 'break' | 'daily' | 'weekly'

export const REST_NAMES: Record<RestKind, string> = {
  break: 'Przerwa kierowcy',
  daily: 'Odpoczynek dobowy',
  weekly: 'Odpoczynek tygodniowy',
}

export interface Hos {
  /** Chwila, na którą policzony jest stan. */
  at: number
  /** Jak długo trwa obecny postój (0 = kierowca pracuje). */
  restMs: number
  /** Jazda od ostatniej przerwy (albo odpoczynku). */
  contDriveMs: number
  /** Jazda w bieżącym dniu pracy (od końca odpoczynku dobowego). */
  dayDriveMs: number
  /** Początek bieżącego dnia pracy; null = po odpoczynku dobowym, jeszcze nie zaczął. */
  dayStart: number | null
  /** Czy bieżący dzień jest wydłużony do 10 h jazdy. */
  dayExt: boolean
  /** Wydłużone dni w bieżącym tygodniu. */
  extUsed: number
  /** Skrócone odpoczynki dobowe od ostatniego tygodniowego. */
  reducedUsed: number
  /** Poniedziałek 00:00 tygodnia, do którego należą liczniki tygodniowe. */
  weekStart: number
  weekDriveMs: number
  prevWeekDriveMs: number
  /** Koniec ostatniego odpoczynku tygodniowego (albo chwila, gdy wciąż trwa). */
  weeklyRestEnd: number
  /**
   * Kierowca jeździ busem bez tachografu: obowiązuje go tylko odpoczynek nocny. Ustawiane przy przydziale do pojazdu
   * (`withTacho`). Liczniki liczą się dalej, więc po przesiadce na ciężarówkę limity od razu obowiązują.
   */
  noTacho?: boolean
}

/** Stan z zasadami pojazdu: `tacho` = z tachografem (561/2006), inaczej luźne zasady busa. */
export function withTacho(h: Hos, tacho: boolean): Hos {
  if (!h.noTacho === tacho) return h
  const { noTacho: _, ...rest } = h
  return tacho ? rest : { ...rest, noTacho: true }
}

/** Poniedziałek 00:00 (czasu lokalnego) tygodnia, w którym jest `t`. */
export function mondayOf(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  return d.getTime()
}

/** Poniedziałek 00:00 następnego tygodnia. */
export function nextMonday(weekStart: number): number {
  const d = new Date(weekStart)
  d.setDate(d.getDate() + 7)
  return d.getTime()
}

/** Wypoczęty kierowca (po odpoczynku tygodniowym), np. nowo zatrudniony. */
export function freshHos(at: number): Hos {
  return {
    at,
    restMs: WEEKLY_REST,
    contDriveMs: 0,
    dayDriveMs: 0,
    dayStart: null,
    dayExt: false,
    extUsed: 0,
    reducedUsed: 0,
    weekStart: mondayOf(at),
    weekDriveMs: 0,
    prevWeekDriveMs: 0,
    weeklyRestEnd: at,
  }
}

/** Nowy tydzień: liczniki tygodniowe od zera. */
function rollWeek(h: Hos): Hos {
  if (h.at < nextMonday(h.weekStart)) return h
  const weekStart = mondayOf(h.at)
  const oneWeek = nextMonday(h.weekStart) === weekStart
  return { ...h, weekStart, prevWeekDriveMs: oneWeek ? h.weekDriveMs : 0, weekDriveMs: 0, extUsed: 0 }
}

/** Kierowca zaczyna pracę po postoju: postój zalicza się (albo nie) jako odpoczynek. */
function beginWork(h: Hos): Hos {
  if (h.restMs === 0 && h.dayStart !== null) return h
  let reducedUsed = h.reducedUsed
  if (!h.noTacho && h.dayStart === null && h.restMs >= REDUCED_REST && h.restMs < DAILY_REST) reducedUsed++
  return { ...h, restMs: 0, reducedUsed, dayStart: h.dayStart ?? h.at }
}

function step(h: Hos, ms: number, act: Activity): Hos {
  if (act === 'idle') {
    const restMs = h.restMs + ms
    let next: Hos = { ...h, at: h.at + ms, restMs }
    if (restMs >= BREAK) next.contDriveMs = 0
    if (restMs >= (h.noTacho ? NIGHT_REST : REDUCED_REST) && (h.noTacho || restMs >= DAILY_REST || h.reducedUsed < REDUCED_MAX)) {
      next = { ...next, dayDriveMs: 0, dayStart: null, dayExt: false }
    }
    if (restMs >= weeklyRestOf(h)) next = { ...next, reducedUsed: 0, weeklyRestEnd: next.at }
    return next
  }
  const w = beginWork(h)
  if (act === 'work') return { ...w, at: w.at + ms }
  const dayDriveMs = w.dayDriveMs + ms
  const ext = !w.dayExt && dayDriveMs > DAY_DRIVE
  return {
    ...w,
    at: w.at + ms,
    contDriveMs: w.contDriveMs + ms,
    dayDriveMs,
    dayExt: w.dayExt || ext,
    extUsed: w.extUsed + (ext ? 1 : 0),
    weekDriveMs: w.weekDriveMs + ms,
  }
}

export type Activity = 'drive' | 'work' | 'idle'

/** Stan po `ms` jazdy, pracy albo postoju (dzieli odcinek na granicy tygodnia). */
export function advance(h: Hos, ms: number, act: Activity): Hos {
  let cur = rollWeek(h)
  let left = ms
  while (left > 0) {
    const chunk = Math.min(left, nextMonday(cur.weekStart) - cur.at)
    cur = rollWeek(step(cur, chunk, act))
    left -= chunk
  }
  return cur
}

/** Postój do chwili `t` (nic, gdy `t` już minęło). */
export const idleUntil = (h: Hos, t: number) => (t > h.at ? advance(h, t - h.at, 'idle') : h)

/**
 * Koniec dnia pracy: najpóźniejsza chwila rozpoczęcia odpoczynku dobowego, bo musi się on zmieścić w 24 h
 * od początku dnia pracy (od końca poprzedniego odpoczynku). Przy skróconym (9 h) dzień trwa do 15 h, przy pełnym do 13 h,
 * licząc jazdę, załadunki, rozładunki i postoje krótsze niż odpoczynek.
 */
export function dutyEnd(h: Hos): number {
  if (h.dayStart === null) return Infinity
  if (h.noTacho) return h.dayStart + 24 * H - NIGHT_REST
  return h.dayStart + 24 * H - (h.reducedUsed < REDUCED_MAX ? REDUCED_REST : DAILY_REST)
}

/** Odpoczynek dobowy: skrócony tylko wtedy, gdy bez niego dzień pracy by się nie zmieścił. */
function dailyRestMs(h: Hos): number {
  if (h.noTacho) return NIGHT_REST
  const long = h.dayStart !== null && h.at - h.dayStart > 24 * H - DAILY_REST
  return long && h.reducedUsed < REDUCED_MAX ? REDUCED_REST : DAILY_REST
}

export interface Allowance {
  /** Ile jeszcze wolno jechać (ms). */
  ms: number
  /** Jaki odpoczynek trzeba zrobić po tym czasie. */
  kind: RestKind
}

/** Ile kierowca może jechać od chwili `h.at`, zanim musi stanąć. */
export function allowance(h0: Hos): Allowance {
  const h = beginWork(rollWeek(h0))
  if (h.noTacho) {
    const weekly = h.weeklyRestEnd + WEEKLY_DUE - h.at
    const daily = dutyEnd(h) - h.at
    return weekly <= daily ? { ms: Math.max(0, weekly), kind: 'weekly' } : { ms: Math.max(0, daily), kind: 'daily' }
  }
  const dayLimit = h.dayExt || h.extUsed < EXT_PER_WEEK ? DAY_DRIVE_EXT : DAY_DRIVE
  const weekLeft = Math.min(WEEK_DRIVE - h.weekDriveMs, TWO_WEEK_DRIVE - h.prevWeekDriveMs - h.weekDriveMs)
  const limits: Allowance[] = [
    { ms: h.weeklyRestEnd + WEEKLY_DUE - h.at, kind: 'weekly' },
    { ms: weekLeft, kind: 'weekly' },
    { ms: dayLimit - h.dayDriveMs, kind: 'daily' },
    { ms: dutyEnd(h) - h.at, kind: 'daily' },
    { ms: CONT_DRIVE - h.contDriveMs, kind: 'break' },
  ]
  const first = limits.reduce((a, b) => (b.ms < a.ms ? b : a))
  // Dłuższy odpoczynek wypada niedługo po przerwie: kierowca robi go od razu zamiast przerwy.
  const longer = limits.filter((l) => l.kind !== 'break').reduce((a, b) => (b.ms < a.ms ? b : a))
  const pick = first.kind === 'break' && longer.ms <= first.ms + H ? { ms: first.ms, kind: longer.kind } : first
  return { ms: Math.max(0, pick.ms), kind: pick.kind }
}

/** Jak długo trwa odpoczynek danego rodzaju, zaczęty w stanie `h`. */
export function restLength(h: Hos, kind: RestKind): number {
  if (kind === 'break') return BREAK
  if (kind === 'daily') return dailyRestMs(h)
  if (h.noTacho) return VAN_WEEKLY_REST
  // Tygodniowy: 45 h, a jeśli wyczerpany jest limit jazdy w tygodniu, to do poniedziałku.
  const w = rollWeek(h)
  const weekLeft = Math.min(WEEK_DRIVE - w.weekDriveMs, TWO_WEEK_DRIVE - w.prevWeekDriveMs - w.weekDriveMs)
  const weeklyDue = w.weeklyRestEnd + WEEKLY_DUE - w.at <= 0
  const untilMonday = weekLeft <= 0 ? nextMonday(w.weekStart) - w.at : 0
  return Math.max(weeklyDue || weekLeft > 0 ? WEEKLY_REST : 0, untilMonday)
}

/** Odpoczynek w trakcie jazdy: po `atMs` jazdy, trwa `ms`. */
export interface PlannedRest {
  atMs: number
  ms: number
  kind: RestKind
}

const MAX_STEPS = 1000

/** Odpoczynki potrzebne na `driveMs` jazdy, zaczynając w stanie `h`. */
export function planDrive(h0: Hos, driveMs: number): { rests: PlannedRest[]; end: Hos } {
  let h = h0
  let done = 0
  const rests: PlannedRest[] = []
  for (let i = 0; done < driveMs; i++) {
    if (i > MAX_STEPS) throw new Error('Nie udało się ułożyć czasu pracy kierowcy')
    const a = allowance(h)
    if (a.ms <= 0) {
      // Postój, który już trwa (np. kierowca śpi od kilku godzin), liczy się do odpoczynku.
      const ms = readyAt(h) - h.at
      rests.push({ atMs: done, ms, kind: a.kind })
      h = advance(h, ms, 'idle')
      continue
    }
    const chunk = Math.min(a.ms, driveMs - done)
    h = advance(h, chunk, 'drive')
    done += chunk
  }
  return { rests, end: h }
}

/** Odpoczynek, bez którego kierowca nie może teraz jechać, albo null. */
function needRest(h: Hos): RestKind | null {
  const a = allowance(h)
  return a.ms > 0 ? null : a.kind
}

/** Odpoczynek potrzebny przed pracą (załadunek, rozładunek) trwającą `workMs`, albo null. */
export function restBeforeWork(h0: Hos, workMs: number): RestKind | null {
  const h = beginWork(rollWeek(h0))
  if (h.weeklyRestEnd + WEEKLY_DUE - h.at < workMs) return 'weekly'
  if (dutyEnd(h) - h.at < workMs) return 'daily'
  return null
}

/** Liczniki do pokazania graczowi. */
export interface HosSummary {
  dayDriveMs: number
  dayLimitMs: number
  contDriveMs: number
  weekDriveMs: number
  weekLimitMs: number
  /** Do kiedy najpóźniej odpoczynek tygodniowy. */
  weeklyDueAt: number
  extLeft: number
  reducedLeft: number
  /** Początek dnia pracy (null: po odpoczynku dobowym, jeszcze nie zaczął). */
  dayStart: number | null
  /** Najpóźniej od tej chwili odpoczynek dobowy (koniec dnia pracy); Infinity, gdy dzień się nie zaczął. */
  dutyEndAt: number
  /** Ile potrwa ten odpoczynek: 9 h (skrócony, póki są) albo 11 h. */
  dutyRestMs: number
}

/** Najkrótszy odpoczynek, który zamknie dzień pracy: nocny busa, skrócony (póki są) albo pełny. */
const dailyRestOf = (h: Hos) => (h.noTacho ? NIGHT_REST : h.reducedUsed < REDUCED_MAX ? REDUCED_REST : DAILY_REST)

export function hosSummary(h0: Hos): HosSummary {
  const h = rollWeek(h0)
  return {
    dayDriveMs: h.dayDriveMs,
    dayLimitMs: h.dayExt || h.extUsed < EXT_PER_WEEK ? DAY_DRIVE_EXT : DAY_DRIVE,
    contDriveMs: h.contDriveMs,
    weekDriveMs: h.weekDriveMs,
    weekLimitMs: Math.min(WEEK_DRIVE, TWO_WEEK_DRIVE - h.prevWeekDriveMs),
    weeklyDueAt: h.weeklyRestEnd + WEEKLY_DUE,
    extLeft: Math.max(0, EXT_PER_WEEK - h.extUsed),
    reducedLeft: Math.max(0, REDUCED_MAX - h.reducedUsed),
    dayStart: h.dayStart,
    dutyEndAt: dutyEnd(h),
    dutyRestMs: dailyRestOf(h),
  }
}

/** Co dalej z kierowcą, prostym językiem (panel kierowcy): najbliższy postój, zapasy jazdy, wolne. */
export interface HosOutlook {
  /** Ile może jechać bez postoju i jaki postój potem (ile trwa). */
  next: { driveMs: number; kind: RestKind; restMs: number }
  /** Jazda, która została w bieżącym dniu pracy (albo w nowym, jeśli dzień się nie zaczął). */
  dayLeftMs: number
  /** Jazda, która została w tym tygodniu (56 h, w dwóch tygodniach 90 h). */
  weekLeftMs: number
  /** Kiedy licznik tygodnia zeruje się sam (poniedziałek 00:00). */
  weekResetAt: number
  /** Najpóźniej od kiedy odpoczynek tygodniowy i do kiedy wtedy potrwa. */
  weeklyDueAt: number
  weeklyFreeUntil: number
  /** Gdy kierowca stoi: ile jeszcze postoju brakuje do zaliczenia odpoczynku dobowego i tygodniowego (0 = zaliczony). */
  resting: { forMs: number; dailyLeftMs: number; weeklyLeftMs: number } | null
  /** Od kiedy może pracować: `h.at`, gdy może od razu, inaczej po postoju, który musi zrobić (trwający już postój się liczy). */
  readyAt: number
}

/**
 * Od kiedy kierowca może jechać (albo, z `workMs`, wykonać tyle pracy: załadunek, rozładunek).
 * Postój, który już trwa, liczy się do wymaganego odpoczynku; `h.at`, gdy może od razu.
 */
export function readyAt(h0: Hos, workMs: number | null = null): number {
  let h = rollWeek(h0)
  for (let i = 0; i < MAX_STEPS; i++) {
    const kind = workMs === null ? needRest(h) : restBeforeWork(h, workMs)
    if (!kind) return h.at
    // Zwykle wystarcza jeden krok; gdy brakujący czas wyjdzie ≤ 0 (np. skrócony odpoczynek już niedostępny), idziemy po kwadransie.
    const left = restLength(h, kind) - h.restMs
    h = advance(h, left > 0 ? left : 15 * 60_000, 'idle')
  }
  return h.at
}

export function hosOutlook(h0: Hos): HosOutlook {
  const h = rollWeek(h0)
  const a = allowance(h)
  const after = advance(h, a.ms, 'drive')
  const s = hosSummary(h)
  const weekLeftMs = Math.max(0, Math.min(WEEK_DRIVE - h.weekDriveMs, TWO_WEEK_DRIVE - h.prevWeekDriveMs - h.weekDriveMs))
  const weeklyDueAt = Math.max(h.at, s.weeklyDueAt)
  return {
    next: { driveMs: a.ms, kind: a.kind, restMs: restLength(after, a.kind) },
    dayLeftMs: Math.max(0, s.dayLimitMs - h.dayDriveMs),
    weekLeftMs,
    weekResetAt: nextMonday(h.weekStart),
    weeklyDueAt,
    weeklyFreeUntil: weeklyDueAt + restLength({ ...h, at: weeklyDueAt }, 'weekly'),
    resting:
      h.restMs > 0
        ? {
            forMs: h.restMs,
            dailyLeftMs: h.dayStart === null ? 0 : Math.max(0, dailyRestOf(h) - h.restMs),
            weeklyLeftMs: Math.max(0, weeklyRestOf(h) - h.restMs),
          }
        : null,
    readyAt: readyAt(h),
  }
}
