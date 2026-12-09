import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { catalogTrailer, catalogVehicle, makeModel } from '../data/catalog'
import { DEFAULT_SCENARIO, type ScenarioId, defaultPlatePrefix, scenarioById, startingFleet } from '../data/fleet'
import { normalizePlate, normalizePrefix, randomPlate } from '../data/plates'
import { DEFAULT_BASE, baseIn, nearestTown, townById } from '../data/places'
import { fetchRoute } from '../routing/osrm'
import { type ClockState, gameTime, realtimeClock, withSpeed } from '../sim/clock'
import { acceptOffer, cancelTerms, findJob, planLateness } from '../sim/contract'
import { type BankLevel, bankLevel, bankTier, companyStats, leaseClass, LEASE_CLASS_NAMES, leaseLimit, leaseRefusal, marketFee, marketRequirements, reqMet } from '../sim/company'
import { starterOver } from '../sim/ads'
import { type Dispatcher, type DispatcherLevel, availableLevels, dispatcherMissing, dispatcherTier, queueRefusal } from '../sim/dispatcher'
import { type CandidateMarket, activeCandidates, canDrive, hireCandidate, NIGHT_AWAY, startingDrivers } from '../sim/drivers'
import { type Hos, withTacho } from '../sim/hos'
import { atBaseAt, baseArrivalAt, buildPhases, cutQueue, firstDrive, hosAt, isLoaded, jobDepartsAt, jobEndsAt, jobEndsAtBase, phaseEndPos, queueEnd } from '../sim/job'
import { type LedgerEntry, cancelPenalty, fixedCharges, jobFuel, jobLatePenalty } from '../sim/money'
import { DELIVERY_MS, type Delivery, type Payment, type Unit, fleetCharges, leasePayoff, nextSideNo, purchase, saleTerms, unitCosts } from '../sim/ownership'
import { isOnMarket, offerById } from '../sim/market'
import { useMarketFilters } from './market'
import { type DailyTotals, addDelivered, addToDaily } from '../sim/stats'
import { BASE_REST, approachNeeds, canRedirect, firstMovable, orderPhases, rebuildQueue, redirectTail, stayRoute } from '../sim/queue'
import type { Driver, GameEvent, Job, LngLat, Offer, Order, Place, Route, Trailer, Vehicle } from '../sim/types'
import { capacityOf, cannotCarry, coupleTrailer, isIdleTractor, isTrailerFree, routeFor, samePlace, hasTacho, swapTrailer, vehicleModel } from '../sim/vehicles'

export type Fetch<T> =
  | { status: 'loading' }
  | { status: 'ready'; value: T }
  | { status: 'error'; message: string }

/**
 * Podgląd i przydział zlecenia: trasa A→B, a po wybraniu pojazdu dojazd do A
 * (od końca jego kolejki zadań). Trasy są surowe z OSRM; czas dla pojazdu liczy `routeFor`.
 */
export interface Plan {
  /** Id oferty albo zlecenia (to samo id). */
  orderId: string
  aToB: Fetch<Route>
  vehicleId: string | null
  /** Skąd liczony jest dojazd; jeśli kolejka pojazdu się zmieni, plan jest nieaktualny. */
  fromPos: LngLat | null
  toA: Fetch<Route> | null
}

export type Selection =
  | { kind: 'offer'; id: string }
  | { kind: 'order'; id: string }
  /** `job`: zadanie z kolejki rozwinięte w panelu (`jobKey`), wyróżnione na mapie. */
  | { kind: 'vehicle'; id: string; job?: string }
  | { kind: 'trailer'; id: string }
  | { kind: 'driver'; id: string }
  | { kind: 'base' }
  /** Model ze sklepu (formularz zakupu). */
  | { kind: 'shop'; unit: 'vehicle' | 'trailer'; id: string }
  | null

/** Ile powiadomień trzymamy naraz (starsze wypadają; wszystko jest też w dzienniku zdarzeń). */
export const NOTICE_LIMIT = 30

export interface Notice {
  id: number
  text: string
  tone: 'ok' | 'warn'
  target: Selection
}

interface GameState {
  // Zapisywane w localStorage
  clock: ClockState
  base: Place
  /** Ziarno giełdy: z niego i z czasu wynikają oferty. */
  seed: number
  vehicles: Vehicle[]
  trailers: Trailer[]
  drivers: Driver[]
  /** Kandydaci, których już zatrudniono (nie wracają na rynek). */
  hiredCandidates: string[]
  /** Zlecenia wzięte przez gracza. */
  orders: Order[]
  events: GameEvent[]
  /** Stan konta w zł (może być ujemny). */
  balance: number
  /** Operacje na koncie, najnowsze na początku. */
  ledger: LedgerEntry[]
  /** Sumy operacji po dniach (do wykresów w Finansach; księga operacji jest przycinana). */
  daily: DailyTotals
  /** Do kiedy naliczono koszty floty: ubezpieczenie i leasing (naliczamy o północy). */
  fixedPaidUntil: number
  /** Wyróżnik tablic rejestracyjnych nowych pojazdów, np. „EL”. */
  platePrefix: string
  /** Scenariusz floty, z którym zaczęła się gra. */
  scenario: ScenarioId
  /** Czy gracz wybrał już bazę i scenariusz (przy pierwszym uruchomieniu okno wyboru). */
  started: boolean
  /** Okno „Nowa gra” otwarte z paska (w trakcie gry). */
  setupOpen: boolean
  /** Kupione pojazdy i naczepy w drodze do bazy. */
  deliveries: Delivery[]
  /** Wyjazd przy przydziale zlecenia: tak, żeby zdążyć na okno załadunku (true), albo od razu. Zapamiętany wybór gracza. */
  departOnTime: boolean
  /** Koszyk na giełdzie: id ofert odłożonych do planowania (nic nie jest jeszcze wzięte). */
  basket: string[]
  /** Pojazd, pod który planujemy koszyk. */
  basketVehicleId: string | null
  /** Założenie firmy (czas gry): od niego liczy się wiek firmy dla banku i giełdy. */
  foundedAt: number
  /** Najwyższy przyznany poziom banku (bank nie odbiera poziomu). */
  bankReached: BankLevel
  /** Od kiedy firma ma abonament giełdy (null = giełda zamknięta). */
  marketSince: number | null
  /** Koniec rozruchu firmy (null = trwa): do tej chwili pojazdy dokładają krótkie ogłoszenia lokalne przy bazie (`ads.ts`). */
  starterEndsAt: number | null
  /** Dyspozytor w bazie (null = brak: jedno zlecenie w kolejce pojazdu), `dispatcher.ts`. */
  dispatcher: Dispatcher | null
  // Tylko w pamięci (stan interfejsu)
  selection: Selection
  plan: Plan | null
  notices: Notice[]
  /** Pojazdy, których kolejka jest właśnie przeliczana (trasy dojazdów z serwera). */
  queueBusy: string[]

  selectOffer(id: string): void
  selectOrder(id: string): void
  /** Wybiera zlecenie i pokazuje je w dolnym panelu (zakładka „Moje zlecenia”). */
  revealOrder(id: string): void
  /** Zakładka dolnego panelu i jego rozmiar (bez zapisu). */
  /** Zakładka dolnego panelu; null: żadna (po otwarciu gry panel jest zwinięty). */
  drawerTab: DrawerTab | null
  drawerSize: DrawerSize
  setDrawer(tab: DrawerTab | null, size?: DrawerSize): void
  selectVehicle(id: string): void
  /** Wyróżnia zadanie z kolejki wybranego pojazdu na mapie (null = cała kolejka). */
  focusJob(vehicleId: string, key: string | null): void
  selectTrailer(id: string): void
  selectDriver(id: string): void
  selectBase(): void
  clearSelection(): void
  /** Bierze ofertę z giełdy: staje się zleceniem gracza. */
  takeOffer(id: string): void
  toggleBasket(id: string): void
  /** Przesuwa ofertę w koszyku o `delta` miejsc. */
  moveInBasket(id: string, delta: number): void
  /** Układa koszyk wg początku okna załadunku. */
  sortBasket(): void
  clearBasket(): void
  setBasketVehicle(id: string | null): void
  /** Giełda w trybie „dla pojazdu” (ten sam pojazd co w koszyku). */
  searchForVehicle(id: string): void
  /** Bierze wszystkie oferty z koszyka, które są jeszcze na giełdzie; wzięte znikają z koszyka. */
  takeBasket(): number
  /**
   * Bierze oferty z koszyka (i już wzięte, jeszcze nieprzydzielone) i dopisuje je na koniec kolejki pojazdu koszyka,
   * w kolejności z koszyka. Trasy z serwera po kolei; gdy się nie uda, zlecenia zostają „przyjęte”.
   */
  queueBasket(): Promise<void>
  planVehicle(vehicleId: string): void
  setDepartOnTime(onTime: boolean): void
  confirmPlan(): void
  /** Cofa przydział pojazdu; zlecenie wraca do „przyjęte”. */
  unassign(orderId: string): void
  /** Rezygnacja: darmowa (zlecenie wraca na giełdę) albo z karą. */
  cancelOrder(orderId: string): void
  returnToBase(vehicleId: string): Promise<void>
  /** Przepięcie od ręki: ciągnik stoi przy naczepie (null = odpina, na razie tylko w bazie). */
  setTrailer(vehicleId: string, trailerId: string | null): void
  /** Ciągnik bez zadań bierze naczepę: od ręki, gdy stoi przy niej, inaczej jedzie po nią (zadanie `trailer`). */
  fetchTrailer(vehicleId: string, trailerId: string): Promise<void>
  /** Zdejmuje zadanie z kolejki pojazdu; dalsze zadania układa od nowa (zlecenie zdjętego zadania wraca do „przyjęte”). */
  cancelJob(vehicleId: string, jobIndex: number): void
  /** Przekierowanie: zlecenie `jobIndex` od razu, bieżące zadanie (jeszcze bez ładunku) zaraz po nim. */
  redirectJob(vehicleId: string, jobIndex: number): void
  /** Przesuwa niezaczęte zadanie w kolejce pojazdu o `delta` miejsc; dojazdy liczy od nowa. */
  moveJob(vehicleId: string, jobIndex: number, delta: number): Promise<void>
  /** Wyjazd niezaczętego zlecenia z kolejki: od razu albo tak, żeby zdążyć (pojazd stoi tam, gdzie skończył poprzednie). */
  setJobDepart(vehicleId: string, jobIndex: number, onTime: boolean): Promise<void>
  /** Powrót do bazy: z odpoczynkiem dobowym w bazie albo bez (dalsza kolejka przeliczy się od nowa). */
  setJobRest(vehicleId: string, jobIndex: number, rest: boolean): Promise<void>
  /** Zatrudnia kandydata z rynku (na razie bez pojazdu). */
  hireDriver(candidateId: string): void
  /** Zwalnia kierowcę; pojazd musi stać w bazie bez zadań. */
  fireDriver(driverId: string): void
  /** Przypisuje kierowcę do pojazdu (null = zdejmuje z pojazdu). Tylko w bazie, gdy pojazd nie ma zadań. */
  assignDriver(driverId: string, vehicleId: string | null): void
  /** Kupuje pojazd albo naczepę ze sklepu; zwraca id albo rzuca błąd (np. brak środków). */
  buy(unit: 'vehicle' | 'trailer', catalogId: string, payment: Payment): string
  /** Sprzedaje pojazd albo naczepę (w bazie, bez zadań i bez podpięcia). */
  sell(unit: 'vehicle' | 'trailer', id: string): void
  /** Zmienia numer boczny albo rejestrację; rzuca błąd, gdy pusty albo zajęty. */
  renameUnit(unit: 'vehicle' | 'trailer', id: string, field: 'name' | 'plate', value: string): void
  setPlatePrefix(prefix: string): void
  selectShop(unit: 'vehicle' | 'trailer', id: string): void
  setSpeed(speed: number): void
  settle(gameNow: number): void
  dismissNotice(id: number): void
  clearNotices(): void
  /** Nowa gra w wybranej bazie (id miejscowości) i ze scenariuszem floty. */
  newGame(setup?: GameSetup): void
  setSetupOpen(open: boolean): void
  /** Wykupuje abonament giełdy (gdy firma spełnia wymagania). */
  buyMarketAccess(): void
  /** Zatrudnienie, zmiana poziomu albo zwolnienie (null) dyspozytora. */
  setDispatcher(level: DispatcherLevel | null): void
}

export type DrawerTab = 'market' | 'ads' | 'basket' | 'orders' | 'fleet' | 'shop' | 'finance'
export type DrawerSize = 'min' | 'mid' | 'max'

export interface GameSetup {
  townId: string
  scenario: ScenarioId
}

let noticeSeq = 0

const MAX_EVENTS = 60
const MAX_LEDGER = 500
const KEEP_CLOSED_ORDERS = 30

/** Trasy A→B, żeby nie pytać serwera ponownie przy każdym kliknięciu. */
const routeCache = new Map<string, Route>()

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const placeName = (pos: LngLat) => nearestTown(pos).name

type CompanySource = Pick<GameState, 'daily' | 'foundedAt' | 'balance' | 'bankReached' | 'scenario'>

/**
 * Statystyki firmy, poziom banku (z historii; nie spada) i limit leasingu w chwili `now`.
 * Scenariusze testowe (poziom banku od startu wyższy niż 1) mają od razu pełny limit poziomu.
 */
export function companyOf(s: CompanySource, now: number) {
  const stats = companyStats(s.daily, s.foundedAt, now, s.balance)
  const floor = scenarioById(s.scenario).bankFloor
  const level = bankLevel(stats, s.bankReached, floor)
  return { stats, level, limit: leaseLimit(level, stats, floor > 1) }
}

/** Dyspozytor zatrudniony w chwili `now` na poziomie `level` (pensja wg poziomu); bez poziomu: brak. */
function startDispatcher(level: DispatcherLevel | undefined, now: number): Dispatcher | null {
  return level ? { level, wageDay: dispatcherTier(level).wageDay, since: now, paidUntil: now } : null
}

/** Limit kolejki słownie: „1 zlecenie”, „2 zlecenia”, „5 zleceń”, „bez limitu”. */
export function fmtSlots(slots: number): string {
  if (slots === Infinity) return 'bez limitu'
  const word = slots === 1 ? 'zlecenie' : slots % 10 >= 2 && slots % 10 <= 4 && (slots % 100 < 12 || slots % 100 > 14) ? 'zlecenia' : 'zleceń'
  return `${slots} ${word}`
}

/** Rynek kierowców firmy: poziom (jakich kandydatów najwięcej) i pula startowa scenariusza. */
export function candidateMarket(s: CompanySource, now: number): CandidateMarket {
  return { level: companyOf(s, now).level, foundedAt: s.foundedAt, startPool: scenarioById(s.scenario).startPool }
}

/** Czy firma spełnia wymagania giełdy (weryfikacja przewoźnika). */
export const marketReady = (s: CompanySource, now: number) => marketRequirements(companyOf(s, now).stats).every(reqMet)

/** Ile zostało do spłaty we wszystkich leasingach (z pojazdami w dostawie) w chwili `t`. */
export function leaseOwed(s: Pick<GameState, 'vehicles' | 'trailers' | 'deliveries'>, t: number): number {
  let owed = 0
  for (const u of [...s.vehicles, ...s.trailers, ...s.deliveries.map((d) => d.unit)]) {
    const f = u.finance
    if (f.lease) owed += leasePayoff(f.price, f.lease, f.since, t)
  }
  return Math.round(owed)
}

export const nowInGame = (): number => gameTime(useGame.getState().clock, Date.now())

/** Pojazdy i naczepy floty jako jednostki do kosztów. */
const fleetUnits = (vehicles: Vehicle[], trailers: Trailer[]): Unit[] => [
  ...vehicles.map((unit): Unit => ({ kind: 'vehicle', unit })),
  ...trailers.map((unit): Unit => ({ kind: 'trailer', unit })),
]

/** Marka i model jednostki, np. „Volvo FH 500 4x2”. */
export const unitMakeModel = (u: Unit) => makeModel(u.kind === 'vehicle' ? catalogVehicle(u.unit.catalogId) : catalogTrailer(u.unit.catalogId))

/** Np. „303 Volvo FH 500 4x2 (EL 4K21X)”. */
const unitLabel = (u: Unit) => `${u.unit.name} ${unitMakeModel(u)} (${u.unit.plate})`

/** Czy pojazd można sprzedać; powód, gdy nie. */
export function cannotSellVehicle(v: Vehicle): string | null {
  if (v.jobs.length) return 'ma zadania w kolejce'
  if (!v.atBase) return 'nie stoi w bazie'
  if (v.trailerId) return 'ma podpiętą naczepę (najpierw odepnij)'
  return null
}

/** Czy naczepę można sprzedać; powód, gdy nie. */
export function cannotSellTrailer(t: Trailer, vehicles: Vehicle[]): string | null {
  if (t.vehicleId) return 'jest podpięta do ciągnika'
  if (!isTrailerFree(t, vehicles)) return 'ciągnik jedzie po nią'
  if (!t.atBase) return 'nie stoi w bazie'
  return null
}

/** Zlecenie z listy gracza albo oferta z giełdy o tym id. */
export function findOrderOrOffer(id: string): Order | Offer | null {
  const s = useGame.getState()
  return s.orders.find((o) => o.id === id) ?? offerById(s.seed, id)
}

const DAY = 24 * 3_600_000

/**
 * Czy kierowcę można przesiąść albo zwolnić: jego pojazd (jeśli ma) stoi w bazie bez zadań.
 * Zwraca powód, gdy nie można.
 */
export function driverLocked(d: Driver, vehicles: Vehicle[]): string | null {
  const v = vehicles.find((x) => x.id === d.vehicleId)
  if (!v) return null
  if (v.jobs.length > 0) return `${v.name} ma zadania w kolejce`
  if (!v.atBase) return `${v.name} nie stoi w bazie`
  return null
}

function initialState(now: number, setup?: GameSetup) {
  const base = setup ? baseIn(townById(setup.townId)) : DEFAULT_BASE
  const scenario = setup?.scenario ?? DEFAULT_SCENARIO
  const seed = Math.floor(Math.random() * 2 ** 31)
  const { vehicles, trailers } = startingFleet(base, now, seed, scenario)
  return {
    clock: realtimeClock(now),
    base,
    seed,
    vehicles,
    trailers,
    drivers: startingDrivers(seed, vehicles, now),
    hiredCandidates: [] as string[],
    orders: [] as Order[],
    events: [] as GameEvent[],
    balance: scenarioById(scenario).balance,
    ledger: [] as LedgerEntry[],
    daily: {} as DailyTotals,
    fixedPaidUntil: now,
    platePrefix: defaultPlatePrefix(base),
    scenario,
    started: !!setup,
    setupOpen: false,
    deliveries: [] as Delivery[],
    departOnTime: true,
    basket: [] as string[],
    basketVehicleId: null as string | null,
    foundedAt: now,
    bankReached: scenarioById(scenario).bankFloor as BankLevel,
    marketSince: scenarioById(scenario).marketOpen ? now : (null as number | null),
    starterEndsAt: null as number | null,
    dispatcher: startDispatcher(scenarioById(scenario).dispatcher, now),
    selection: null as Selection,
    plan: null as Plan | null,
    notices: [] as Notice[],
    queueBusy: [] as string[],
  }
}

export const useGame = create<GameState>()(
  persist(
    (set, get) => {
      const pushEvents = (events: GameEvent[], ...added: GameEvent[]) =>
        [...added.sort((a, b) => b.at - a.at), ...events].slice(0, MAX_EVENTS)
      const log = (event: GameEvent) => set({ events: pushEvents(get().events, event) })
      const notify = (text: string, tone: Notice['tone'], target: Selection): Notice => ({ id: ++noticeSeq, text, tone, target })

      /** Nowy stan konta po operacjach; ostrzeżenie, gdy saldo spada poniżej zera. */
      const booked = (entries: LedgerEntry[]) => {
        const { balance, ledger, notices, daily } = get()
        const next = balance + entries.reduce((sum, e) => sum + e.amount, 0)
        const warn = balance >= 0 && next < 0 ? [notify('Saldo spadło poniżej zera', 'warn', null)] : []
        return {
          balance: next,
          ledger: [...entries.sort((a, b) => b.at - a.at), ...ledger].slice(0, MAX_LEDGER),
          daily: addToDaily(daily, entries),
          notices: [...notices, ...warn].slice(-NOTICE_LIMIT),
        }
      }
      const book = (...entries: LedgerEntry[]) => entries.length && set(booked(entries))
      /** Paliwo oraz drogi i serwis za przejechane km zadania (do `until`). */
      const driveEntries = (v: Vehicle, job: Job, at: number, until = Infinity): LedgerEntry[] => {
        const fuel = jobFuel(v, job, until)
        const what = job.kind === 'order' ? 'kurs' : job.kind === 'trailer' ? 'jazda po naczepę' : 'powrót do bazy'
        const km = `${Math.round(fuel.km)} km`
        const out: LedgerEntry[] = []
        if (fuel.cost > 0) out.push({ at, amount: -fuel.cost, kind: 'fuel', text: `${v.name}: ${what}, ${km}, ${Math.round(fuel.litres)} l` })
        if (fuel.road > 0) out.push({ at, amount: -fuel.road, kind: 'road', text: `${v.name}: ${what}, ${km}` })
        return out
      }

      const samePlan = (orderId: string, vehicleId: string) => {
        const p = get().plan
        return p?.orderId === orderId && p.vehicleId === vehicleId
      }

      /** Wyznacza trasę A→B zlecenia (do podglądu na mapie i do planu). */
      const loadRoute = async (o: Offer) => {
        const empty = { orderId: o.id, vehicleId: null, fromPos: null, toA: null }
        const cached = routeCache.get(o.id)
        if (cached) return set({ plan: { ...empty, aToB: { status: 'ready', value: cached } } })
        set({ plan: { ...empty, aToB: { status: 'loading' } } })
        try {
          const route = await fetchRoute(o.from.pos, o.to.pos)
          routeCache.set(o.id, route)
          if (get().plan?.orderId === o.id) set({ plan: { ...get().plan!, aToB: { status: 'ready', value: route } } })
        } catch (e) {
          if (get().plan?.orderId === o.id) set({ plan: { ...get().plan!, aToB: { status: 'error', message: errMsg(e) } } })
        }
      }

      /** Zdejmuje przydział (i zadania po nim w kolejce pojazdu); zwraca zaktualizowane zlecenia. */
      const releaseAssignment = (order: Order, now: number): boolean => {
        const found = findJob(order, get().vehicles)
        if (!found) {
          set({ orders: get().orders.map((o) => (o.id === order.id ? { ...o, status: 'accepted', vehicleId: null } : o)) })
          return true
        }
        return dropJob(found.vehicle, found.jobIndex, now)
      }

      /**
       * Zdejmuje jedno zadanie z kolejki. Zaczęte: pojazd zatrzymuje się tam, gdzie jest.
       * Dalsze zadania schodzą na chwilę z kolejki i wracają ułożone od nowa (`requeue`).
       */
      const dropJob = (v: Vehicle, jobIndex: number, now: number): boolean => {
        const job = v.jobs[jobIndex]
        if (!job || (job.kind === 'order' && isLoaded(job, now))) return false
        const rest = v.jobs.slice(jobIndex + 1)
        cutVehicleQueue(v, jobIndex, now, job.orderId, true)
        if (rest.length) void requeue(v.id, rest)
        return true
      }

      const setBusy = (vehicleId: string, on: boolean) =>
        set({ queueBusy: on ? [...get().queueBusy, vehicleId] : get().queueBusy.filter((x) => x !== vehicleId) })
      const isBusy = (vehicleId: string) => get().queueBusy.includes(vehicleId)
      const orderOf = (id: string) => get().orders.find((o) => o.id === id) ?? null
      const findVehicle = (id: string) => get().vehicles.find((x) => x.id === id) ?? null
      const driverFor = (vehicleId: string) => get().drivers.find((d) => d.vehicleId === vehicleId) ?? null
      /** Czas pracy kierowcy pojazdu w chwili `at` (po zadaniach z kolejki do tej chwili). */
      const hosFor = (v: Vehicle, at: number): Hos | null => {
        const d = driverFor(v.id)
        return d && hosAt(d.hos, v.jobs, at)
      }
      const needDriver = (v: Vehicle) => {
        if (driverFor(v.id)) return true
        set({ notices: [...get().notices, notify(`${v.name}: brak kierowcy`, 'warn', { kind: 'vehicle', id: v.id })].slice(-NOTICE_LIMIT) })
        return false
      }
      /** Zapisuje czas pracy kierowcy pojazdu na chwilę `now` (przed zmianą jego kolejki). */
      const foldHos = (v: Vehicle, now: number) => {
        const d = driverFor(v.id)
        if (d) set({ drivers: get().drivers.map((x) => (x.id === d.id ? { ...x, hos: hosAt(d.hos, v.jobs, now) } : x)) })
      }

      /** Dojazdy dla zadań `tail` za pierwszymi `keep` zadaniami pojazdu (już dla pojazdu). */
      const fetchApproaches = (v: Vehicle, keep: number, tail: Job[], now: number) =>
        Promise.all(approachNeeds(v, keep, tail, now).map(async (n) => n.ready ?? routeFor(v, await fetchRoute(n.from, n.to))))

      /** Czy koniec pierwszych `keep` zadań jest tam, gdzie był (od tego miejsca liczyliśmy dojazdy). */
      const sameStart = (before: Vehicle, keepBefore: number, after: Vehicle, keepAfter: number, now: number) => {
        const a = queueEnd({ ...before, jobs: before.jobs.slice(0, keepBefore) }, now)
        const b = queueEnd({ ...after, jobs: after.jobs.slice(0, keepAfter) }, now)
        return samePlace(a.pos, b.pos) && a.trailerId === b.trailerId
      }

      /** Dopisuje zadania zdjęte z kolejki z powrotem na jej koniec, z nowymi dojazdami. */
      /**
       * Układa od nowa niezaczęte zadania pojazdu (od `firstMovable`): `makeTail` dostaje je i zwraca nową listę
       * (albo null, gdy zmiany nie da się zrobić). Dojazdy z serwera tras tylko tam, gdzie zmieniło się miejsce startu.
       */
      const retimeTail = async (vehicleId: string, makeTail: (old: Job[], keep: number) => Job[] | null, what: string) => {
        const v = findVehicle(vehicleId)
        if (!v || isBusy(vehicleId)) return
        const now = nowInGame()
        const keep = firstMovable(v, now)
        const old = v.jobs.slice(keep)
        const tail = makeTail(old, keep)
        if (!tail) return
        setBusy(vehicleId, true)
        try {
          const approaches = await fetchApproaches(v, keep, tail, now)
          const cur = findVehicle(vehicleId)
          const t = nowInGame()
          // Przez czas wyznaczania tras kolejka mogła się zmienić (zadanie skończyło się albo zaczęło).
          const keepNow = cur ? cur.jobs.length - old.length : -1
          const unchanged =
            cur && keepNow >= 0 && old.every((j, i) => cur.jobs[keepNow + i] === j) && firstMovable(cur, t) <= keepNow && sameStart(v, keep, cur, keepNow, t)
          if (!unchanged) throw new Error('kolejka pojazdu zmieniła się w międzyczasie, spróbuj jeszcze raz')
          const jobs = rebuildQueue(cur, keepNow, tail, approaches, orderOf, t, driverFor(vehicleId)?.hos ?? null)
          set({ vehicles: get().vehicles.map((x) => (x.id === vehicleId ? { ...cur, jobs } : x)) })
          log({ at: t, text: `${v.name}: ${what}` })
        } catch (e) {
          set({ notices: [...get().notices, notify(`${v.name}: nie zmieniono kolejki (${errMsg(e)})`, 'warn', { kind: 'vehicle', id: vehicleId })].slice(-NOTICE_LIMIT) })
        } finally {
          setBusy(vehicleId, false)
        }
      }

      const requeue = async (vehicleId: string, rest: Job[]) => {
        const v = findVehicle(vehicleId)
        if (!v) return
        const nos = rest.flatMap((j) => (j.orderId ? [`#${orderOf(j.orderId)?.no}`] : []))
        setBusy(vehicleId, true)
        try {
          const approaches = await fetchApproaches(v, v.jobs.length, rest, nowInGame())
          const cur = findVehicle(vehicleId)
          const now = nowInGame()
          if (!cur || !sameStart(v, v.jobs.length, cur, cur.jobs.length, now)) throw new Error('kolejka pojazdu zmieniła się')
          if (rest.some((j) => j.orderId && orderOf(j.orderId)?.status !== 'accepted')) throw new Error('zlecenie zmieniło stan')
          const jobs = rebuildQueue(cur, cur.jobs.length, rest, approaches, orderOf, now, driverFor(vehicleId)?.hos ?? null)
          const ids = new Set(rest.flatMap((j) => (j.orderId ? [j.orderId] : [])))
          set({
            vehicles: get().vehicles.map((x) => (x.id === vehicleId ? { ...cur, jobs } : x)),
            orders: get().orders.map((o) => (ids.has(o.id) ? { ...o, status: 'assigned', vehicleId } : o)),
          })
          if (nos.length) log({ at: now, text: `${v.name}: dalsze zlecenia przeliczone od nowa (${nos.join(', ')})` })
        } catch (e) {
          const text = `${v.name}: nie udało się ułożyć dalszej kolejki (${errMsg(e)})${nos.length ? `, zlecenia ${nos.join(', ')} wróciły do „przyjęte”` : ''}`
          log({ at: nowInGame(), warn: true, text })
          set({ notices: [...get().notices, notify(text, 'warn', { kind: 'vehicle', id: vehicleId })].slice(-NOTICE_LIMIT) })
        } finally {
          setBusy(vehicleId, false)
        }
      }

      /** Tnie kolejkę pojazdu od `jobIndex`; zlecenia z wyciętych zadań wracają do „przyjęte”. */
      const cutVehicleQueue = (v: Vehicle, jobIndex: number, now: number, mainOrderId: string | null, quiet = false) => {
        // Przerwana jazda: paliwo za przejechaną część.
        const started = v.jobs[jobIndex] && now >= jobDepartsAt(v.jobs[jobIndex]) ? v.jobs[jobIndex] : null
        // Powrót przerwany w czasie odpoczynku w bazie: paliwo zaksięgowano już przy dojeździe.
        const arrived = started && baseArrivalAt(started)
        if (started && !(arrived && now >= arrived)) book(...driveEntries(v, started, now, now))
        foldHos(v, now)
        const { vehicle, releasedOrderIds } = cutQueue(v, jobIndex, now, placeName)
        const released = new Set(releasedOrderIds)
        set({
          vehicles: get().vehicles.map((v) => (v.id === vehicle.id ? vehicle : v)),
          orders: get().orders.map((o) => (released.has(o.id) ? { ...o, status: 'accepted', vehicleId: null } : o)),
        })
        const others = get().orders.filter((o) => released.has(o.id) && o.id !== mainOrderId)
        if (others.length > 0 && !quiet) {
          log({ at: now, warn: true, text: `${vehicle.name}: zdjęto też dalsze zlecenia z kolejki (${others.map((o) => `#${o.no}`).join(', ')})` })
        }
      }

      /** Oferta z giełdy staje się zleceniem gracza; false, gdy już jej nie ma. */
      const take = (id: string): boolean => {
        const { seed, orders } = get()
        const now = nowInGame()
        const offer = offerById(seed, id)
        if (!offer || !isOnMarket(offer, now) || orders.some((o) => o.id === id)) return false
        // Giełda bez abonamentu jest zamknięta (ogłoszenia są dostępne zawsze).
        if (!offer.source && get().marketSince === null) return false
        set({ orders: [...get().orders, acceptOffer(offer, now)] })
        log({ at: now, text: `Przyjęto zlecenie #${offer.no}: ${offer.from.name} → ${offer.to.name}, ${offer.cargo}` })
        return true
      }

      return {
        ...initialState(Date.now()),

        selectOffer: (id) => {
          const offer = offerById(get().seed, id)
          if (!offer) return
          set({ selection: { kind: 'offer', id } })
          void loadRoute(offer)
        },

        selectOrder: (id) => {
          const order = get().orders.find((o) => o.id === id)
          if (!order) return
          set({ selection: { kind: 'order', id } })
          if (order.status === 'accepted') void loadRoute(order)
          else set({ plan: null })
        },

        revealOrder: (id) => {
          get().selectOrder(id)
          get().setDrawer('orders')
        },

        // Po otwarciu gry panel zwinięty i bez zakładki (giełda na początku gry jest zamknięta).
        drawerTab: null as DrawerTab | null,
        drawerSize: 'min' as DrawerSize,
        setDrawer: (tab, size) => {
          const s = size ?? get().drawerSize
          // Rozwinięcie bez wybranej zakładki: tablica ofert, którą gracz ma (ogłoszenia, póki giełda zamknięta).
          const cur = get().drawerTab ?? (s !== 'min' ? (get().marketSince === null ? 'ads' : 'market') : null)
          set({ drawerTab: tab ?? cur, drawerSize: tab && s === 'min' ? 'mid' : s })
        },

        selectVehicle: (id) => set({ selection: { kind: 'vehicle', id }, plan: null }),

        focusJob: (vehicleId, key) => set({ selection: key ? { kind: 'vehicle', id: vehicleId, job: key } : { kind: 'vehicle', id: vehicleId } }),

        selectTrailer: (id) => set({ selection: { kind: 'trailer', id }, plan: null }),

        selectDriver: (id) => set({ selection: { kind: 'driver', id }, plan: null }),

        selectBase: () => set({ selection: { kind: 'base' }, plan: null }),

        clearSelection: () => set({ selection: null, plan: null }),

        takeOffer: (id) => {
          if (take(id)) set({ selection: { kind: 'order', id } })
        },

        toggleBasket: (id) => {
          const { basket } = get()
          set({ basket: basket.includes(id) ? basket.filter((x) => x !== id) : [...basket, id] })
        },

        moveInBasket: (id, delta) => {
          const basket = [...get().basket]
          const i = basket.indexOf(id)
          const j = i + delta
          if (i < 0 || j < 0 || j >= basket.length) return
          ;[basket[i], basket[j]] = [basket[j], basket[i]]
          set({ basket })
        },

        sortBasket: () => {
          const { seed, basket } = get()
          const at = (id: string) => offerById(seed, id)?.loadFrom ?? Infinity
          set({ basket: [...basket].sort((a, b) => at(a) - at(b)) })
        },

        clearBasket: () => set({ basket: [] }),

        setBasketVehicle: (id) => set({ basketVehicleId: id }),
        searchForVehicle: (id) => {
          // Giełda: tryb „dla pojazdu” z oceną, czy zdąży. Ogłoszenia jej nie mają (tam gracz planuje sam):
          // ustawiamy tylko filtry pod ładowność i miejsce, gdzie pojazd będzie wolny.
          const market = get().marketSince !== null
          set({ ...(market ? { basketVehicleId: id } : {}), selection: { kind: 'vehicle', id }, plan: null })
          const v = findVehicle(id)
          if (!market && v) {
            const end = queueEnd(v, nowInGame())
            const cap = capacityOf(v, get().trailers.find((t) => t.id === end.trailerId) ?? null)
            useMarketFilters.getState().setFilters('ads', {
              text: nearestTown(end.pos).name,
              searchIn: 'a',
              otherText: '',
              body: cap?.body ?? '',
              minT: '',
              maxT: cap ? String(cap.capacityKg / 1000) : '',
              maxPal: cap?.pallets ? String(cap.pallets) : '',
            })
          }
          get().setDrawer(market ? 'market' : 'ads')
        },

        takeBasket: () => {
          const taken = get().basket.filter((id) => take(id))
          set({ basket: get().basket.filter((id) => !taken.includes(id)) })
          return taken.length
        },

        queueBasket: async () => {
          const { basket, basketVehicleId, seed } = get()
          const v = basketVehicleId ? findVehicle(basketVehicleId) : null
          if (!v || isBusy(v.id) || !needDriver(v)) return
          const warn = (text: string) => {
            log({ at: nowInGame(), warn: true, text })
            set({ notices: [...get().notices, notify(text, 'warn', { kind: 'vehicle', id: v.id })].slice(-NOTICE_LIMIT) })
          }
          // Zestaw po kolejce musi pasować do każdego zlecenia (ciągnik nie przepina naczepy po drodze).
          const startTrailer = get().trailers.find((t) => t.id === queueEnd(v, nowInGame()).trailerId) ?? null
          const cap = capacityOf(v, startTrailer)
          const wanted = basket.filter((id) => {
            const o = orderOf(id)
            if (o) return o.status === 'accepted'
            const offer = offerById(seed, id)
            return !!offer && isOnMarket(offer, nowInGame())
          })
          const misfit = wanted.find((id) => cannotCarry(cap, orderOf(id) ?? offerById(seed, id)!))
          if (misfit) return warn(`${v.name}: nie przewiezie #${(orderOf(misfit) ?? offerById(seed, misfit))?.no} z koszyka, nic nie wzięto`)
          const full = queueRefusal(v, get().dispatcher, nowInGame(), wanted.length)
          if (full) return warn(`${v.name}: ${full}, nic nie wzięto`)
          const ids = wanted.filter((id) => orderOf(id) || take(id))
          if (!ids.length) return
          set({ basket: get().basket.filter((id) => !ids.includes(id)) })

          setBusy(v.id, true)
          try {
            // Trasy: dojazd od końca poprzedniego zadania do A i A→B (z pamięci, jeśli już były).
            let pos = queueEnd(v, nowInGame()).pos
            const routes: { toA: Route; aToB: Route }[] = []
            for (const id of ids) {
              const o = orderOf(id)!
              const toA = samePlace(pos, o.from.pos) ? stayRoute(pos) : await fetchRoute(pos, o.from.pos)
              let aToB = routeCache.get(id)
              if (!aToB) {
                aToB = await fetchRoute(o.from.pos, o.to.pos)
                routeCache.set(id, aToB)
              }
              routes.push({ toA, aToB })
              pos = o.to.pos
            }
            const now = nowInGame()
            const cur = findVehicle(v.id)
            if (!cur || !sameStart(v, v.jobs.length, cur, cur.jobs.length, now)) throw new Error('kolejka pojazdu zmieniła się')
            if (ids.some((id) => orderOf(id)?.status !== 'accepted')) throw new Error('zlecenie zmieniło stan')
            const onTime = get().departOnTime
            const jobs = [...cur.jobs]
            const notes: string[] = []
            ids.forEach((id, i) => {
              const o = orderOf(id)!
              const from = queueEnd({ ...cur, jobs }, now)
              const phases = orderPhases(from.at, from.pos, o, routeFor(cur, routes[i].toA), routeFor(cur, routes[i].aToB), hosFor({ ...cur, jobs }, from.at), onTime)
              const job: Job = { kind: 'order', orderId: o.id, endPlaceName: o.to.name, phases, ...(onTime && { departOnTime: true }) }
              const late = planLateness(o, job)
              notes.push(`#${o.no}${late.load ? ' (spóźni się na załadunek)' : late.delivery ? ' (spóźni się z rozładunkiem)' : ''}`)
              jobs.push(job)
            })
            set({
              vehicles: get().vehicles.map((x) => (x.id === cur.id ? { ...cur, jobs } : x)),
              orders: get().orders.map((o) => (ids.includes(o.id) ? { ...o, status: 'assigned', vehicleId: cur.id } : o)),
              selection: { kind: 'vehicle', id: cur.id },
              plan: null,
            })
            log({ at: now, warn: notes.some((n) => n.includes('spóźni')), text: `${cur.name}: z koszyka do kolejki ${notes.join(', ')}` })
          } catch (e) {
            const nos = ids.map((id) => `#${orderOf(id)?.no}`).join(', ')
            warn(`${v.name}: nie udało się dodać koszyka do kolejki (${errMsg(e)}), zlecenia ${nos} są przyjęte, przydziel je ręcznie`)
          } finally {
            setBusy(v.id, false)
          }
        },

        planVehicle: async (vehicleId) => {
          const { plan, vehicles, orders } = get()
          const v = vehicles.find((x) => x.id === vehicleId)
          const order = orders.find((o) => o.id === plan?.orderId)
          if (!plan || !v || !order || order.status !== 'accepted') return
          const from = queueEnd(v, nowInGame())
          const fresh = plan.fromPos && samePlace(plan.fromPos, from.pos)
          if (plan.vehicleId === vehicleId && plan.toA?.status === 'ready' && fresh) return
          set({ plan: { ...plan, vehicleId, fromPos: from.pos, toA: { status: 'loading' } } })
          try {
            const route = await fetchRoute(from.pos, order.from.pos)
            if (samePlan(order.id, vehicleId)) set({ plan: { ...get().plan!, toA: { status: 'ready', value: route } } })
          } catch (e) {
            if (samePlan(order.id, vehicleId)) set({ plan: { ...get().plan!, toA: { status: 'error', message: errMsg(e) } } })
          }
        },

        setDepartOnTime: (onTime) => set({ departOnTime: onTime }),

        confirmPlan: () => {
          const { plan, orders } = get()
          if (plan?.aToB.status !== 'ready' || plan.toA?.status !== 'ready') return
          const order = orders.find((o) => o.id === plan.orderId)
          const v = get().vehicles.find((x) => x.id === plan.vehicleId)
          if (!v || !order || order.status !== 'accepted' || isBusy(v.id) || !needDriver(v)) return
          const now = nowInGame()
          const full = queueRefusal(v, get().dispatcher, now)
          if (full) {
            const text = `${v.name}: ${full}`
            set({ notices: [...get().notices, notify(text, 'warn', { kind: 'vehicle', id: v.id })].slice(-NOTICE_LIMIT) })
            return
          }
          const from = queueEnd(v, now)
          if (plan.fromPos && (from.pos[0] !== plan.fromPos[0] || from.pos[1] !== plan.fromPos[1])) {
            // Kolejka pojazdu zmieniła się w międzyczasie: liczymy dojazd od nowa.
            set({ plan: { ...plan, vehicleId: null, toA: null } })
            return get().planVehicle(v.id)
          }
          // Zestaw po kolejce musi pasować (naczepa mogła się zmienić w międzyczasie).
          const trailer = get().trailers.find((t) => t.id === from.trailerId) ?? null
          if (cannotCarry(capacityOf(v, trailer), order)) return set({ plan: { ...plan, vehicleId: null, toA: null } })
          const a = order.from.name
          const b = order.to.name
          const onTime = get().departOnTime
          const phases = orderPhases(from.at, from.pos, order, routeFor(v, plan.toA.value), routeFor(v, plan.aToB.value), hosFor(v, from.at), onTime)
          const job: Job = { kind: 'order', orderId: order.id, endPlaceName: b, phases, ...(onTime && { departOnTime: true }) }
          const departs = jobDepartsAt(job)
          const late = planLateness(order, job)
          const queued = v.jobs.length > 0
          set({
            vehicles: get().vehicles.map((x) => (x.id === v.id ? { ...x, jobs: [...x.jobs, job] } : x)),
            orders: get().orders.map((o) => (o.id === order.id ? { ...o, status: 'assigned', vehicleId: v.id } : o)),
            // Po przydziale pokazujemy pojazd (kolejka z nowym zadaniem), jak po wybraniu go z floty.
            selection: { kind: 'vehicle', id: v.id },
            plan: null,
          })
          log({
            at: now,
            warn: late.load || late.delivery,
            text:
              `${v.name}: przydzielono zlecenie #${order.no} (${a} → ${b})${queued ? ', w kolejce' : ''}` +
              (departs > Math.max(now, from.at) + 60_000 ? `, wyjazd ${new Date(departs).toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : '') +
              (late.load ? ', spóźni się na załadunek' : late.delivery ? ', spóźni się z rozładunkiem' : ''),
          })
        },

        unassign: (orderId) => {
          const order = get().orders.find((o) => o.id === orderId)
          if (!order || order.status !== 'assigned') return
          const now = nowInGame()
          const name = get().vehicles.find((v) => v.id === order.vehicleId)?.name
          if (releaseAssignment(order, now)) log({ at: now, text: `${name}: cofnięto przydział zlecenia #${order.no}` })
        },

        cancelOrder: (orderId) => {
          const order = get().orders.find((o) => o.id === orderId)
          if (!order) return
          const now = nowInGame()
          const terms = cancelTerms(order, get().vehicles, now)
          if (!terms.allowed) return
          if (order.status === 'assigned' && !releaseAssignment(order, now)) return
          if (terms.free) {
            // Zlecenie znika z listy gracza; jeśli jeszcze żyje na giełdzie, znów jest do wzięcia.
            set({ orders: get().orders.filter((o) => o.id !== orderId) })
            log({ at: now, text: `Rezygnacja ze zlecenia #${order.no} (bez kosztów), wraca na giełdę` })
          } else {
            const penalty = cancelPenalty(order.price)
            set({
              orders: get().orders.map((o) =>
                o.id === orderId ? { ...o, status: 'cancelled', vehicleId: null, penalty: true, penaltyZl: penalty, doneAt: now } : o,
              ),
            })
            book({ at: now, amount: -penalty, kind: 'penalty', text: `Rezygnacja ze zlecenia #${order.no} po terminie` })
            log({ at: now, warn: true, text: `Rezygnacja ze zlecenia #${order.no} po terminie: kara ${penalty} zł` })
          }
          if (get().selection?.kind === 'order' && terms.free) set({ selection: null, plan: null })
        },

        returnToBase: async (vehicleId) => {
          const v = get().vehicles.find((x) => x.id === vehicleId)
          if (!v || !needDriver(v)) return
          const from = queueEnd(v, nowInGame())
          if (from.atBase) return
          const route = await fetchRoute(from.pos, get().base.pos)
          const current = get().vehicles.find((x) => x.id === vehicleId)!
          const now = nowInGame()
          const again = queueEnd(current, now)
          if (again.atBase || again.pos !== from.pos) return
          // Domyślnie kierowca odpoczywa w bazie (sen / odpoczynek dobowy), zanim ruszy do następnego zadania.
          const job: Job = {
            kind: 'return',
            orderId: null,
            endPlaceName: get().base.name,
            restAtEnd: true,
            phases: buildPhases(again.at, again.pos, [{ kind: 'drive', label: 'Powrót do bazy', route: routeFor(current, route) }, BASE_REST], hosFor(current, again.at)),
          }
          set({ vehicles: get().vehicles.map((x) => (x.id === vehicleId ? { ...x, jobs: [...x.jobs, job] } : x)) })
          log({ at: now, text: `${v.name}: powrót do bazy${current.jobs.length ? ' (po zakończeniu kolejki)' : ''}` })
        },

        setTrailer: (vehicleId, trailerId) => {
          const { vehicles, trailers } = get()
          const v = vehicles.find((x) => x.id === vehicleId)
          const next = coupleTrailer(vehicles, trailers, vehicleId, trailerId)
          const name = trailers.find((t) => t.id === (trailerId ?? v?.trailerId))?.name
          set(next)
          log({ at: nowInGame(), text: `${v?.name}: ${trailerId ? 'podpięto' : 'odpięto'} naczepę ${name}` })
        },

        fetchTrailer: async (vehicleId, trailerId) => {
          const ok = () => {
            const v = get().vehicles.find((x) => x.id === vehicleId)
            const t = get().trailers.find((x) => x.id === trailerId)
            return v && t && isIdleTractor(v) && isTrailerFree(t, get().vehicles) ? { v, t } : null
          }
          const first = ok()
          if (!first) throw new Error('Ciągnik ma zadania albo naczepa nie jest już wolna')
          if (!driverFor(vehicleId)) throw new Error('Ciągnik nie ma kierowcy')
          if (samePlace(first.v.pos, first.t.pos)) return get().setTrailer(vehicleId, trailerId)
          const route = await fetchRoute(first.v.pos, first.t.pos)
          const again = ok()
          if (!again || again.v.pos !== first.v.pos) throw new Error('Stan ciągnika lub naczepy zmienił się, spróbuj jeszcze raz')
          const { v, t } = again
          const place = t.atBase ? get().base.name : t.locName
          const now = nowInGame()
          const job: Job = {
            kind: 'trailer',
            orderId: null,
            trailerId,
            endAtBase: t.atBase,
            endPlaceName: place,
            phases: buildPhases(now, v.pos, [{ kind: 'drive', label: `Jazda po naczepę ${t.name}: ${place}`, route: routeFor(v, route) }], hosFor(v, now)),
          }
          // Wpis „Jazda po naczepę…” doda dziennik etapów w `settle`.
          set({ vehicles: get().vehicles.map((x) => (x.id === vehicleId ? { ...x, jobs: [job] } : x)) })
        },

        cancelJob: (vehicleId, jobIndex) => {
          const v = get().vehicles.find((x) => x.id === vehicleId)
          const job = v?.jobs[jobIndex]
          if (!v || !job || isBusy(vehicleId)) return
          const now = nowInGame()
          const order = job.orderId ? orderOf(job.orderId) : null
          if (!dropJob(v, jobIndex, now)) return
          log({ at: now, text: `${v.name}: ${order ? `zdjęto zlecenie #${order.no} z kolejki` : `odwołano zadanie (${firstDrive(job).label})`}` })
        },

        redirectJob: (vehicleId, jobIndex) => {
          const v = findVehicle(vehicleId)
          const now = nowInGame()
          if (!v || isBusy(vehicleId) || !canRedirect(v, jobIndex, now)) return
          const cur = v.jobs[0]
          const chosen = v.jobs[jobIndex]
          const what = cur.orderId ? `#${orderOf(cur.orderId)?.no}` : 'powrót do bazy'
          log({ at: now, text: `${v.name}: przekierowanie, najpierw #${orderOf(chosen.orderId!)?.no}, potem ${what}` })
          // Pojazd zatrzymuje się tam, gdzie jest (paliwo i czas pracy do tej chwili), a kolejka układa się od nowa.
          const tail = redirectTail(v.jobs, jobIndex)
          cutVehicleQueue(v, 0, now, null, true)
          void requeue(vehicleId, tail)
        },

        moveJob: async (vehicleId, jobIndex, delta) => {
          const v = findVehicle(vehicleId)
          if (!v) return
          const to = jobIndex + delta
          const moved = v.jobs[jobIndex]
          const what = moved?.orderId ? `zlecenie #${orderOf(moved.orderId)?.no}` : 'powrót do bazy'
          await retimeTail(vehicleId, (old, keep) => {
            if (jobIndex < keep || to < keep || to >= v.jobs.length) return null
            const tail = [...old]
            ;[tail[jobIndex - keep], tail[to - keep]] = [tail[to - keep], tail[jobIndex - keep]]
            return tail
          }, `${what} ${delta < 0 ? 'wcześniej' : 'później'} w kolejce`)
        },

        setJobDepart: async (vehicleId, jobIndex, onTime) => {
          const job = findVehicle(vehicleId)?.jobs[jobIndex]
          if (!job || job.kind !== 'order' || !!job.departOnTime === onTime) return
          const no = job.orderId ? orderOf(job.orderId)?.no : null
          await retimeTail(vehicleId, (old, keep) => {
            if (jobIndex < keep) return null
            return old.map((j, i) => {
              if (i !== jobIndex - keep) return j
              const { departOnTime: _, ...rest } = j
              return onTime ? { ...rest, departOnTime: true } : rest
            })
          }, `zlecenie #${no}: wyjazd ${onTime ? 'tak, żeby zdążyć' : 'od razu'}`)
        },

        setJobRest: async (vehicleId, jobIndex, rest) => {
          const job = findVehicle(vehicleId)?.jobs[jobIndex]
          if (!job || job.kind !== 'return' || !!job.restAtEnd === rest) return
          await retimeTail(vehicleId, (old, keep) => {
            if (jobIndex < keep) return null
            return old.map((j, i) => {
              if (i !== jobIndex - keep) return j
              const { restAtEnd: _, ...other } = j
              return rest ? { ...other, restAtEnd: true } : other
            })
          }, `powrót do bazy: ${rest ? 'z odpoczynkiem w bazie' : 'bez odpoczynku w bazie'}`)
        },

        hireDriver: (candidateId) => {
          const { seed, hiredCandidates } = get()
          const now = nowInGame()
          const c = activeCandidates(seed, now, new Set(hiredCandidates), candidateMarket(get(), now)).find((x) => x.id === candidateId)
          if (!c) return
          set({
            drivers: [...get().drivers, hireCandidate(c, now)],
            hiredCandidates: [...hiredCandidates, c.id].slice(-200),
            selection: { kind: 'driver', id: c.id },
          })
          log({ at: now, text: `Zatrudniono kierowcę: ${c.name} (${c.license === 'CE' ? 'C+E' : c.license})` })
        },

        fireDriver: (driverId) => {
          const d = get().drivers.find((x) => x.id === driverId)
          if (!d || driverLocked(d, get().vehicles)) return
          const now = nowInGame()
          // Pensja za rozpoczętą dobę do dnia zwolnienia.
          const owed = Math.round((d.wageDay * Math.max(0, now - d.paidUntil)) / DAY)
          set({ drivers: get().drivers.filter((x) => x.id !== driverId), selection: null })
          if (owed > 0) book({ at: now, amount: -owed, kind: 'staff', text: `Pensja przy zwolnieniu: ${d.name}` })
          log({ at: now, text: `Zwolniono kierowcę: ${d.name}` })
        },

        assignDriver: (driverId, vehicleId) => {
          const { drivers, vehicles } = get()
          const d = drivers.find((x) => x.id === driverId)
          if (!d || d.vehicleId === vehicleId || driverLocked(d, vehicles)) return
          const v = vehicleId ? vehicles.find((x) => x.id === vehicleId) : null
          if (vehicleId && (!v || !canDrive(d.license, v))) return
          const prev = v ? drivers.find((x) => x.vehicleId === v.id) : null
          if (v && prev && driverLocked(prev, vehicles)) return
          set({
            drivers: drivers.map((x) => {
              // Zasady czasu pracy idą za pojazdem: bus bez tachografu, ciężarówka z nim.
              if (x.id === d.id) return { ...x, vehicleId, hos: v ? withTacho(x.hos, hasTacho(v)) : x.hos }
              if (prev && x.id === prev.id) return { ...x, vehicleId: null }
              return x
            }),
          })
          const now = nowInGame()
          const oldV = vehicles.find((x) => x.id === d.vehicleId)
          log({
            at: now,
            text: v
              ? `${d.name} jeździ teraz pojazdem ${v.name}${prev ? ` (${prev.name} bez pojazdu)` : ''}`
              : `${d.name} zdjęty z pojazdu ${oldV?.name ?? ''}`,
          })
        },

        buy: (unit, catalogId, payment) => {
          const { vehicles, trailers, deliveries, base, platePrefix, balance } = get()
          const c = unit === 'vehicle' ? catalogVehicle(catalogId) : catalogTrailer(catalogId)
          const now = nowInGame()
          const { finance, upfront } = purchase(c.price, payment, now)
          if (upfront > balance) throw new Error(`Za mało środków: potrzeba ${upfront} zł`)
          if (finance.lease) {
            const leaseCls = leaseClass(unit, unit === 'vehicle' ? vehicleModel({ model: catalogVehicle(catalogId).type } as Vehicle).cls : null)
            const { level, limit } = companyOf(get(), now)
            const why = leaseRefusal(level, limit, leaseCls, leaseOwed(get(), now), c.price - finance.lease.down)
            if (why) throw new Error(`Bank odmówił leasingu: ${why}`)
          }
          const all = [...fleetUnits(vehicles, trailers), ...deliveries]
          const cls = unit === 'vehicle' ? vehicleModel({ model: catalogVehicle(catalogId).type } as Vehicle).cls : 'trailer'
          const id = `${unit === 'vehicle' ? 'v' : 't'}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`
          const owned = {
            id,
            name: nextSideNo(cls, new Set(all.map((u) => u.unit.name))),
            catalogId,
            plate: randomPlate(platePrefix, Math.random, new Set(all.map((u) => u.unit.plate))),
            finance,
            pos: base.pos,
            atBase: true,
            locName: base.name,
          }
          const d: Delivery =
            unit === 'vehicle'
              ? { kind: 'vehicle', readyAt: now + DELIVERY_MS, unit: { ...owned, model: catalogVehicle(catalogId).type, trailerId: null, jobs: [], loggedPhase: -1 } }
              : { kind: 'trailer', readyAt: now + DELIVERY_MS, unit: { ...owned, model: catalogTrailer(catalogId).type, vehicleId: null } }
          const how = finance.lease ? `leasing, wpłata własna` : 'gotówka'
          set({ deliveries: [...deliveries, d] })
          book({ at: now, amount: -upfront, kind: 'fleet', text: `Zakup: ${unitLabel(d)}, ${how}` })
          log({ at: now, text: `Kupiono ${unitLabel(d)} (${how}), dostawa do bazy ${DELIVERY_MS ? new Date(d.readyAt).toLocaleString('pl-PL') : 'od ręki'}` })
          get().settle(now)
          // Od ręki: od razu pokazujemy nowy pojazd; inaczej zostaje formularz (pojazd widać we flocie „W dostawie”).
          if (get().deliveries.every((x) => x.unit.id !== id)) set({ selection: { kind: unit, id } })
          return id
        },

        sell: (unit, id) => {
          const { vehicles, trailers, fixedPaidUntil } = get()
          const now = nowInGame()
          let u: Unit
          if (unit === 'vehicle') {
            const v = vehicles.find((x) => x.id === id)
            if (!v || isBusy(id)) return
            const why = cannotSellVehicle(v)
            if (why) throw new Error(`Nie można sprzedać: ${why}`)
            u = { kind: 'vehicle', unit: v }
          } else {
            const t = trailers.find((x) => x.id === id)
            if (!t) return
            const why = cannotSellTrailer(t, vehicles)
            if (why) throw new Error(`Nie można sprzedać: ${why}`)
            u = { kind: 'trailer', unit: t }
          }
          const sale = saleTerms(u.unit.finance, now)
          // Koszty od ostatniej północy do sprzedaży (potem jednostki już nie ma w rozliczeniu).
          const cost = unitCosts(u, fixedPaidUntil, now)
          const entries: LedgerEntry[] = [
            { at: now, amount: sale.value, kind: 'fleet', text: `Sprzedaż: ${unitLabel(u)}` },
          ]
          if (sale.payoff) entries.push({ at: now, amount: -sale.payoff, kind: 'fleet', text: `Spłata leasingu przy sprzedaży: ${u.unit.name}` })
          if (Math.round(cost.insurance)) entries.push({ at: now, amount: -Math.round(cost.insurance), kind: 'fixed', text: `Ubezpieczenie do sprzedaży: ${u.unit.name}` })
          if (Math.round(cost.lease)) entries.push({ at: now, amount: -Math.round(cost.lease), kind: 'lease', text: `Rata leasingu do sprzedaży: ${u.unit.name}` })
          set({
            vehicles: vehicles.filter((x) => x.id !== id),
            trailers: trailers.filter((x) => x.id !== id),
            drivers: get().drivers.map((d) => (d.vehicleId === id ? { ...d, vehicleId: null } : d)),
            basketVehicleId: get().basketVehicleId === id ? null : get().basketVehicleId,
            selection: null,
            plan: null,
          })
          book(...entries)
          log({ at: now, text: `Sprzedano ${unitLabel(u)} za ${sale.value} zł${sale.payoff ? `, spłata leasingu ${sale.payoff} zł` : ''}` })
        },

        renameUnit: (unit, id, field, value) => {
          const { vehicles, trailers, deliveries } = get()
          const next = field === 'plate' ? normalizePlate(value) : value.trim().slice(0, 12)
          if (!next) throw new Error(field === 'plate' ? 'Podaj numer rejestracyjny' : 'Podaj numer boczny')
          const others = [...fleetUnits(vehicles, trailers), ...deliveries].filter((u) => u.unit.id !== id)
          if (others.some((u) => u.unit[field].toUpperCase() === next.toUpperCase())) {
            throw new Error(field === 'plate' ? `Numer ${next} ma już inny pojazd` : `Numer boczny ${next} jest już zajęty`)
          }
          const old = (unit === 'vehicle' ? vehicles : trailers).find((x) => x.id === id)
          if (!old || old[field] === next) return
          if (unit === 'vehicle') set({ vehicles: vehicles.map((x) => (x.id === id ? { ...x, [field]: next } : x)) })
          else set({ trailers: trailers.map((x) => (x.id === id ? { ...x, [field]: next } : x)) })
          log({ at: nowInGame(), text: `${old.name}: ${field === 'plate' ? `nowa rejestracja ${next} (była ${old.plate})` : `nowy numer boczny ${next}`}` })
        },

        setPlatePrefix: (prefix) => {
          const p = normalizePrefix(prefix)
          if (p) set({ platePrefix: p })
        },

        selectShop: (unit, id) => set({ selection: { kind: 'shop', unit, id }, plan: null }),

        setSpeed: (speed) => set({ clock: withSpeed(get().clock, speed, Date.now()) }),

        /** Rozlicza etapy, które minęły (także gdy karta była zamknięta), i pilnuje terminów. */
        settle: (now) => {
          const { vehicles, orders } = get()
          let trailers = get().trailers
          const entries: LedgerEntry[] = []
          const added: GameEvent[] = []
          const notices: Notice[] = []
          const finished = new Map<string, Partial<Order>>()
          let changed = false

          let drivers = get().drivers
          const nextVehicles = vehicles.map((orig) => {
            let v = orig
            while (v.jobs.length > 0) {
              const job = v.jobs[0]
              let logged = v.loggedPhase
              const arrival = baseArrivalAt(job)
              while (logged + 1 < job.phases.length && job.phases[logged + 1].startAt <= now) {
                logged++
                const p = job.phases[logged]
                if (p.startAt === arrival && logged === job.phases.length - 1) {
                  // Powrót z odpoczynkiem: najpierw dojazd do bazy (zdarzenie i paliwo), potem odpoczynek.
                  added.push({ at: p.startAt, text: `${v.name}: w bazie` })
                  entries.push(...driveEntries(v, job, p.startAt))
                }
                added.push({ at: p.startAt, text: `${v.name}: ${p.label}` })
              }
              if (logged !== v.loggedPhase) v = { ...v, loggedPhase: logged }
              const end = jobEndsAt(job)
              if (now < end) break

              // Zadanie zakończone: pojazd staje na końcu trasy, zaczyna kolejne z kolejki.
              const rest = v.jobs.slice(1)
              drivers = drivers.map((d) => (d.vehicleId === v.id ? { ...d, hos: hosAt(d.hos, [job], end) } : d))
              if (arrival === null) entries.push(...driveEntries(v, job, end))
              if (job.kind === 'order' && job.orderId) {
                const order = orders.find((o) => o.id === job.orderId)
                const late = order ? planLateness(order, job) : { load: false, delivery: false }
                const penalty = order ? jobLatePenalty(order, job) : 0
                if (order) {
                  entries.push({ at: end, amount: order.price, kind: 'income', text: `Zapłata za #${order.no} (${order.from.name} → ${order.to.name})` })
                  if (penalty) entries.push({ at: end, amount: -penalty, kind: 'penalty', text: `Spóźniony rozładunek #${order.no}` })
                }
                finished.set(job.orderId, {
                  status: 'done',
                  doneAt: end,
                  lateLoad: late.load,
                  lateDelivery: late.delivery,
                  paid: order?.price,
                  penaltyZl: penalty || undefined,
                })
                const tail = rest.length ? `, jedzie do kolejnego zadania` : `, czeka (okolice: ${job.endPlaceName})`
                const text = `${v.name}: zlecenie #${order?.no} dostarczone${late.delivery ? ' po terminie' : ''}${tail}`
                added.push({ at: end, important: true, warn: late.delivery, text })
                if (!rest.length) notices.push(notify(text, 'ok', { kind: 'vehicle', id: v.id }))
              } else if (job.kind === 'return') {
                added.push({ at: end, text: `${v.name}: ${arrival === null ? 'w bazie' : 'koniec odpoczynku w bazie'}` })
              }
              const spot = { pos: phaseEndPos(job.phases[job.phases.length - 1]), atBase: jobEndsAtBase(job), locName: job.endPlaceName }
              v = { ...v, jobs: rest, loggedPhase: -1, ...spot }
              if (job.kind === 'trailer' && job.trailerId) {
                // Dojechał do naczepy: podpina ją, a dotychczasową zostawia w tym miejscu.
                const old = trailers.find((t) => t.id === v.trailerId)
                const next = trailers.find((t) => t.id === job.trailerId)
                const swapped = swapTrailer([v], trailers, v.id, job.trailerId, spot)
                v = swapped.vehicles[0]
                trailers = swapped.trailers
                added.push({
                  at: end,
                  important: !rest.length,
                  text: `${v.name}: podpięto naczepę ${next?.name}${old ? `, zostawiono ${old.name}` : ''} (${spot.locName})`,
                })
              }
            }
            if (v !== orig) changed = true
            return v
          })

          // Ostrzeżenie, gdy minęło okno załadunku, a towar nie jest załadowany.
          let nextOrders = orders.map((o) => {
            const fin = finished.get(o.id)
            if (fin) {
              changed = true
              return { ...o, ...fin }
            }
            if ((o.status !== 'accepted' && o.status !== 'assigned') || o.lateNotified || now <= o.loadTo) return o
            const found = findJob(o, nextVehicles)
            if (found && isLoaded(found.job, now)) return o
            changed = true
            const text = `Zlecenie #${o.no} (${o.from.name} → ${o.to.name}): minęło okno załadunku, jest spóźnione`
            added.push({ at: o.loadTo, warn: true, text })
            notices.push(notify(text, 'warn', { kind: 'order', id: o.id }))
            return { ...o, lateNotified: true }
          })

          // Dostawy: kupione pojazdy i naczepy, które dojechały do bazy.
          let deliveries = get().deliveries
          const arrived = deliveries.filter((d) => d.readyAt <= now)
          if (arrived.length) {
            changed = true
            deliveries = deliveries.filter((d) => d.readyAt > now)
            for (const d of arrived) {
              const text = `Dostarczono do bazy: ${unitLabel(d)}`
              added.push({ at: d.readyAt, important: true, text })
              notices.push(notify(text, 'ok', d.kind === 'vehicle' ? { kind: 'vehicle', id: d.unit.id } : { kind: 'trailer', id: d.unit.id }))
            }
          }
          let fleetVehicles = [...nextVehicles, ...arrived.flatMap((d) => (d.kind === 'vehicle' ? [d.unit] : []))]
          trailers = [...trailers, ...arrived.flatMap((d) => (d.kind === 'trailer' ? [d.unit] : []))]

          // Koszty floty o północy: ubezpieczenie i raty leasingu (także za pojazdy w dostawie).
          const units: Unit[] = [...fleetUnits(fleetVehicles, trailers), ...deliveries]
          const fixed = fleetCharges(units, get().fixedPaidUntil, now)
          for (const c of fixed.charges) {
            if (c.insurance) entries.push({ at: c.at, amount: -c.insurance, kind: 'fixed', text: 'Ubezpieczenie floty (OC, AC)' })
            if (c.lease) entries.push({ at: c.at, amount: -c.lease, kind: 'lease', text: 'Raty leasingowe floty' })
          }
          let feeFrom = get().fixedPaidUntil
          for (const c of fixed.charges) {
            const fee = Math.round(marketFee(get().marketSince, feeFrom, c.at))
            if (fee) entries.push({ at: c.at, amount: -fee, kind: 'fixed', text: 'Abonament giełdy' })
            feeFrom = c.at
          }

          // Koniec leasingu: wykup (po naliczeniu rat do końca umowy), pojazd staje się własny.
          const endLease = <T extends Vehicle | Trailer>(u: T): T => {
            const l = u.finance.lease
            if (!l || l.endsAt > fixed.paidUntil) return u
            changed = true
            entries.push({ at: l.endsAt, amount: -l.buyout, kind: 'fleet', text: `Wykup z leasingu: ${u.name} (${u.plate})` })
            added.push({ at: l.endsAt, important: true, text: `${u.name}: koniec leasingu, wykupiony za ${l.buyout} zł` })
            return { ...u, finance: { ...u.finance, lease: null } }
          }
          fleetVehicles = fleetVehicles.map(endLease)
          trailers = trailers.map(endLease)

          // Kierowcy o północy: pensje (od zatrudnienia proporcjonalnie) i diety za noc poza bazą.
          // Gdzie był pojazd o północy, wynika z jego kolejki sprzed rozliczenia (`vehicles`).
          const wages = new Map<number, { amount: number; n: number }>()
          const driversBefore = drivers
          drivers = drivers.map((d) => {
            const w = fixedCharges(d.paidUntil, now, d.wageDay)
            for (const c of w.charges) {
              const cur = wages.get(c.at) ?? { amount: 0, n: 0 }
              wages.set(c.at, { amount: cur.amount + c.amount, n: cur.n + 1 })
            }
            return w.paidUntil === d.paidUntil ? d : { ...d, paidUntil: w.paidUntil }
          })
          if (drivers.some((d, i) => d !== driversBefore[i])) changed = true
          // Dyspozytor o północy (jak kierowcy).
          let dispatcher = get().dispatcher
          if (dispatcher) {
            const w = fixedCharges(dispatcher.paidUntil, now, dispatcher.wageDay)
            for (const c of w.charges) entries.push({ at: c.at, amount: -c.amount, kind: 'staff', text: `Pensja dyspozytora (${dispatcherTier(dispatcher.level).name})` })
            if (w.paidUntil !== dispatcher.paidUntil) {
              dispatcher = { ...dispatcher, paidUntil: w.paidUntil }
              changed = true
            }
          }
          for (const [at, w] of wages) entries.push({ at, amount: -w.amount, kind: 'staff', text: `Pensje kierowców (${w.n})` })
          for (const c of fixed.charges) {
            const away = drivers.filter((d) => {
              const v = vehicles.find((x) => x.id === d.vehicleId)
              return v && !atBaseAt(v, c.at)
            })
            if (away.length) {
              entries.push({
                at: c.at,
                amount: -Math.round(away.length * NIGHT_AWAY * 100) / 100,
                kind: 'staff',
                text: `Diety i noclegi poza bazą: ${away.map((d) => d.name).join(', ')}`,
              })
            }
          }
          if (entries.length || fixed.paidUntil !== get().fixedPaidUntil) changed = true

          if (!changed) return
          const closed = nextOrders.filter((o) => o.status === 'done' || o.status === 'cancelled')
          if (closed.length > KEEP_CLOSED_ORDERS) {
            const drop = new Set(
              closed
                .sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0))
                .slice(0, closed.length - KEEP_CLOSED_ORDERS)
                .map((o) => o.id),
            )
            nextOrders = nextOrders.filter((o) => !drop.has(o.id))
          }
          const money = booked(entries)
          // Bank: nowy poziom, gdy historia firmy spełnia wymagania (sprawdzamy po rozliczeniu).
          // Z mapy zakończonych, nie z `nextOrders`: te są już przycięte do ostatnich zamkniętych.
          const daily = addDelivered(money.daily, orders.flatMap((o) => (finished.get(o.id)?.status === 'done' ? [{ ...o, ...finished.get(o.id) }] : [])))
          const { level } = companyOf({ ...get(), daily, balance: money.balance }, now)
          const bankReached = Math.max(level, get().bankReached) as BankLevel
          if (bankReached > get().bankReached) {
            const t = bankTier(bankReached)
            const text = `Bank: poziom ${bankReached} („${t.name}”), leasing także na ${LEASE_CLASS_NAMES[t.classes[t.classes.length - 1]]}`
            added.push({ at: now, important: true, text })
            notices.push(notify(text, 'ok', null))
          }
          // Dyspozytor: powiadomienie, gdy firma odblokuje wyższy poziom niż zatrudniony.
          {
            const before = companyOf(get(), now)
            const after = companyOf({ ...get(), daily, balance: money.balance, bankReached }, now)
            const was = new Set(availableLevels(before.stats.delivered, before.level))
            const hired = get().dispatcher?.level ?? 0
            for (const l of availableLevels(after.stats.delivered, after.level)) {
              if (was.has(l) || l <= hired) continue
              const t = dispatcherTier(l)
              const text = `Dyspozytor: możesz zatrudnić „${t.name}” (kolejka pojazdu: ${fmtSlots(t.slots)}), Flota → Kierowcy`
              added.push({ at: now, important: true, text })
              notices.push(notify(text, 'ok', null))
            }
          }
          if (get().marketSince === null && marketReady({ ...get(), daily, balance: money.balance }, now) && !marketReady(get(), now)) {
            const text = 'Giełda: firma spełnia wymagania, możesz wykupić abonament (zakładka Giełda)'
            added.push({ at: now, important: true, text })
            notices.push(notify(text, 'ok', null))
          }
          // Rozruch: koniec po 2 dostarczonych zleceniach na pojazd (tylko raz, na start gry).
          const starterEndsAt =
            get().starterEndsAt ?? (starterOver(companyStats(daily, get().foundedAt, now, money.balance).delivered, fleetVehicles.length) ? now : null)
          set({
            dispatcher,
            starterEndsAt,
            daily,
            bankReached,
            vehicles: fleetVehicles,
            trailers,
            deliveries,
            drivers,
            orders: nextOrders,
            events: pushEvents(get().events, ...added),
            balance: money.balance,
            ledger: money.ledger,
            fixedPaidUntil: fixed.paidUntil,
            notices: [...money.notices, ...notices].slice(-NOTICE_LIMIT),
          })
        },

        dismissNotice: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),
        clearNotices: () => set({ notices: [] }),

        newGame: (setup) => {
          routeCache.clear()
          const state = initialState(Date.now(), setup)
          // Bez giełdy zaczynamy od ogłoszeń.
          set({ ...state, drawerTab: state.marketSince === null ? 'ads' : 'market', drawerSize: 'mid' })
        },

        setSetupOpen: (open) => set({ setupOpen: open }),

        buyMarketAccess: () => {
          const now = nowInGame()
          if (get().marketSince !== null || !marketReady(get(), now)) return
          set({ marketSince: now })
          log({ at: now, text: 'Wykupiono abonament giełdy' })
        },

        setDispatcher: (level) => {
          const now = nowInGame()
          get().settle(now)
          const cur = get().dispatcher
          if ((cur?.level ?? null) === level) return
          if (level !== null) {
            const tier = dispatcherTier(level)
            const { stats, level: bank } = companyOf(get(), now)
            if (dispatcherMissing(tier, stats.delivered, bank).length) return
          }
          // Pensja za rozpoczętą dobę do zmiany (jak przy zwolnieniu kierowcy); nowy poziom liczy się od teraz.
          const owed = cur ? Math.round((cur.wageDay * Math.max(0, now - cur.paidUntil)) / DAY) : 0
          if (owed > 0) book({ at: now, amount: -owed, kind: 'staff', text: `Pensja dyspozytora do zmiany (${dispatcherTier(cur!.level).name})` })
          set({ dispatcher: level === null ? null : startDispatcher(level, now) })
          log({
            at: now,
            text:
              level === null
                ? 'Zwolniono dyspozytora: jedno zlecenie w kolejce pojazdu'
                : `${cur ? 'Dyspozytor' : 'Zatrudniono dyspozytora'}: ${dispatcherTier(level).name}, kolejka pojazdu: ${fmtSlots(dispatcherTier(level).slots)}`,
          })
        },
      }
    },
    {
      // v7: marki, rejestracje, leasing i sklep — starsze zapisy są pomijane.
      name: 'transport-save-v7',
      // v1: wybór bazy i scenariusza. Zapisy sprzed tego są już rozpoczętymi grami, więc okna wyboru nie pokazujemy.
      // v2: sumy dzienne do wykresów, odtworzone z księgi operacji.
      // v3: rozwój firmy (założenie, poziom banku, abonament giełdy). Starsze gry mają giełdę od założenia.
      // v4: kierowcy busów bez tachografu (luźniejszy czas pracy).
      // v6: rozruch firmy (krótkie ogłoszenia lokalne na start); trwające gry go nie dostają.
      // v7: dyspozytor (limit zleceń w kolejce pojazdu); trwające gry dostają pełny dział planowania bez pensji.
      version: 7,
      migrate: (old, version) => {
        let s = old as Partial<GameState>
        if (version < 1) s = { ...s, started: true, scenario: 'test' }
        if (version < 2) s = { ...s, daily: addDelivered(addToDaily({}, s.ledger ?? []), (s.orders ?? []).filter((o) => o.status === 'done')) }
        if (version < 3) {
          const since = [...(s.vehicles ?? []), ...(s.trailers ?? [])].map((u) => u.finance.since)
          const foundedAt = Math.min(s.fixedPaidUntil ?? Date.now(), ...since)
          s = { ...s, foundedAt, bankReached: 1, marketSince: foundedAt }
        }
        if (version < 4) {
          const vehicles = s.vehicles ?? []
          s = {
            ...s,
            drivers: (s.drivers ?? []).map((d) => {
              const v = vehicles.find((x) => x.id === d.vehicleId)
              return v ? { ...d, hos: withTacho(d.hos, hasTacho(v)) } : d
            }),
          }
        }
        // Kierowcy busów dostali wolne raz w tygodniu (35 h): termin liczymy od teraz, a nie od zatrudnienia,
        // żeby po wczytaniu nikt nie musiał od razu stanąć na 35 h.
        if (version < 5) {
          const now = s.clock ? gameTime(s.clock, Date.now()) : Date.now()
          s = { ...s, drivers: (s.drivers ?? []).map((d) => (d.hos.noTacho ? { ...d, hos: { ...d.hos, weeklyRestEnd: Math.max(d.hos.weeklyRestEnd, now) } } : d)) }
        }
        if (version < 6) s = { ...s, starterEndsAt: s.foundedAt ?? 0 }
        if (version < 7) {
          const now = s.clock ? gameTime(s.clock, Date.now()) : Date.now()
          s = { ...s, dispatcher: { level: 4, wageDay: 0, since: now, paidUntil: now } }
        }
        return s as GameState
      },
      partialize: (s) => ({
        clock: s.clock,
        base: s.base,
        seed: s.seed,
        vehicles: s.vehicles,
        trailers: s.trailers,
        drivers: s.drivers,
        hiredCandidates: s.hiredCandidates,
        orders: s.orders,
        events: s.events,
        balance: s.balance,
        ledger: s.ledger,
        daily: s.daily,
        fixedPaidUntil: s.fixedPaidUntil,
        platePrefix: s.platePrefix,
        scenario: s.scenario,
        started: s.started,
        deliveries: s.deliveries,
        departOnTime: s.departOnTime,
        basket: s.basket,
        basketVehicleId: s.basketVehicleId,
        foundedAt: s.foundedAt,
        bankReached: s.bankReached,
        marketSince: s.marketSince,
        starterEndsAt: s.starterEndsAt,
        dispatcher: s.dispatcher,
      }),
    },
  ),
)

/** Aktualny czas gry, odświeżany co `intervalMs`. */
export function useGameNow(intervalMs = 1000): number {
  const clock = useGame((s) => s.clock)
  const [real, setReal] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setReal(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return gameTime(clock, Math.max(real, clock.realAnchor))
}
