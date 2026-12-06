import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { startingFleet } from '../data/fleet'
import { DEFAULT_BASE, nearestTown } from '../data/places'
import { fetchRoute } from '../routing/osrm'
import { type ClockState, gameTime, realtimeClock, withSpeed } from '../sim/clock'
import { acceptOffer, cancelTerms, findJob, planLateness } from '../sim/contract'
import { buildPhases, cutQueue, isLoaded, jobEndsAt, jobEndsAtBase, phaseEndPos, queueEnd } from '../sim/job'
import { isOnMarket, offerById } from '../sim/market'
import type { GameEvent, Job, LngLat, Offer, Order, Place, Route, Trailer, Vehicle } from '../sim/types'
import { capacityOf, cannotCarry, coupleTrailer, isIdleTractor, isTrailerFree, routeFor, samePlace, swapTrailer } from '../sim/vehicles'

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
  | { kind: 'vehicle'; id: string }
  | { kind: 'trailer'; id: string }
  | { kind: 'base' }
  | null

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
  /** Zlecenia wzięte przez gracza. */
  orders: Order[]
  events: GameEvent[]
  // Tylko w pamięci (stan interfejsu)
  selection: Selection
  plan: Plan | null
  notices: Notice[]

  selectOffer(id: string): void
  selectOrder(id: string): void
  selectVehicle(id: string): void
  selectTrailer(id: string): void
  selectBase(): void
  clearSelection(): void
  /** Bierze ofertę z giełdy: staje się zleceniem gracza. */
  takeOffer(id: string): void
  planVehicle(vehicleId: string): void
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
  /** Zdejmuje zadanie z kolejki pojazdu (i wszystkie po nim); zlecenia z nich wracają do „przyjęte”. */
  cancelJob(vehicleId: string, jobIndex: number): void
  setSpeed(speed: number): void
  settle(gameNow: number): void
  dismissNotice(id: number): void
  newGame(): void
}

let noticeSeq = 0

const MAX_EVENTS = 60
const KEEP_CLOSED_ORDERS = 30

/** Trasy A→B, żeby nie pytać serwera ponownie przy każdym kliknięciu. */
const routeCache = new Map<string, Route>()

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const placeName = (pos: LngLat) => nearestTown(pos).name

export const nowInGame = () => gameTime(useGame.getState().clock, Date.now())

/** Zlecenie z listy gracza albo oferta z giełdy o tym id. */
export function findOrderOrOffer(id: string): Order | Offer | null {
  const s = useGame.getState()
  return s.orders.find((o) => o.id === id) ?? offerById(s.seed, id)
}

function initialState(now: number) {
  const base = DEFAULT_BASE
  const { vehicles, trailers } = startingFleet(base)
  return {
    clock: realtimeClock(now),
    base,
    seed: Math.floor(Math.random() * 2 ** 31),
    vehicles,
    trailers,
    orders: [] as Order[],
    events: [] as GameEvent[],
    selection: null as Selection,
    plan: null as Plan | null,
    notices: [] as Notice[],
  }
}

export const useGame = create<GameState>()(
  persist(
    (set, get) => {
      const pushEvents = (events: GameEvent[], ...added: GameEvent[]) =>
        [...added.sort((a, b) => b.at - a.at), ...events].slice(0, MAX_EVENTS)
      const log = (event: GameEvent) => set({ events: pushEvents(get().events, event) })
      const notify = (text: string, tone: Notice['tone'], target: Selection): Notice => ({ id: ++noticeSeq, text, tone, target })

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
        if (isLoaded(found.job, now)) return false
        cutVehicleQueue(found.vehicle, found.jobIndex, now, order.id)
        return true
      }

      /** Tnie kolejkę pojazdu od `jobIndex`; zlecenia z wyciętych zadań wracają do „przyjęte”. */
      const cutVehicleQueue = (v: Vehicle, jobIndex: number, now: number, mainOrderId: string | null) => {
        const { vehicle, releasedOrderIds } = cutQueue(v, jobIndex, now, placeName)
        const released = new Set(releasedOrderIds)
        set({
          vehicles: get().vehicles.map((v) => (v.id === vehicle.id ? vehicle : v)),
          orders: get().orders.map((o) => (released.has(o.id) ? { ...o, status: 'accepted', vehicleId: null } : o)),
        })
        const others = get().orders.filter((o) => released.has(o.id) && o.id !== mainOrderId)
        if (others.length > 0) {
          log({ at: now, warn: true, text: `${vehicle.name}: zdjęto też dalsze zlecenia z kolejki (${others.map((o) => `#${o.no}`).join(', ')})` })
        }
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

        selectVehicle: (id) => set({ selection: { kind: 'vehicle', id }, plan: null }),

        selectTrailer: (id) => set({ selection: { kind: 'trailer', id }, plan: null }),

        selectBase: () => set({ selection: { kind: 'base' }, plan: null }),

        clearSelection: () => set({ selection: null, plan: null }),

        takeOffer: (id) => {
          const { seed, orders } = get()
          const now = nowInGame()
          const offer = offerById(seed, id)
          if (!offer || !isOnMarket(offer, now) || orders.some((o) => o.id === id)) return
          set({
            orders: [...orders, acceptOffer(offer, now)],
            selection: { kind: 'order', id },
          })
          log({ at: now, text: `Przyjęto zlecenie #${offer.no}: ${offer.from.name} → ${offer.to.name}, ${offer.cargo}` })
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

        confirmPlan: () => {
          const { plan, orders } = get()
          if (plan?.aToB.status !== 'ready' || plan.toA?.status !== 'ready') return
          const order = orders.find((o) => o.id === plan.orderId)
          const v = get().vehicles.find((x) => x.id === plan.vehicleId)
          if (!v || !order || order.status !== 'accepted') return
          const now = nowInGame()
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
          const job: Job = {
            kind: 'order',
            orderId: order.id,
            endPlaceName: b,
            phases: buildPhases(from.at, from.pos, [
              { kind: 'drive', label: `Dojazd do: ${a}`, route: routeFor(v, plan.toA.value) },
              { kind: 'wait', label: `Czeka na okno załadunku: ${a}`, until: order.loadFrom },
              { kind: 'load', label: `Załadunek: ${a}`, durationS: order.loadS },
              { kind: 'drive', label: `Transport do: ${b}`, route: routeFor(v, plan.aToB.value) },
              { kind: 'unload', label: `Rozładunek: ${b}`, durationS: order.unloadS },
            ]),
          }
          const late = planLateness(order, job)
          const queued = v.jobs.length > 0
          set({
            vehicles: get().vehicles.map((x) => (x.id === v.id ? { ...x, jobs: [...x.jobs, job] } : x)),
            orders: get().orders.map((o) => (o.id === order.id ? { ...o, status: 'assigned', vehicleId: v.id } : o)),
            selection: { kind: 'order', id: order.id },
            plan: null,
          })
          log({
            at: now,
            warn: late.load || late.delivery,
            text:
              `${v.name}: przydzielono zlecenie #${order.no} (${a} → ${b})${queued ? ', w kolejce' : ''}` +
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
            set({
              orders: get().orders.map((o) =>
                o.id === orderId ? { ...o, status: 'cancelled', vehicleId: null, penalty: true, doneAt: now } : o,
              ),
            })
            log({ at: now, warn: true, text: `Rezygnacja ze zlecenia #${order.no} po terminie: kara (naliczymy, gdy dojdą pieniądze)` })
          }
          if (get().selection?.kind === 'order' && terms.free) set({ selection: null, plan: null })
        },

        returnToBase: async (vehicleId) => {
          const v = get().vehicles.find((x) => x.id === vehicleId)
          if (!v) return
          const from = queueEnd(v, nowInGame())
          if (from.atBase) return
          const route = await fetchRoute(from.pos, get().base.pos)
          const current = get().vehicles.find((x) => x.id === vehicleId)!
          const now = nowInGame()
          const again = queueEnd(current, now)
          if (again.atBase || again.pos !== from.pos) return
          const job: Job = {
            kind: 'return',
            orderId: null,
            endPlaceName: get().base.name,
            phases: buildPhases(again.at, again.pos, [{ kind: 'drive', label: 'Powrót do bazy', route: routeFor(current, route) }]),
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
            phases: buildPhases(now, v.pos, [{ kind: 'drive', label: `Jazda po naczepę ${t.name}: ${place}`, route: routeFor(v, route) }]),
          }
          // Wpis „Jazda po naczepę…” doda dziennik etapów w `settle`.
          set({ vehicles: get().vehicles.map((x) => (x.id === vehicleId ? { ...x, jobs: [job] } : x)) })
        },

        cancelJob: (vehicleId, jobIndex) => {
          const v = get().vehicles.find((x) => x.id === vehicleId)
          const job = v?.jobs[jobIndex]
          if (!v || !job) return
          const now = nowInGame()
          if (job.kind === 'order' && isLoaded(job, now)) return
          cutVehicleQueue(v, jobIndex, now, null)
          log({ at: now, text: `${v.name}: odwołano zadanie (${job.phases[0].label})` })
        },

        setSpeed: (speed) => set({ clock: withSpeed(get().clock, speed, Date.now()) }),

        /** Rozlicza etapy, które minęły (także gdy karta była zamknięta), i pilnuje terminów. */
        settle: (now) => {
          const { vehicles, orders } = get()
          let trailers = get().trailers
          const added: GameEvent[] = []
          const notices: Notice[] = []
          const finished = new Map<string, Partial<Order>>()
          let changed = false

          const nextVehicles = vehicles.map((orig) => {
            let v = orig
            while (v.jobs.length > 0) {
              const job = v.jobs[0]
              let logged = v.loggedPhase
              while (logged + 1 < job.phases.length && job.phases[logged + 1].startAt <= now) {
                logged++
                added.push({ at: job.phases[logged].startAt, text: `${v.name}: ${job.phases[logged].label}` })
              }
              if (logged !== v.loggedPhase) v = { ...v, loggedPhase: logged }
              const end = jobEndsAt(job)
              if (now < end) break

              // Zadanie zakończone: pojazd staje na końcu trasy, zaczyna kolejne z kolejki.
              const rest = v.jobs.slice(1)
              if (job.kind === 'order' && job.orderId) {
                const order = orders.find((o) => o.id === job.orderId)
                const late = order ? planLateness(order, job) : { load: false, delivery: false }
                finished.set(job.orderId, { status: 'done', doneAt: end, lateLoad: late.load, lateDelivery: late.delivery })
                const tail = rest.length ? `, jedzie do kolejnego zadania` : `, czeka (okolice: ${job.endPlaceName})`
                const text = `${v.name}: zlecenie #${order?.no} dostarczone${late.delivery ? ' po terminie' : ''}${tail}`
                added.push({ at: end, important: true, warn: late.delivery, text })
                if (!rest.length) notices.push(notify(text, 'ok', { kind: 'vehicle', id: v.id }))
              } else if (job.kind === 'return') {
                added.push({ at: end, text: `${v.name}: w bazie` })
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
          set({
            vehicles: nextVehicles,
            trailers,
            orders: nextOrders,
            events: pushEvents(get().events, ...added),
            notices: [...get().notices, ...notices].slice(-5),
          })
        },

        dismissNotice: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),

        newGame: () => {
          routeCache.clear()
          set(initialState(Date.now()))
        },
      }
    },
    {
      // v4: giełda, zlecenia z terminami, kolejka zadań pojazdu — starsze zapisy są pomijane.
      name: 'transport-save-v4',
      partialize: (s) => ({
        clock: s.clock,
        base: s.base,
        seed: s.seed,
        vehicles: s.vehicles,
        trailers: s.trailers,
        orders: s.orders,
        events: s.events,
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
