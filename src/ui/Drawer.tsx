import { useState } from 'react'
import { findTown, nameMatches, normalizeName } from '../data/places'
import { cancelTerms, lateness, orderStage } from '../sim/contract'
import { haversineM } from '../sim/geo'
import { queueEnd, vehicleView } from '../sim/job'
import { REACH_NAMES } from '../sim/market'
import type { Body, Capacity } from '../sim/vehicles'
import { isFlatPrice } from '../sim/money'
import { BODY_NAMES, TRAILER_MODELS, VEHICLE_MODELS, trailerModel, vehicleModel } from '../sim/vehicles'
import type { LngLat, Offer, Order, Reach, Trailer, Vehicle } from '../sim/types'
import { type DrawerSize, type DrawerTab, unitMakeModel, useGame, useGameNow } from '../store/game'
import { DataTable, type Column } from './DataTable'
import { Filters, LateBadges, StageBadge, bodiesText, capText, fitsFleet, fleetCapacities, trailerCapText, trailerStatus, useMarket } from './common'
import { BasketTab, BasketToggle, TownLink } from './Basket'
import { DriversTab } from './Drivers'
import { FinanceTab } from './Finance'
import { Deliveries, ShopTab } from './Shop'
import { fmtDuration, fmtMoney, fmtRate, fmtTons, fmtWhen, fmtWindow, timeRange } from './format'

type Tab = DrawerTab
type Size = DrawerSize

/** Dolny panel na mapie: giełda, moje zlecenia, flota. */
export function Drawer() {
  const tab = useGame((s) => s.drawerTab)
  const size = useGame((s) => s.drawerSize)
  const setDrawer = useGame((s) => s.setDrawer)
  const setTab = (t: Tab) => setDrawer(t, size)
  const setSize = (s: Size) => setDrawer(null, s)
  /** Miejscowość, której załadunków szukamy po przejściu na giełdę z innej zakładki. */
  const [loadIn, setLoadIn] = useState<string | null>(null)
  const { offers, now } = useMarket()
  const orders = useGame((s) => s.orders)
  const open = orders.filter((o) => o.status === 'accepted' || o.status === 'assigned').length
  const basketCount = useGame((s) => s.basket.length)

  const pick = (t: Tab) => {
    setDrawer(t)
    setLoadIn(null)
  }
  const searchLoads = (town: string) => {
    setTab('market')
    setLoadIn(town)
  }

  return (
    <section className={`drawer drawer-${size}`}>
      <div className="drawer-bar">
        <div className="tabs">
          <button className={tab === 'market' ? 'active' : ''} onClick={() => pick('market')}>
            Giełda <span className="count">{offers.length}</span>
          </button>
          <button className={tab === 'basket' ? 'active' : ''} onClick={() => pick('basket')} title="Oferty odłożone do planowania dnia pojazdu">
            Koszyk <span className="count">{basketCount}</span>
          </button>
          <button className={tab === 'orders' ? 'active' : ''} onClick={() => pick('orders')}>
            Moje zlecenia <span className="count">{open}</span>
          </button>
          <button className={tab === 'fleet' ? 'active' : ''} onClick={() => pick('fleet')}>
            Flota
          </button>
          <button className={tab === 'shop' ? 'active' : ''} onClick={() => pick('shop')} title="Zakup pojazdów i naczep">
            Sklep
          </button>
          <button className={tab === 'finance' ? 'active' : ''} onClick={() => pick('finance')}>
            Finanse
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
          {tab === 'market' && <MarketTab key={loadIn ?? ''} offers={offers} now={now} loadIn={loadIn} />}
          {tab === 'basket' && <BasketTab now={now} onTown={searchLoads} />}
          {tab === 'orders' && <OrdersTab now={now} onTown={searchLoads} />}
          {tab === 'fleet' && <FleetTab />}
          {tab === 'shop' && <ShopTab />}
          {tab === 'finance' && <FinanceTab now={now} />}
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

/** Szybkie ustawienie filtrów pod typ pojazdu: zabudowa, masa i palety jak jego ładowność. */
interface SizePreset {
  label: string
  body: Body
  maxKg: number
  pallets: number
}
const SIZE_PRESETS: SizePreset[] = [
  ...Object.values(VEHICLE_MODELS).flatMap((m) => (m.capacity ? [{ label: m.name, body: m.capacity.body, maxKg: m.capacity.capacityKg, pallets: m.capacity.pallets }] : [])),
  ...Object.values(TRAILER_MODELS).map((m) => ({ label: `Ciągnik + ${m.name.toLowerCase()}`, body: m.capacity.body, maxKg: m.capacity.capacityKg, pallets: m.capacity.pallets })),
]
const presetText = (p: SizePreset) => `${p.label} (${BODY_NAMES[p.body]}, do ${fmtTons(p.maxKg)}${p.pallets ? `, ${p.pallets} pal.` : ''})`

function MarketTab({ offers, now, loadIn }: { offers: Offer[]; now: number; loadIn: string | null }) {
  const base = useGame((s) => s.base)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectOffer)
  const [body, setBody] = useState<'' | 'fleet' | Body>('')
  const [reach, setReach] = useState<'' | Reach>('')
  const [maxKm, setMaxKm] = useState('')
  /** Rozładunek (B) najwyżej tyle km od bazy: kursy, po których pojazd kończy blisko domu. */
  const [maxBKm, setMaxBKm] = useState('')
  const [distFrom, setDistFrom] = useState<'base' | 'fleet'>('base')
  const [text, setText] = useState(loadIn ?? '')
  /** Gdzie szukać wpisanej miejscowości: w załadunku, rozładunku albo w obu. */
  const [searchIn, setSearchIn] = useState<'ab' | 'a' | 'b'>(loadIn ? 'a' : 'ab')
  /** Druga miejscowość przy „Załadunek” (dokąd) albo „Rozładunek” (skąd), z promieniem w km ('' = sama nazwa). */
  const [otherText, setOtherText] = useState('')
  const [otherKm, setOtherKm] = useState('30')
  const [minT, setMinT] = useState('')
  const [maxT, setMaxT] = useState('')
  const [maxPal, setMaxPal] = useState('')
  /** Termin załadunku: dzień (od dziś) i godziny; '' = kiedykolwiek. */
  const [loadDay, setLoadDay] = useState<'' | '0' | '1' | '2'>('')
  const [loadFromH, setLoadFromH] = useState('')
  const [loadToH, setLoadToH] = useState('')
  /** Termin rozładunku: dzień (od dziś) i godziny; '' = kiedykolwiek. */
  const [unloadDay, setUnloadDay] = useState<'' | '0' | '1' | '2' | '3'>('')
  const [unloadFromH, setUnloadFromH] = useState('')
  const [unloadToH, setUnloadToH] = useState('')

  const applyPreset = (i: number) => {
    const p = SIZE_PRESETS[i]
    if (!p) return
    setBody(p.body)
    setMinT('')
    setMaxT(String(p.maxKg / 1000))
    setMaxPal(p.pallets ? String(p.pallets) : '')
  }
  const clearFilters = () => {
    setBody('')
    setReach('')
    setMaxKm('')
    setMaxBKm('')
    setText('')
    setSearchIn('ab')
    setOtherText('')
    setMinT('')
    setMaxT('')
    setMaxPal('')
    setLoadDay('')
    setLoadFromH('')
    setLoadToH('')
    setUnloadDay('')
    setUnloadFromH('')
    setUnloadToH('')
  }
  const tons = (v: string) => Number(v.replace(',', '.')) * 1000

  // Odległość A od bazy albo od najbliższego pojazdu (tam, gdzie skończy swoje zadania).
  const points: LngLat[] = distFrom === 'base' ? [base.pos] : vehicles.map((v) => queueEnd(v, now).pos)
  const distA = (o: Offer) => Math.min(...points.map((p) => km(p, o.from.pos)))
  const distB = (o: Offer) => km(base.pos, o.to.pos)

  // Przedział, w którym ma się dać załadować: okno załadunku musi na niego zachodzić.
  const loadRange = loadDay === '' ? null : timeRange(now, Number(loadDay), loadFromH, loadToH)
  // Rozładunek ma tylko termin („do …”): oferty, których termin wypada w podanym przedziale.
  const unloadRange = unloadDay === '' ? null : timeRange(now, Number(unloadDay), unloadFromH, unloadToH)

  // Druga strona kursu: przy szukaniu po załadunku zawężamy rozładunek (i odwrotnie), po nazwie albo w promieniu.
  const otherQ = searchIn === 'ab' ? '' : normalizeName(otherText)
  const otherTown = otherQ.length >= 2 ? findTown(otherText) : null
  const otherEnd = (o: Offer) => (searchIn === 'a' ? o.to : o.from)
  const otherOk = (o: Offer) =>
    otherQ.length < 2 ||
    nameMatches(otherEnd(o).name, otherQ) ||
    (otherKm !== '' && !!otherTown && km(otherTown.pos, otherEnd(o).pos) <= Number(otherKm))

  const caps: Capacity[] = fleetCapacities(vehicles, trailers)
  const filtered = offers.filter(
    (o) =>
      (body === '' || (body === 'fleet' ? fitsFleet(o, caps) : o.bodies.includes(body))) &&
      (reach === '' || o.reach === reach) &&
      (maxKm === '' || distA(o) <= Number(maxKm)) &&
      (maxBKm === '' || distB(o) <= Number(maxBKm)) &&
      (minT === '' || o.weightKg >= tons(minT)) &&
      (maxT === '' || o.weightKg <= tons(maxT)) &&
      (maxPal === '' || o.pallets <= Number(maxPal)) &&
      (!loadRange || (o.loadTo >= loadRange[0] && o.loadFrom < loadRange[1])) &&
      (!unloadRange || (o.deliverBy >= unloadRange[0] && o.deliverBy < unloadRange[1])) &&
      otherOk(o),
  )

  // Wyszukiwanie miasta: najpierw zlecenia z tym miastem, pod belką najbliższe okolice.
  const q = normalizeName(text)
  const town = findTown(text)
  const matches = (o: Offer) =>
    (searchIn !== 'b' && nameMatches(o.from.name, q)) || (searchIn !== 'a' && nameMatches(o.to.name, q))
  const rows = q ? filtered.filter(matches) : filtered
  const nearDist = (o: Offer) => {
    if (!town) return Infinity
    if (searchIn === 'a') return km(town.pos, o.from.pos)
    if (searchIn === 'b') return km(town.pos, o.to.pos)
    return Math.min(km(town.pos, o.from.pos), km(town.pos, o.to.pos))
  }
  const near = town
    ? filtered
        .filter((o) => !matches(o) && nearDist(o) <= NEAR_KM)
        .sort((a, b) => nearDist(a) - nearDist(b))
        .slice(0, MAX_NEAR_ROWS)
    : []

  // Kliknięcie miejscowości: szukamy ofert w niej i w okolicy. Z rozładunku (B) szukamy
  // od razu kolejnego załadunku tam, gdzie pojazd skończy kurs.
  const townLink = (name: string, end: 'a' | 'b') => (
    <button
      className="link town"
      title={end === 'b' ? `Szukaj kolejnego załadunku w okolicach: ${name}` : `Pokaż oferty z okolic: ${name}`}
      onClick={(e) => {
        e.stopPropagation()
        setText(name)
        if (end === 'b') setSearchIn('a')
      }}
    >
      {name}
    </button>
  )

  const columns: Column<Offer>[] = [
    { key: 'basket', label: '', render: (o) => <BasketToggle id={o.id} /> },
    { key: 'no', label: 'Nr', render: (o) => `#${o.no}`, sort: (o) => o.no },
    {
      key: 'from',
      label: 'Załadunek',
      render: (o) => (
        <>
          {townLink(o.from.name, 'a')}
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
          {townLink(o.to.name, 'b')}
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
    { key: 'price', label: 'Stawka', render: (o) => fmtMoney(o.price), sort: (o) => o.price, align: 'right' },
    {
      key: 'rate',
      label: 'zł/km',
      render: (o) => <span className="sub">{isFlatPrice(o) ? 'za kurs' : fmtRate(o.price / o.estKm)}</span>,
      sort: (o) => o.price / o.estKm,
      align: 'right',
      title: 'Stawka na km kursu A→B (szacunkowe km); krótkie kursy mają stawkę minimalną „za kurs”. Dojazd do A nie jest płatny',
    },
    {
      key: 'dist',
      label: distFrom === 'base' ? 'A od bazy' : 'A od pojazdu',
      render: (o) => `${distA(o)} km`,
      sort: distA,
      align: 'right',
      title: 'W linii prostej',
    },
    {
      key: 'distB',
      label: 'B od bazy',
      render: (o) => `${distB(o)} km`,
      sort: distB,
      align: 'right',
      title: 'Jak daleko od bazy kończy się kurs (rozładunek), w linii prostej. Przydaje się, żeby pod koniec dnia albo przed wolnym ściągnąć pojazd bliżej domu',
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
      <Filters>
        <div className="search-group" title="Gdzie szukać wpisanej miejscowości">
          <input type="search" placeholder="Miejscowość…" value={text} onChange={(e) => setText(e.target.value)} />
          {(
            [
              ['ab', 'A lub B'],
              ['a', 'Załadunek'],
              ['b', 'Rozładunek'],
            ] as const
          ).map(([mode, label]) => (
            <button key={mode} className={searchIn === mode ? 'active' : ''} onClick={() => setSearchIn(mode)}>
              {label}
            </button>
          ))}
        </div>
        {searchIn !== 'ab' && (
          <div className="search-group" title={searchIn === 'a' ? 'Dokąd: miejsce rozładunku' : 'Skąd: miejsce załadunku'}>
            <span className="search-label">{searchIn === 'a' ? '→ rozładunek' : '← załadunek'}</span>
            <input type="search" placeholder="Miejscowość…" value={otherText} onChange={(e) => setOtherText(e.target.value)} />
            <select value={otherKm} onChange={(e) => setOtherKm(e.target.value)} title="Także miejscowości w promieniu (w linii prostej)">
              <option value="">tylko ta</option>
              <option value="30">+30 km</option>
              <option value="50">+50 km</option>
              <option value="100">+100 km</option>
            </select>
          </div>
        )}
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
        <label title="Rozładunek blisko bazy: kurs, który ściąga pojazd do domu">
          B do <input type="number" min={0} step={10} value={maxBKm} onChange={(e) => setMaxBKm(e.target.value)} placeholder="∞" /> km od bazy
        </label>
        <label>
          masa{' '}
          <input className="narrow" inputMode="decimal" value={minT} onChange={(e) => setMinT(e.target.value)} placeholder="od" /> –{' '}
          <input className="narrow" inputMode="decimal" value={maxT} onChange={(e) => setMaxT(e.target.value)} placeholder="do" /> t
        </label>
        <label>
          palety do <input className="narrow" type="number" min={0} max={33} value={maxPal} onChange={(e) => setMaxPal(e.target.value)} placeholder="∞" />
        </label>
        <label title="Pokazuje oferty, które da się załadować w tym czasie (okno załadunku zachodzi na podany przedział)">
          załadunek{' '}
          <select value={loadDay} onChange={(e) => setLoadDay(e.target.value as typeof loadDay)}>
            <option value="">kiedykolwiek</option>
            <option value="0">dziś</option>
            <option value="1">jutro</option>
            <option value="2">pojutrze</option>
          </select>
          {loadDay !== '' && (
            <>
              {' '}
              od <input type="time" value={loadFromH} onChange={(e) => setLoadFromH(e.target.value)} /> do{' '}
              <input type="time" value={loadToH} onChange={(e) => setLoadToH(e.target.value)} />
            </>
          )}
        </label>
        <label title="Pokazuje oferty, których termin rozładunku („do …”) wypada w tym czasie">
          rozładunek{' '}
          <select value={unloadDay} onChange={(e) => setUnloadDay(e.target.value as typeof unloadDay)}>
            <option value="">kiedykolwiek</option>
            <option value="0">dziś</option>
            <option value="1">jutro</option>
            <option value="2">pojutrze</option>
            <option value="3">za 3 dni</option>
          </select>
          {unloadDay !== '' && (
            <>
              {' '}
              od <input type="time" value={unloadFromH} onChange={(e) => setUnloadFromH(e.target.value)} /> do{' '}
              <input type="time" value={unloadToH} onChange={(e) => setUnloadToH(e.target.value)} />
            </>
          )}
        </label>
        <select className="preset" value="" onChange={(e) => applyPreset(Number(e.target.value))} title="Ustawia zabudowę, masę i palety jak ładowność pojazdu">
          <option value="">Pod pojazd…</option>
          {SIZE_PRESETS.map((p, i) => (
            <option key={p.label} value={i}>
              {presetText(p)}
            </option>
          ))}
        </select>
        <button className="ghost" onClick={clearFilters}>
          Wyczyść
        </button>
        <span className="muted">
          {rows.length} z {offers.length}
        </span>
      </Filters>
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
                  ? `W pobliżu: ${town.name} (do ${NEAR_KM} km), ${near.length} najbliższych ofert`
                  : `W pobliżu: ${town.name}: brak ofert do ${NEAR_KM} km`,
                rows: near,
              }
            : null
        }
      />
    </>
  )
}

function OrdersTab({ now, onTown }: { now: number; onTown: (town: string) => void }) {
  const orders = useGame((s) => s.orders)
  const vehicles = useGame((s) => s.vehicles)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectOrder)
  const vehicleName = (o: Order) => vehicles.find((v) => v.id === o.vehicleId)?.name ?? '–'
  const isOpen = (o: Order) => o.status === 'accepted' || o.status === 'assigned'
  /** Filtr pojazdu: '' = wszystkie, 'none' = bez pojazdu (przyjęte), inaczej id pojazdu. */
  const [vehicleFilter, setVehicleFilter] = useState('')
  const matches = (o: Order) =>
    vehicleFilter === '' || (vehicleFilter === 'none' ? o.status === 'accepted' : o.vehicleId === vehicleFilter && o.status !== 'cancelled')
  const openCount = (pred: (o: Order) => boolean) => orders.filter((o) => isOpen(o) && pred(o)).length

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
          <TownLink name={o.from.name} onTown={onTown} />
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
          <TownLink name={o.to.name} onTown={onTown} />
          <div className="sub">do {fmtWhen(o.deliverBy, now)}</div>
        </>
      ),
      sort: (o) => o.deliverBy,
    },
    { key: 'cargo', label: 'Towar', render: (o) => `${o.cargo}, ${fmtTons(o.weightKg)}`, sort: (o) => o.cargo },
    { key: 'body', label: 'Zabudowa', render: bodiesText },
    { key: 'vehicle', label: 'Pojazd', render: (o) => <span className="nowrap">{vehicleName(o)}</span>, sort: vehicleName },
    {
      key: 'price',
      label: 'Stawka',
      render: (o) => (
        <span className="nowrap">
          {fmtMoney(o.price)}
          {o.penaltyZl ? <span className="money-minus"> {fmtMoney(-o.penaltyZl)}</span> : null}
        </span>
      ),
      sort: (o) => o.price,
      align: 'right',
    },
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
  // Filtr żyje w zakładce: kliknięcie zlecenia w kolejce pojazdu przełącza tu zakładkę, więc filtr startuje od „wszystkie”.
  const shown = orders.filter(matches)
  const rows = [
    ...shown.filter(isOpen).sort((a, b) => a.loadFrom - b.loadFrom),
    ...shown.filter((o) => !isOpen(o)).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)),
  ]
  const sortedVehicles = [...vehicles].sort((a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true }))
  return (
    <>
      <Filters>
        <label>
          Pojazd{' '}
          <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)}>
            <option value="">wszystkie</option>
            <option value="none">bez pojazdu (przyjęte: {openCount((o) => o.status === 'accepted')})</option>
            {sortedVehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} {vehicleModel(v).name} (otwarte: {openCount((o) => o.vehicleId === v.id)})
              </option>
            ))}
          </select>
        </label>
        {vehicleFilter !== '' && (
          <button className="ghost" onClick={() => setVehicleFilter('')}>
            Wyczyść
          </button>
        )}
        <span className="muted small">
          {rows.length} z {orders.length}
        </span>
      </Filters>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(o) => o.id}
        selectedKey={selection?.kind === 'order' ? selection.id : null}
        onRowClick={(o) => select(o.id)}
        rowClass={(o) => (isOpen(o) ? '' : 'closed')}
        empty={orders.length ? 'Brak zleceń dla tego pojazdu.' : 'Nie masz jeszcze zleceń. Weź coś z giełdy.'}
      />
    </>
  )
}

function FleetTab() {
  const [sub, setSub] = useState<'vehicles' | 'trailers' | 'drivers'>('vehicles')
  const trailers = useGame((s) => s.trailers)
  const vehicles = useGame((s) => s.vehicles)
  const drivers = useGame((s) => s.drivers)
  return (
    <>
      <Filters>
        <div className="tabs">
          <button className={sub === 'vehicles' ? 'active' : ''} onClick={() => setSub('vehicles')}>
            Pojazdy <span className="count">{vehicles.length}</span>
          </button>
          <button className={sub === 'trailers' ? 'active' : ''} onClick={() => setSub('trailers')}>
            Naczepy <span className="count">{trailers.length}</span>
          </button>
          <button className={sub === 'drivers' ? 'active' : ''} onClick={() => setSub('drivers')}>
            Kierowcy <span className="count">{drivers.length}</span>
          </button>
        </div>
      </Filters>
      {sub !== 'drivers' && <Deliveries />}
      {sub === 'vehicles' && <VehiclesTable />}
      {sub === 'trailers' && <TrailersTable />}
      {sub === 'drivers' && <DriversTab />}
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
  const drivers = useGame((s) => s.drivers)
  const trailerOf = (v: Vehicle) => trailers.find((t) => t.id === v.trailerId) ?? null

  const columns: Column<Vehicle>[] = [
    { key: 'name', label: 'Nr', render: (v) => <strong>{v.name}</strong>, sort: (v) => v.name },
    { key: 'plate', label: 'Rejestracja', render: (v) => <span className="nowrap">{v.plate}</span>, sort: (v) => v.plate },
    {
      key: 'model',
      label: 'Model',
      render: (v) => (
        <>
          {unitMakeModel({ kind: 'vehicle', unit: v })}
          <div className="sub">{vehicleModel(v).name}</div>
        </>
      ),
      sort: (v) => v.model,
    },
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
      key: 'driver',
      label: 'Kierowca',
      render: (v) => drivers.find((d) => d.vehicleId === v.id)?.name ?? <span className="error">brak</span>,
      sort: (v) => drivers.find((d) => d.vehicleId === v.id)?.name ?? '',
    },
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
    { key: 'name', label: 'Nr', render: (t) => <strong>{t.name}</strong>, sort: (t) => t.name },
    { key: 'plate', label: 'Rejestracja', render: (t) => <span className="nowrap">{t.plate}</span>, sort: (t) => t.plate },
    {
      key: 'model',
      label: 'Model',
      render: (t) => (
        <>
          {unitMakeModel({ kind: 'trailer', unit: t })}
          <div className="sub">{trailerModel(t).name}</div>
        </>
      ),
      sort: (t) => t.model,
    },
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

