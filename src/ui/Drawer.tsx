import { useState } from 'react'
import { findTown, normalizeName } from '../data/places'
import { cancelTerms, lateness, orderStage } from '../sim/contract'
import { haversineM } from '../sim/geo'
import { queueEnd, vehicleView } from '../sim/job'
import { REACH_NAMES } from '../sim/market'
import type { Body, Capacity } from '../sim/vehicles'
import { BODY_NAMES, trailerModel, vehicleModel } from '../sim/vehicles'
import type { LngLat, Offer, Order, Reach, Trailer, Vehicle } from '../sim/types'
import { useGame, useGameNow } from '../store/game'
import { DataTable, type Column } from './DataTable'
import { LateBadges, StageBadge, bodiesText, capText, fitsFleet, fleetCapacities, trailerCapText, trailerStatus, useMarket } from './common'
import { fmtDuration, fmtTons, fmtWhen, fmtWindow } from './format'

type Tab = 'market' | 'orders' | 'fleet'
type Size = 'min' | 'mid' | 'max'

/** Dolny panel na mapie: giełda, moje zlecenia, flota. */
export function Drawer() {
  const [tab, setTab] = useState<Tab>('market')
  const [size, setSize] = useState<Size>('mid')
  const { offers, now } = useMarket()
  const orders = useGame((s) => s.orders)
  const open = orders.filter((o) => o.status === 'accepted' || o.status === 'assigned').length

  const pick = (t: Tab) => {
    setTab(t)
    if (size === 'min') setSize('mid')
  }

  return (
    <section className={`drawer drawer-${size}`}>
      <div className="drawer-bar">
        <div className="tabs">
          <button className={tab === 'market' ? 'active' : ''} onClick={() => pick('market')}>
            Giełda <span className="count">{offers.length}</span>
          </button>
          <button className={tab === 'orders' ? 'active' : ''} onClick={() => pick('orders')}>
            Moje zlecenia <span className="count">{open}</span>
          </button>
          <button className={tab === 'fleet' ? 'active' : ''} onClick={() => pick('fleet')}>
            Flota
          </button>
        </div>
        <div className="sizes">
          {(['min', 'mid', 'max'] as Size[]).map((s) => (
            <button key={s} className={size === s ? 'active' : ''} onClick={() => setSize(s)} title={SIZE_TITLES[s]}>
              {SIZE_ICONS[s]}
            </button>
          ))}
        </div>
      </div>
      {size !== 'min' && (
        <div className="drawer-body">
          {tab === 'market' && <MarketTab offers={offers} now={now} />}
          {tab === 'orders' && <OrdersTab now={now} />}
          {tab === 'fleet' && <FleetTab />}
        </div>
      )}
    </section>
  )
}

const SIZE_ICONS: Record<Size, string> = { min: '▁', mid: '▄', max: '█' }
const SIZE_TITLES: Record<Size, string> = { min: 'Zwiń', mid: 'Połowa', max: 'Pełny ekran' }

const km = (a: LngLat, b: LngLat) => Math.round(haversineM(a, b) / 1000)
const MAX_ROWS = 200
const NEAR_KM = 100
const MAX_NEAR_ROWS = 100

function MarketTab({ offers, now }: { offers: Offer[]; now: number }) {
  const base = useGame((s) => s.base)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectOffer)
  const [body, setBody] = useState<'' | 'fleet' | Body>('')
  const [reach, setReach] = useState<'' | Reach>('')
  const [maxKm, setMaxKm] = useState('')
  const [distFrom, setDistFrom] = useState<'base' | 'fleet'>('base')
  const [text, setText] = useState('')

  // Odległość A od bazy albo od najbliższego pojazdu (tam, gdzie skończy swoje zadania).
  const points: LngLat[] = distFrom === 'base' ? [base.pos] : vehicles.map((v) => queueEnd(v, now).pos)
  const distA = (o: Offer) => Math.min(...points.map((p) => km(p, o.from.pos)))

  const caps: Capacity[] = fleetCapacities(vehicles, trailers)
  const filtered = offers.filter(
    (o) =>
      (body === '' || (body === 'fleet' ? fitsFleet(o, caps) : o.bodies.includes(body))) &&
      (reach === '' || o.reach === reach) &&
      (maxKm === '' || distA(o) <= Number(maxKm)),
  )

  // Wyszukiwanie miasta: najpierw zlecenia z tym miastem, pod belką najbliższe okolice.
  const q = normalizeName(text)
  const town = findTown(text)
  const matches = (o: Offer) => normalizeName(o.from.name).includes(q) || normalizeName(o.to.name).includes(q)
  const rows = q ? filtered.filter(matches) : filtered
  const nearDist = (o: Offer) => (town ? Math.min(km(town.pos, o.from.pos), km(town.pos, o.to.pos)) : Infinity)
  const near = town
    ? filtered
        .filter((o) => !matches(o) && nearDist(o) <= NEAR_KM)
        .sort((a, b) => nearDist(a) - nearDist(b))
        .slice(0, MAX_NEAR_ROWS)
    : []

  const columns: Column<Offer>[] = [
    { key: 'no', label: 'Nr', render: (o) => `#${o.no}`, sort: (o) => o.no },
    {
      key: 'from',
      label: 'Załadunek',
      render: (o) => (
        <>
          <strong>{o.from.name}</strong>
          <div className="sub">{fmtWindow(o.loadFrom, o.loadTo, now)}</div>
        </>
      ),
      sort: (o) => o.loadFrom,
      title: 'Sortuje po początku okna załadunku',
    },
    {
      key: 'to',
      label: 'Rozładunek',
      render: (o) => (
        <>
          <strong>{o.to.name}</strong>
          <div className="sub">do {fmtWhen(o.deliverBy, now)}</div>
        </>
      ),
      sort: (o) => o.to.name,
    },
    { key: 'km', label: 'km', render: (o) => `≈ ${o.estKm}`, sort: (o) => o.estKm, align: 'right', title: 'Szacunkowo, po drogach' },
    { key: 'reach', label: 'Zasięg', render: (o) => REACH_NAMES[o.reach], sort: (o) => ['local', 'regional', 'national'].indexOf(o.reach) },
    { key: 'cargo', label: 'Towar', render: (o) => o.cargo, sort: (o) => o.cargo },
    { key: 'kg', label: 'Masa', render: (o) => fmtTons(o.weightKg), sort: (o) => o.weightKg, align: 'right' },
    { key: 'pal', label: 'Palety', render: (o) => o.pallets || '–', sort: (o) => o.pallets, align: 'right' },
    { key: 'body', label: 'Zabudowa', render: bodiesText, sort: bodiesText },
    {
      key: 'dist',
      label: distFrom === 'base' ? 'A od bazy' : 'A od pojazdu',
      render: (o) => `${distA(o)} km`,
      sort: distA,
      align: 'right',
      title: 'W linii prostej',
    },
    ...(town
      ? [
          {
            key: 'town',
            label: `Od: ${town.name}`,
            render: (o: Offer) => (
              <span className="nowrap">
                A {km(town.pos, o.from.pos)} · B {km(town.pos, o.to.pos)} km
              </span>
            ),
            sort: nearDist,
            align: 'right' as const,
            title: 'Odległość punktów A i B od wyszukanej miejscowości, w linii prostej',
          },
        ]
      : []),
    {
      key: 'exp',
      label: 'Zniknie za',
      render: (o) => <span className={o.expiresAt - now < 15 * 60_000 ? 'error' : ''}>{fmtDuration((o.expiresAt - now) / 1000)}</span>,
      sort: (o) => o.expiresAt,
      align: 'right',
    },
  ]

  return (
    <>
      <div className="filters">
        <input type="search" placeholder="Miasto A lub B…" value={text} onChange={(e) => setText(e.target.value)} />
        <select value={body} onChange={(e) => setBody(e.target.value as typeof body)}>
          <option value="">Każda zabudowa</option>
          <option value="fleet">Pasuje do mojej floty</option>
          {(Object.keys(BODY_NAMES) as Body[]).map((b) => (
            <option key={b} value={b}>
              {BODY_NAMES[b]}
            </option>
          ))}
        </select>
        <select value={reach} onChange={(e) => setReach(e.target.value as typeof reach)}>
          <option value="">Każdy zasięg</option>
          {(Object.keys(REACH_NAMES) as Reach[]).map((r) => (
            <option key={r} value={r}>
              {REACH_NAMES[r]}
            </option>
          ))}
        </select>
        <label>
          A do <input type="number" min={0} step={10} value={maxKm} onChange={(e) => setMaxKm(e.target.value)} placeholder="∞" /> km od{' '}
          <select value={distFrom} onChange={(e) => setDistFrom(e.target.value as typeof distFrom)}>
            <option value="base">bazy</option>
            <option value="fleet">najbliższego pojazdu</option>
          </select>
        </label>
        <span className="muted">
          {rows.length} z {offers.length}
        </span>
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(o) => o.id}
        selectedKey={selection?.kind === 'offer' ? selection.id : null}
        onRowClick={(o) => select(o.id)}
        initialSort={{ key: 'from', dir: 1 }}
        empty={q ? `Brak ofert z miejscowością „${text.trim()}”.` : 'Brak ofert spełniających filtry.'}
        limit={MAX_ROWS}
        tail={
          town
            ? {
                label: near.length
                  ? `W pobliżu: ${town.name} (do ${NEAR_KM} km, od najbliższych), ${near.length} ofert`
                  : `W pobliżu: ${town.name}: brak ofert do ${NEAR_KM} km`,
                rows: near,
              }
            : null
        }
      />
    </>
  )
}

function OrdersTab({ now }: { now: number }) {
  const orders = useGame((s) => s.orders)
  const vehicles = useGame((s) => s.vehicles)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectOrder)
  const vehicleName = (o: Order) => vehicles.find((v) => v.id === o.vehicleId)?.name ?? '–'
  const isOpen = (o: Order) => o.status === 'accepted' || o.status === 'assigned'

  const columns: Column<Order>[] = [
    { key: 'no', label: 'Nr', render: (o) => `#${o.no}`, sort: (o) => o.no },
    {
      key: 'status',
      label: 'Status',
      render: (o) => (
        <>
          <StageBadge stage={orderStage(o, vehicles, now)} /> <LateBadges late={lateness(o, vehicles, now)} order={o} />
        </>
      ),
      sort: (o) => (isOpen(o) ? 0 : 1),
    },
    {
      key: 'from',
      label: 'Załadunek',
      render: (o) => (
        <>
          <strong>{o.from.name}</strong>
          <div className="sub">{fmtWindow(o.loadFrom, o.loadTo, now)}</div>
        </>
      ),
      sort: (o) => o.loadFrom,
    },
    {
      key: 'to',
      label: 'Rozładunek',
      render: (o) => (
        <>
          <strong>{o.to.name}</strong>
          <div className="sub">do {fmtWhen(o.deliverBy, now)}</div>
        </>
      ),
      sort: (o) => o.deliverBy,
    },
    { key: 'cargo', label: 'Towar', render: (o) => `${o.cargo}, ${fmtTons(o.weightKg)}`, sort: (o) => o.cargo },
    { key: 'body', label: 'Zabudowa', render: bodiesText },
    { key: 'vehicle', label: 'Pojazd', render: (o) => <span className="nowrap">{vehicleName(o)}</span>, sort: vehicleName },
    {
      key: 'cancel',
      label: 'Rezygnacja',
      render: (o) => {
        const t = cancelTerms(o, vehicles, now)
        if (!t.allowed) return <span className="muted">–</span>
        return t.free ? `bez kosztów do ${fmtWhen(o.freeCancelUntil, now)}` : <span className="error">z karą</span>
      },
    },
  ]

  // Otwarte na górze (wg załadunku), potem zamknięte od najnowszych.
  const rows = [
    ...orders.filter(isOpen).sort((a, b) => a.loadFrom - b.loadFrom),
    ...orders.filter((o) => !isOpen(o)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
  ]
  return (
    <DataTable
      rows={rows}
      columns={columns}
      rowKey={(o) => o.id}
      selectedKey={selection?.kind === 'order' ? selection.id : null}
      onRowClick={(o) => select(o.id)}
      rowClass={(o) => (isOpen(o) ? '' : 'closed')}
      empty="Nie masz jeszcze zleceń. Weź coś z giełdy."
    />
  )
}

function FleetTab() {
  const [sub, setSub] = useState<'vehicles' | 'trailers'>('vehicles')
  const trailers = useGame((s) => s.trailers)
  const vehicles = useGame((s) => s.vehicles)
  return (
    <>
      <div className="filters">
        <div className="tabs">
          <button className={sub === 'vehicles' ? 'active' : ''} onClick={() => setSub('vehicles')}>
            Pojazdy <span className="count">{vehicles.length}</span>
          </button>
          <button className={sub === 'trailers' ? 'active' : ''} onClick={() => setSub('trailers')}>
            Naczepy <span className="count">{trailers.length}</span>
          </button>
        </div>
      </div>
      {sub === 'vehicles' ? <VehiclesTable /> : <TrailersTable />}
    </>
  )
}

function VehiclesTable() {
  const now = useGameNow(1000)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectVehicle)
  const selectTrailer = useGame((s) => s.selectTrailer)
  const trailerOf = (v: Vehicle) => trailers.find((t) => t.id === v.trailerId) ?? null

  const columns: Column<Vehicle>[] = [
    { key: 'name', label: 'Pojazd', render: (v) => <strong>{v.name}</strong>, sort: (v) => v.name },
    { key: 'model', label: 'Model', render: (v) => vehicleModel(v).name, sort: (v) => v.model },
    {
      key: 'trailer',
      label: 'Naczepa',
      render: (v) => {
        if (vehicleModel(v).cls !== 'tractor') return <span className="muted">–</span>
        const t = trailerOf(v)
        const next = queueEnd(v, now).trailerId
        const nextT = next !== v.trailerId ? trailers.find((x) => x.id === next) : null
        return (
          <>
            {t ? (
              <button
                className="link"
                onClick={(e) => {
                  e.stopPropagation()
                  selectTrailer(t.id)
                }}
              >
                {t.name}
              </button>
            ) : (
              <span className="muted">solo</span>
            )}
            {t && <span className="sub"> {trailerModel(t).name}</span>}
            {nextT && <div className="sub">jedzie po {nextT.name}</div>}
          </>
        )
      },
      sort: (v) => trailerOf(v)?.name ?? '',
    },
    { key: 'cap', label: 'Zabudowa i ładowność', render: (v) => capText(v, trailerOf(v)) },
    {
      key: 'status',
      label: 'Teraz',
      render: (v) => {
        const view = vehicleView(v, now)
        return <span className={`status status-${view.mode}`}>{view.label}</span>
      },
    },
    { key: 'queue', label: 'Zadań', render: (v) => v.jobs.length || '–', sort: (v) => v.jobs.length, align: 'right' },
    {
      key: 'free',
      label: 'Wolny',
      render: (v) => {
        const end = queueEnd(v, now)
        return v.jobs.length === 0 ? 'teraz' : `od ${fmtWhen(end.at, now)}, ${end.atBase ? 'w bazie' : `okolice: ${end.locName}`}`
      },
      sort: (v) => queueEnd(v, now).at,
    },
  ]
  return (
    <DataTable
      rows={vehicles}
      columns={columns}
      rowKey={(v) => v.id}
      selectedKey={selection?.kind === 'vehicle' ? selection.id : null}
      onRowClick={(v) => select(v.id)}
    />
  )
}

function TrailersTable() {
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectTrailer)

  const columns: Column<Trailer>[] = [
    { key: 'name', label: 'Naczepa', render: (t) => <strong>{t.name}</strong>, sort: (t) => t.name },
    { key: 'model', label: 'Typ', render: (t) => trailerModel(t).name, sort: (t) => t.model },
    { key: 'cap', label: 'Zabudowa i ładowność', render: (t) => trailerCapText(t) },
    {
      key: 'status',
      label: 'Gdzie / status',
      render: (t) => {
        const st = trailerStatus(t, vehicles)
        return <span className={`status status-${st.tone}`}>{st.text}</span>
      },
      sort: (t) => trailerStatus(t, vehicles).text,
    },
  ]
  return (
    <DataTable
      rows={trailers}
      columns={columns}
      rowKey={(t) => t.id}
      selectedKey={selection?.kind === 'trailer' ? selection.id : null}
      onRowClick={(t) => select(t.id)}
    />
  )
}
