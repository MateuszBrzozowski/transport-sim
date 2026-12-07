import { useState } from 'react'
import { BRAND_DISCLAIMER, CATALOG_TRAILERS, CATALOG_VEHICLES, type CatalogTrailer, type CatalogVehicle, makeModel } from '../data/catalog'
import { suggestPlatePrefix } from '../data/plates'
import {
  DEFAULT_LEASE,
  DELIVERY_MS,
  LEASE_BUYOUT,
  LEASE_DOWN_OPTIONS,
  LEASE_MONTHS_OPTIONS,
  LEASE_RATE,
  MONTH,
  type LeaseChoice,
  type Unit,
  insuranceDayFor,
  leaseTerms,
  leaseTotal,
  monthlyPerDay,
  saleTerms,
} from '../sim/ownership'
import type { Finance } from '../sim/types'
import { BODY_NAMES, CLASS_NAMES, TRAILER_MODELS, VEHICLE_MODELS } from '../sim/vehicles'
import { bankTier, leaseClass, leaseRefusal, levelFor } from '../sim/company'
import { cannotSellTrailer, cannotSellVehicle, companyOf, leaseOwed, unitMakeModel, useGame, useGameNow } from '../store/game'
import { BankPanel } from './Company'
import { ShopTiles } from './ShopTiles'
import { DataTable, type Column } from './DataTable'
import { Filters } from './common'
import { fmtDate, fmtMoney, fmtTons, fmtWhen, plural } from './format'

type ShopUnit = 'vehicle' | 'trailer'

export const LICENSE_FOR_CLASS = { van: 'B', rigid: 'C', tractor: 'C+E' } as const
const pct = (x: number) => `${Math.round(x * 100)}%`

export const vehicleCap = (c: CatalogVehicle) => {
  const m = VEHICLE_MODELS[c.type]
  if (!m.capacity) return 'wozi naczepę'
  return `${BODY_NAMES[m.capacity.body]}, ${fmtTons(m.capacity.capacityKg)}${m.capacity.pallets ? `, ${m.capacity.pallets} pal.` : ''}`
}
export const trailerCap = (c: CatalogTrailer) => {
  const cap = TRAILER_MODELS[c.type].capacity
  return `${BODY_NAMES[cap.body]}, ${fmtTons(cap.capacityKg)}${cap.pallets ? `, ${cap.pallets} pal.` : ''}`
}
export const fuelText = (c: CatalogVehicle) => {
  const m = VEHICLE_MODELS[c.type]
  return `${(Math.round(m.fuelL100 * c.fuel * 10) / 10).toLocaleString('pl-PL')} l`
}

/** Sklep w dolnym panelu: kafelki (kategoria → marka → model) albo cały katalog w tabeli. Zakup w panelu bocznym. */
export function ShopTab() {
  const [view, setView] = useState<'tiles' | 'list'>('tiles')
  return view === 'tiles' ? <ShopTiles onList={() => setView('list')} /> : <ShopList onTiles={() => setView('tiles')} />
}

/** Katalog pojazdów i naczep w tabeli. Kliknięcie otwiera formularz zakupu w panelu bocznym. */
function ShopList({ onTiles }: { onTiles: () => void }) {
  const [sub, setSub] = useState<ShopUnit>('vehicle')
  const [type, setType] = useState('')
  const [make, setMake] = useState('')
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectShop)
  const selected = selection?.kind === 'shop' ? selection.id : null
  const rate = (price: number) => leaseTerms(price, DEFAULT_LEASE, 0).monthly
  const { level } = useBank()
  // Leasing tylko na to, na co bank pozwala na obecnym poziomie.
  const leaseCell = (cls: 'van' | 'rigid' | 'tractor', price: number) =>
    bankTier(level).classes.includes(cls) ? <LeaseRate monthly={rate(price)} /> : <span className="muted" title="Bank nie da jeszcze leasingu na ten pojazd">🔒 bank: poziom {levelFor(cls)}</span>

  const vehicleCols: Column<CatalogVehicle>[] = [
    { key: 'make', label: 'Marka', render: (c) => <strong>{c.make}</strong>, sort: (c) => c.make },
    { key: 'model', label: 'Model', render: (c) => c.model, sort: (c) => c.model },
    { key: 'type', label: 'Typ', render: (c) => VEHICLE_MODELS[c.type].name, sort: (c) => c.type },
    { key: 'hp', label: 'Moc', render: (c) => `${c.hp} KM`, sort: (c) => c.hp, align: 'right' },
    { key: 'cap', label: 'Zabudowa i ładowność', render: vehicleCap },
    { key: 'lic', label: 'Prawo jazdy', render: (c) => LICENSE_FOR_CLASS[VEHICLE_MODELS[c.type].cls] },
    { key: 'fuel', label: 'Spalanie /100 km', render: fuelText, sort: (c) => VEHICLE_MODELS[c.type].fuelL100 * c.fuel, align: 'right' },
    { key: 'price', label: 'Cena netto', render: (c) => <PriceCell price={c.price} est={c.est} />, sort: (c) => c.price, align: 'right' },
    { key: 'rate', label: 'Leasing od', render: (c) => leaseCell(VEHICLE_MODELS[c.type].cls, c.price), sort: (c) => c.price, align: 'right' },
  ]
  const trailerCols: Column<CatalogTrailer>[] = [
    { key: 'make', label: 'Marka', render: (c) => <strong>{c.make}</strong>, sort: (c) => c.make },
    { key: 'model', label: 'Model', render: (c) => c.model, sort: (c) => c.model },
    { key: 'type', label: 'Typ', render: (c) => TRAILER_MODELS[c.type].name, sort: (c) => c.type },
    { key: 'cap', label: 'Zabudowa i ładowność', render: trailerCap },
    { key: 'price', label: 'Cena netto', render: (c) => <PriceCell price={c.price} est={c.est} />, sort: (c) => c.price, align: 'right' },
    { key: 'rate', label: 'Leasing od', render: (c) => leaseCell('tractor', c.price), sort: (c) => c.price, align: 'right' },
  ]
  const types = sub === 'vehicle' ? Object.values(VEHICLE_MODELS) : Object.values(TRAILER_MODELS)
  const catalog: (CatalogVehicle | CatalogTrailer)[] = sub === 'vehicle' ? CATALOG_VEHICLES : CATALOG_TRAILERS
  // Marki z liczbą modeli (w wybranym typie), alfabetycznie.
  const makes = [...new Set(catalog.map((c) => c.make))].sort((a, b) => a.localeCompare(b, 'pl'))
  const count = (m: string) => catalog.filter((c) => c.make === m && (!type || c.type === type)).length
  const shown = <T extends CatalogVehicle | CatalogTrailer>(rows: T[]) => rows.filter((c) => (!type || c.type === type) && (!make || c.make === make))
  const switchSub = (u: ShopUnit) => {
    setSub(u)
    setType('')
    setMake('')
  }

  return (
    <>
      <Filters>
        <div className="tabs">
          <button className={sub === 'vehicle' ? 'active' : ''} onClick={() => switchSub('vehicle')}>
            Pojazdy <span className="count">{CATALOG_VEHICLES.length}</span>
          </button>
          <button className={sub === 'trailer' ? 'active' : ''} onClick={() => switchSub('trailer')}>
            Naczepy <span className="count">{CATALOG_TRAILERS.length}</span>
          </button>
        </div>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Wszystkie typy</option>
          {types.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
        <select value={make} onChange={(e) => setMake(e.target.value)}>
          <option value="">Wszystkie marki</option>
          {makes.map((m) => (
            <option key={m} value={m} disabled={count(m) === 0}>
              {m} ({count(m)})
            </option>
          ))}
        </select>
        <span className="muted small">Ceny netto, nowe. Leasing od: wpłata {pct(DEFAULT_LEASE.down)}, {DEFAULT_LEASE.months} mies.</span>
        <button className="ghost push-right" onClick={onTiles}>
          Widok: kafelki
        </button>
      </Filters>
      <BankPanel />
      {sub === 'vehicle' ? (
        <DataTable
          rows={shown(CATALOG_VEHICLES)}
          columns={vehicleCols}
          rowKey={(c) => c.id}
          selectedKey={selected}
          onRowClick={(c) => select('vehicle', c.id)}
        />
      ) : (
        <DataTable
          rows={shown(CATALOG_TRAILERS)}
          columns={trailerCols}
          rowKey={(c) => c.id}
          selectedKey={selected}
          onRowClick={(c) => select('trailer', c.id)}
        />
      )}
      <p className="hint pad small">
        {BRAND_DISCLAIMER} Ceny orientacyjne z ogłoszeń; „≈” to szacunek.
      </p>
    </>
  )
}

export function PriceCell({ price, est }: { price: number; est?: boolean }) {
  return (
    <span title={est ? 'Szacunek (brak ogłoszenia z ceną nowego egzemplarza)' : 'Z ogłoszeń dealerów (2025–2026)'}>
      {est && '≈ '}
      {fmtMoney(price)}
    </span>
  )
}

/** Formularz zakupu w panelu bocznym. */
export function ShopDetails({ unit, id }: { unit: ShopUnit; id: string }) {
  const balance = useGame((s) => s.balance)
  const buy = useGame((s) => s.buy)
  const [pay, setPay] = useState<'cash' | 'lease'>('lease')
  const [choice, setChoice] = useState<LeaseChoice>(DEFAULT_LEASE)
  const [error, setError] = useState<string | null>(null)
  const { level, limit } = useBank()
  const owed = useGame((s) => leaseOwed(s, s.fixedPaidUntil))
  const c = unit === 'vehicle' ? CATALOG_VEHICLES.find((x) => x.id === id) : CATALOG_TRAILERS.find((x) => x.id === id)
  if (!c) return null
  const lease = leaseTerms(c.price, choice, 0)
  const upfront = pay === 'cash' ? c.price : lease.down
  const cls = unit === 'vehicle' ? VEHICLE_MODELS[(c as CatalogVehicle).type].cls : null
  const insurance = insuranceDayFor(cls ?? 'trailer', c.price)
  const refusal = pay === 'lease' ? leaseRefusal(level, limit, leaseClass(unit, cls), owed, c.price - lease.down) : null

  return (
    <section className="card">
      <h2>{makeModel(c)}</h2>
      <p>
        {unit === 'vehicle' ? VEHICLE_MODELS[(c as CatalogVehicle).type].name : TRAILER_MODELS[(c as CatalogTrailer).type].name}
        {cls && cls !== 'tractor' && ` (${CLASS_NAMES[cls]})`}
        <br />
        <span className="muted">
          {unit === 'vehicle' ? vehicleCap(c as CatalogVehicle) : trailerCap(c as CatalogTrailer)}
          {unit === 'vehicle' && ` · ${(c as CatalogVehicle).hp} KM · spalanie ${fuelText(c as CatalogVehicle)}/100 km · kat. ${LICENSE_FOR_CLASS[cls!]}`}
        </span>
      </p>
      <dl>
        <dt>Cena netto</dt>
        <dd>
          <strong>{fmtMoney(c.price)}</strong> {c.est && <span className="muted">(szacunek)</span>}
        </dd>
        <dt>Ubezpieczenie</dt>
        <dd>
          ≈ {fmtMoney(Math.round(insurance))}/dobę <span className="muted">(OC + AC)</span>
        </dd>
      </dl>
      <h3>Płatność</h3>
      <div className="choice">
        <label>
          <input type="radio" checked={pay === 'lease'} onChange={() => setPay('lease')} /> Leasing
        </label>
        <label>
          <input type="radio" checked={pay === 'cash'} onChange={() => setPay('cash')} /> Gotówka
        </label>
      </div>
      {pay === 'lease' && (
        <>
          <div className="choice">
            <label>
              Wpłata własna{' '}
              <select value={choice.down} onChange={(e) => setChoice({ ...choice, down: Number(e.target.value) })}>
                {LEASE_DOWN_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {pct(d)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Okres{' '}
              <select value={choice.months} onChange={(e) => setChoice({ ...choice, months: Number(e.target.value) })}>
                {LEASE_MONTHS_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} mies.
                  </option>
                ))}
              </select>
            </label>
          </div>
          <dl>
            <dt>Wpłata własna</dt>
            <dd>{fmtMoney(lease.down)}</dd>
            <dt>Rata</dt>
            <dd>
              <strong>{fmtMoney(lease.monthly)}</strong>/mies. <span className="muted">(naliczana co dobę, ≈ {fmtMoney(Math.round(monthlyPerDay(lease.monthly)))}/dobę)</span>
            </dd>
            <dt>Wykup</dt>
            <dd>
              {fmtMoney(lease.buyout)} <span className="muted">({pct(LEASE_BUYOUT)}, sam na koniec umowy)</span>
            </dd>
            <dt>Razem</dt>
            <dd>
              {fmtMoney(leaseTotal(lease))} <span className="muted">(oprocentowanie {pct(LEASE_RATE)} rocznie, szacunek)</span>
            </dd>
          </dl>
          <LeaseLimit owed={owed} financed={c.price - lease.down} limit={limit} price={c.price} down={choice.down} />
        </>
      )}
      <div className="actions">
        <button
          className="primary"
          disabled={upfront > balance || !!refusal}
          onClick={() => {
            setError(null)
            try {
              buy(unit, c.id, pay === 'cash' ? { kind: 'cash' } : { kind: 'lease', choice })
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e))
            }
          }}
        >
          Kup za {fmtMoney(upfront)}
          {pay === 'lease' && ' (wpłata)'}
        </button>
      </div>
      {refusal && <p className="error">Bank odmawia leasingu: {refusal}. Postęp w zakładce Sklep (pasek „Bank”).</p>}
      {upfront > balance && <p className="error">Za mało środków (saldo {fmtMoney(balance)}).</p>}
      {error && <p className="error">{error}</p>}
      <p className="muted small">
        Dostawa do bazy: {DELIVERY_MS ? `ok. ${Math.round(DELIVERY_MS / 3_600_000)} h` : 'od ręki'}. Numer boczny i rejestrację gra nada sama, możesz je potem zmienić.
      </p>
    </section>
  )
}

/** Numer boczny, rejestracja, własność i sprzedaż: w szczegółach pojazdu albo naczepy. */
/** Własność w jednej linii (tabliczka pojazdu): własny albo leasing z ratą i końcem. */
export function OwnershipShort({ u }: { u: Unit }) {
  const now = useGameNow(60_000)
  const f = u.unit.finance
  const value = saleTerms(f, now).value
  return (
    <>
      {f.lease ? `leasing ${fmtMoney(f.lease.monthly)}/mies. do ${fmtDate(f.lease.endsAt)}` : 'własny'} · wartość ≈ {fmtMoney(value)}
    </>
  )
}

/** Numer, rejestracja, własność i sprzedaż. `compact`: bez nagłówka i modelu (w tabliczce pojazdu). */
export function Ownership({ u, compact }: { u: Unit; compact?: boolean }) {
  const now = useGameNow(5000)
  const vehicles = useGame((s) => s.vehicles)
  const sell = useGame((s) => s.sell)
  const [error, setError] = useState<string | null>(null)
  const f = u.unit.finance
  const sale = saleTerms(f, now)
  const why = u.kind === 'vehicle' ? cannotSellVehicle(u.unit) : cannotSellTrailer(u.unit, vehicles)

  return (
    <>
      {!compact && <h3>Rejestracja i własność</h3>}
      <dl>
        <dt>Numer boczny</dt>
        <dd>
          <EditField u={u} field="name" />
        </dd>
        <dt>Rejestracja</dt>
        <dd>
          <EditField u={u} field="plate" />
        </dd>
        {!compact && (
          <>
            <dt>Model</dt>
            <dd>{unitMakeModel(u)}</dd>
          </>
        )}
        <dt>Własność</dt>
        <dd>
          <FinanceText f={f} now={now} />
        </dd>
        <dt>Wartość</dt>
        <dd>
          ≈ {fmtMoney(sale.value)} <span className="muted">(cena zakupu {fmtMoney(f.price)})</span>
        </dd>
      </dl>
      <div className="actions">
        <button
          disabled={!!why}
          title={why ?? undefined}
          onClick={() => {
            const msg = sale.payoff
              ? `Sprzedać ${u.unit.name} (${u.unit.plate}) za ${fmtMoney(sale.value)}? Spłata leasingu: ${fmtMoney(sale.payoff)}, na konto: ${fmtMoney(sale.net, true)}.`
              : `Sprzedać ${u.unit.name} (${u.unit.plate}) za ${fmtMoney(sale.value)}?`
            if (!confirm(msg)) return
            setError(null)
            try {
              sell(u.kind, u.unit.id)
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e))
            }
          }}
        >
          Sprzedaj
        </button>
      </div>
      <p className="muted small">
        {why
          ? `Sprzedać można w bazie, bez zadań i bez podpiętej naczepy: teraz ${why}.`
          : sale.payoff
            ? `Na konto: ${fmtMoney(sale.net, true)} (wartość minus spłata leasingu ${fmtMoney(sale.payoff)}).`
            : `Na konto: ${fmtMoney(sale.value, true)}.`}
      </p>
      {error && <p className="error">{error}</p>}
    </>
  )
}

/** Rata miesięczna i jej równowartość na dobę (raty naliczamy o północy). */
export function LeaseRate({ monthly }: { monthly: number }) {
  return (
    <span className="nowrap">
      {fmtMoney(monthly)}/mies.
      <div className="sub">≈ {fmtMoney(Math.round(monthlyPerDay(monthly)))}/dobę</div>
    </span>
  )
}

function FinanceText({ f, now }: { f: Finance; now: number }) {
  if (!f.lease) return <>własny</>
  const l = f.lease
  return (
    <>
      leasing: {fmtMoney(l.monthly)}/mies. (≈ {fmtMoney(Math.round(monthlyPerDay(l.monthly)))}/dobę) do {fmtDate(l.endsAt)}
      <span className="muted">
        {' '}
        (od {fmtDate(f.since)}, {l.months} mies., zostało {Math.max(0, Math.ceil((l.endsAt - now) / MONTH))}; wpłata {fmtMoney(l.down)}, wykup{' '}
        {fmtMoney(l.buyout)})
      </span>
    </>
  )
}

function EditField({ u, field }: { u: Unit; field: 'name' | 'plate' }) {
  const rename = useGame((s) => s.renameUnit)
  const [edit, setEdit] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const value = u.unit[field]
  if (edit === null) {
    return (
      <>
        <strong>{value}</strong>{' '}
        <button className="link small" onClick={() => setEdit(value)}>
          zmień
        </button>
      </>
    )
  }
  const save = () => {
    try {
      rename(u.kind, u.unit.id, field, edit)
      setEdit(null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <>
      <span className="inline-edit">
        <input
          autoFocus
          value={edit}
          maxLength={field === 'plate' ? 10 : 12}
          onChange={(e) => setEdit(field === 'plate' ? e.target.value.toUpperCase() : e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save()
            if (e.key === 'Escape') setEdit(null)
          }}
        />
        <button className="mini" onClick={save}>
          OK
        </button>
        <button className="mini" onClick={() => (setEdit(null), setError(null))}>
          ✕
        </button>
      </span>
      {error && <div className="error">{error}</div>}
    </>
  )
}

/** Ustawienie wyróżnika tablic nowych pojazdów (w panelu bazy). */
export function PlatePrefixSetting() {
  const base = useGame((s) => s.base)
  const prefix = useGame((s) => s.platePrefix)
  const setPrefix = useGame((s) => s.setPlatePrefix)
  const [text, setText] = useState(prefix)
  const suggested = suggestPlatePrefix(base.id)
  return (
    <>
      <h3>Rejestracja nowych pojazdów</h3>
      <div className="choice">
        <label>
          Wyróżnik{' '}
          <input className="narrow" value={text} maxLength={3} onChange={(e) => setText(e.target.value.toUpperCase())} />
        </label>
        <button className="mini" disabled={!text.trim() || text === prefix} onClick={() => setPrefix(text)}>
          Zapisz
        </button>
        {suggested && suggested !== prefix && (
          <button className="link small" onClick={() => (setText(suggested), setPrefix(suggested))}>
            użyj {suggested} ({base.name})
          </button>
        )}
      </div>
      <p className="muted small">
        Nowe pojazdy i naczepy dostaną numer „{prefix} …” z losową resztą. {suggested ? `Dla bazy ${base.name} podpowiadamy ${suggested}.` : ''} Numer
        każdego pojazdu możesz zmienić w jego szczegółach.
      </p>
    </>
  )
}

/** Kupione pojazdy i naczepy w drodze do bazy (nad tabelą floty). */
export function Deliveries() {
  const now = useGameNow(5000)
  const deliveries = useGame((s) => s.deliveries)
  if (!deliveries.length) return null
  return (
    <p className="hint pad">
      W dostawie:{' '}
      {deliveries.map((d, i) => (
        <span key={d.unit.id}>
          {i > 0 && ', '}
          {d.unit.name} {unitMakeModel(d)} ({d.unit.plate}), do bazy {fmtWhen(d.readyAt, now)}
        </span>
      ))}
    </p>
  )
}

/** Poziom banku i limit leasingu firmy teraz (z historii firmy; odświeżane co kilka sekund). */
export function useBank() {
  const now = useGameNow(5000)
  const daily = useGame((s) => s.daily)
  const foundedAt = useGame((s) => s.foundedAt)
  const balance = useGame((s) => s.balance)
  const bankReached = useGame((s) => s.bankReached)
  const scenario = useGame((s) => s.scenario)
  const { level, limit } = companyOf({ daily, foundedAt, balance, bankReached, scenario }, now)
  return { level, limit }
}

/**
 * Limit leasingu w banku przy zakupie: ile już jest w leasingach, ile zajmie ta umowa i ile zostanie.
 * Pokazuje też, ile jeszcze takich pojazdów zmieści się w limicie, żeby dało się zaplanować pierwsze zakupy.
 */
function LeaseLimit({ owed, financed, limit, price, down }: { owed: number; financed: number; limit: number; price: number; down: number }) {
  const after = limit - owed - financed
  const more = after > 0 ? Math.floor(after / (price * (1 - down))) : 0
  return (
    <div className="lease-limit">
      <h3>Limit leasingu w banku</h3>
      <LimitBar owed={owed} adding={financed} limit={limit} />
      <dl>
        <dt>W leasingach</dt>
        <dd>
          {fmtMoney(owed)} z {fmtMoney(limit)}
        </dd>
        <dt>Ta umowa</dt>
        <dd>{fmtMoney(financed)} <span className="muted">(cena − wpłata własna)</span></dd>
        <dt>Po zakupie zostanie</dt>
        <dd className={after < 0 ? 'error' : ''}>
          <strong>{fmtMoney(after)}</strong>
          {after >= 0 && (
            <span className="muted">
              {' '}
              ({more ? `starczy jeszcze na ${more === 1 ? 'jeden taki pojazd' : `${more} ${plural(more, 'taki pojazd', 'takie pojazdy', 'takich pojazdów')}`}` : 'na drugi taki już nie starczy'})
            </span>
          )}
        </dd>
      </dl>
      <p className="muted small">Limit to kwota do spłaty we wszystkich leasingach naraz. Spłacane raty powoli go zwalniają; wyższy limit daje dopiero kolejny poziom banku.</p>
    </div>
  )
}

/** Pasek limitu: zajęte, dokładane przez nową umowę (albo ponad limit), wolne. */
export function LimitBar({ owed, adding = 0, limit }: { owed: number; adding?: number; limit: number }) {
  const pctOf = (x: number) => `${Math.max(0, Math.min(100, (x / limit) * 100))}%`
  const over = owed + adding > limit
  return (
    <div className="limit-bar" title={`${fmtMoney(owed + adding)} z ${fmtMoney(limit)}`}>
      <div className="used" style={{ width: pctOf(owed) }} />
      {adding > 0 && <div className={over ? 'adding over' : 'adding'} style={{ width: pctOf(Math.min(adding, limit - owed)) }} />}
    </div>
  )
}
