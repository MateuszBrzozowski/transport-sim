import { type ReactNode, useLayoutEffect, useMemo, useRef } from 'react'
import { type Lateness, STAGE_NAMES, type Stage } from '../sim/contract'
import { nearestTown } from '../data/places'
import { type RushClass, type StarterVehicle, activeAds } from '../sim/ads'
import { queueEnd } from '../sim/job'
import { activeOffers } from '../sim/market'
import type { Offer, Order, Trailer, Vehicle } from '../sim/types'
import { BODY_NAMES, type Capacity, VEHICLE_MODELS, capacityOf, cannotCarry, reservedTrailers, trailerModel, vehicleModel } from '../sim/vehicles'
import { useGame, useGameNow } from '../store/game'
import { fmtTons } from './format'

export const bodiesText = (o: Pick<Offer, 'bodies'>) => o.bodies.map((b) => BODY_NAMES[b]).join(' / ')

/** Np. „Mrożonki, 12,4 t, 18 pal.”. */
export const cargoText = (o: Offer) => `${o.cargo}, ${fmtTons(o.weightKg)}${o.pallets ? `, ${o.pallets} pal.` : ''}`

export function capText(v: Vehicle, t: Trailer | null): string {
  const cap = capacityOf(v, t)
  if (!cap) return 'bez naczepy'
  return `${BODY_NAMES[cap.body]}, ${fmtTons(cap.capacityKg)}${cap.pallets ? `, ${cap.pallets} pal.` : ''}`
}

/** Model pojazdu, a dla ciągnika także podpięta naczepa. */
export function unitText(v: Vehicle, trailers: Trailer[]): string {
  const t = trailers.find((x) => x.id === v.trailerId)
  return t ? `${vehicleModel(v).name} + ${t.name} (${trailerModel(t).name})` : vehicleModel(v).name
}

/** Np. „plandeka, 24 t, 33 pal.”. */
export function trailerCapText(t: Trailer): string {
  const cap = trailerModel(t).capacity
  return `${BODY_NAMES[cap.body]}, ${fmtTons(cap.capacityKg)}${cap.pallets ? `, ${cap.pallets} pal.` : ''}`
}

/** Gdzie jest naczepa i co się z nią dzieje. */
export function trailerStatus(t: Trailer, vehicles: Vehicle[]): { text: string; tone: 'base' | 'free' | 'drive' } {
  const owner = vehicles.find((v) => v.id === t.vehicleId)
  if (owner) return { text: `podpięta do ${owner.name}${owner.jobs.length ? ' (w trasie)' : ''}`, tone: owner.jobs.length ? 'drive' : 'base' }
  const fetcher = vehicles.find((v) => v.id === reservedTrailers(vehicles).get(t.id))
  const where = t.atBase ? 'w bazie' : `okolice: ${t.locName}`
  if (fetcher) return { text: `${where}, jedzie po nią ${fetcher.name}`, tone: 'drive' }
  return { text: `wolna, ${where}`, tone: 'free' }
}

/** Ładowności całej floty (z każdą naczepą), do filtra „pasuje do mojej floty”. */
export function fleetCapacities(vehicles: Vehicle[], trailers: Trailer[]): Capacity[] {
  const caps: Capacity[] = []
  for (const v of vehicles) {
    const c = VEHICLE_MODELS[v.model].capacity
    if (c) caps.push(c)
  }
  if (vehicles.some((v) => vehicleModel(v).cls === 'tractor')) caps.push(...trailers.map((t) => trailerModel(t).capacity))
  return caps
}

export const fitsFleet = (o: Offer, caps: Capacity[]) => caps.some((c) => cannotCarry(c, o) === null)

/** Klasa pojazdu dla pilnych ogłoszeń (ciągnik: losowo). */
const rushClass = (v: Vehicle): RushClass => {
  const cls = vehicleModel(v).cls
  return cls === 'van' || cls === 'rigid' ? cls : 'any'
}

/**
 * Ogłoszenia widoczne teraz (bez wziętych przez gracza): cały kraj oraz okolice bazy i pojazdów
 * (gdzie stoją i gdzie skończą kolejkę), jak na lokalnych portalach; do tego pilne, po strumieniu na pojazd.
 */
export function useAds(): { offers: Offer[]; now: number } {
  const now = useGameNow(2000)
  const seed = useGame((s) => s.seed)
  const orders = useGame((s) => s.orders)
  const base = useGame((s) => s.base)
  const vehicles = useGame((s) => s.vehicles)
  const baseTown = nearestTown(base.pos).id
  const towns = vehicles.flatMap((v) => [nearestTown(v.pos).id, nearestTown(queueEnd(v, now).pos).id])
  const focusKey = [...new Set(towns)].sort().join(',')
  // Pilne: każdy pojazd tam, gdzie będzie wolny (koniec kolejki), z klasą; posortowane, żeby kolejność floty nie zmieniała strumieni.
  const rushKey = vehicles
    .map((v) => `${nearestTown(queueEnd(v, now).pos).id}:${rushClass(v)}`)
    .sort()
    .join(',')
  // Rozruch: pojazdy z chwilą zakupu (klucz tekstowy, żeby memo nie liczyło od nowa przy każdej zmianie floty).
  const starterUntil = useGame((s) => s.starterEndsAt)
  const starterKey = vehicles.map((v) => `${v.id}:${rushClass(v)}:${v.finance.since}`).join(',')
  const offers = useMemo(
    () =>
      activeAds(seed, now, new Set(orders.map((o) => o.id)), {
        base: baseTown,
        vehicles: focusKey ? focusKey.split(',') : [],
        rush: rushKey ? rushKey.split(',').map((e) => ({ town: e.split(':')[0], cls: e.split(':')[1] as RushClass })) : [],
        starter: {
          until: starterUntil,
          vehicles: starterKey
            ? starterKey.split(',').map((e): StarterVehicle => {
                const [id, cls, since] = e.split(':')
                return { id, cls: cls as RushClass, since: Number(since) }
              })
            : [],
        },
      }),
    [seed, now, orders, baseTown, focusKey, rushKey, starterKey, starterUntil],
  )
  return { offers, now }
}

/** Oferty na giełdzie teraz (bez wziętych przez gracza). Odświeżane co 2 s. */
export function useMarket(): { offers: Offer[]; now: number } {
  const now = useGameNow(2000)
  const seed = useGame((s) => s.seed)
  const orders = useGame((s) => s.orders)
  const offers = useMemo(() => activeOffers(seed, now, new Set(orders.map((o) => o.id))), [seed, now, orders])
  return { offers, now }
}

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`badge stage-${stage}`}>{STAGE_NAMES[stage]}</span>
}

export function LateBadges({ late, order }: { late: Lateness; order: Order }) {
  return (
    <>
      {late.load && <span className="badge warn">spóźnione: załadunek</span>}
      {late.delivery && <span className="badge warn">spóźnione: rozładunek</span>}
      {order.penalty && <span className="badge warn">kara za rezygnację</span>}
    </>
  )
}

/**
 * Pasek filtrów przyklejony nad tabelą. Gdy zawija się do kilku wierszy, nagłówek tabeli
 * musi przykleić się niżej: wysokość paska trafia do zmiennej CSS `--filters-h`.
 */
export function Filters({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const update = () => el.parentElement?.style.setProperty('--filters-h', `${el.offsetHeight}px`)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="filters">
      {children}
    </div>
  )
}

