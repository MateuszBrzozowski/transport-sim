import { type ReactNode, useState } from 'react'
import { cancelTerms, findJob, lateness, orderStage, planLateness } from '../sim/contract'
import { firstDrive, hosAt, jobDepartsAt, jobEndsAt, jobKey, queueEnd, vehicleView } from '../sim/job'
import { REACH_NAMES, isOnMarket, offerById } from '../sim/market'
import { ARRIVE_EARLY_MS, canRedirect, firstMovable, orderPhases } from '../sim/queue'
import type { Job, Offer, Order, Phase, Trailer, Vehicle } from '../sim/types'
import {
  BODY_NAMES,
  CLASS_NAMES,
  dispatchOptions,
  isIdleTractor,
  isTrailerFree,
  routeFor,
  samePlace,
  estDriveMs,
  estRoadM,
  swapOptions,
  trailerModel,
  type VehicleClass,
  vehicleModel,
} from '../sim/vehicles'
import { unitMakeModel, useGame, useGameNow } from '../store/game'
import { BasketToggle } from './Basket'
import { DriverDetails, PhaseRests, VehicleDriver } from './Drivers'
import { Ownership, OwnershipShort, PlatePrefixSetting, ShopDetails } from './Shop'
import { LateBadges, StageBadge, bodiesText, cargoText, trailerCapText, trailerStatus, unitText } from './common'
import { fmtDateTime, fmtDuration, fmtKm, fmtMoney, fmtRate, fmtTons, fmtWhen, fmtWindow } from './format'
import { cancelPenalty, fillFactor, fuelFor, fuelL100, isFlatPrice, jobFuel, jobLatePenalty, loadFill } from '../sim/money'
import { queueLimit, queueUsed } from '../sim/dispatcher'

export function Sidebar() {
  const selection = useGame((s) => s.selection)
  return (
    <aside className="sidebar">
      {selection?.kind === 'offer' && <OfferDetails id={selection.id} />}
      {selection?.kind === 'order' && <OrderDetails id={selection.id} />}
      {selection?.kind === 'vehicle' && <VehicleDetails key={selection.id} id={selection.id} />}
      {selection?.kind === 'trailer' && <TrailerDetails id={selection.id} />}
      {selection?.kind === 'driver' && <DriverDetails id={selection.id} />}
      {selection?.kind === 'base' && <BaseDetails />}
      {selection?.kind === 'shop' && <ShopDetails key={selection.id} unit={selection.unit} id={selection.id} />}
      {!selection && <p className="hint">Wybierz ofertę z giełdy, swoje zlecenie albo pojazd.</p>}
      <EventLog />
    </aside>
  )
}

/** Wspólne informacje o ofercie i zleceniu. */
function OfferInfo({ o, now }: { o: Offer; now: number }) {
  const plan = useGame((s) => s.plan)
  const aToB = plan?.orderId === o.id ? plan.aToB : null
  const fill = loadFill(o)
  return (
    <dl>
      <dt>Stawka</dt>
      <dd>
        <strong>{fmtMoney(o.price)}</strong>{' '}
        <span className="muted">
          ({isFlatPrice(o) && !o.rush ? 'minimalna za kurs' : `≈ ${fmtRate(o.price / o.estKm)}`}, dojazd do A niepłatny)
        </span>
        {o.rush ? <div className="rush">Pilne: w tym dopłata {fmtMoney(o.rush)} za ładunek od ręki</div> : null}
      </dd>
      <dt>Towar</dt>
      <dd>
        {cargoText(o)}
        {fill !== null && (
          <div className="muted" title="Stawka rośnie z wypełnieniem auta (masa albo palety, co większe): od 80% przy małym ładunku do 110% przy pełnym">
            Wypełnienie auta {Math.round(fill * 100)}%, stawka {Math.round(fillFactor(o) * 100)}% bazowej
          </div>
        )}
      </dd>
      <dt>Zabudowa</dt>
      <dd>{bodiesText(o)}</dd>
      <dt>Załadunek</dt>
      <dd>
        {fmtWindow(o.loadFrom, o.loadTo, now)}, {fmtDuration(o.loadS)}
      </dd>
      <dt>Rozładunek</dt>
      <dd>
        do {fmtWhen(o.deliverBy, now)}, {fmtDuration(o.unloadS)}
      </dd>
      <dt>Zasięg</dt>
      <dd>{REACH_NAMES[o.reach]}</dd>
      <dt>Trasa A→B</dt>
      <dd>
        {aToB?.status === 'ready' && `${fmtKm(aToB.value.distanceM)}, osobówką ${fmtDuration(aToB.value.durationS)}`}
        {aToB?.status === 'loading' && 'wyznaczam…'}
        {aToB?.status === 'error' && <span className="error">błąd: {aToB.message}</span>}
        {!aToB && `≈ ${o.estKm} km`}
      </dd>
    </dl>
  )
}

function OfferDetails({ id }: { id: string }) {
  const now = useGameNow()
  const seed = useGame((s) => s.seed)
  const mine = useGame((s) => s.orders.find((o) => o.id === id))
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const drivers = useGame((s) => s.drivers)
  const take = useGame((s) => s.takeOffer)
  const offer = offerById(seed, id)
  if (mine) return <OrderDetails id={id} />
  if (!offer) return null
  const onMarket = isOnMarket(offer, now)
  const fitting = dispatchOptions(offer, vehicles, trailers, now, drivers).filter((x) => !x.problem)
  const names = [...new Set(fitting.map((x) => vehicles.find((v) => v.id === x.vehicleId)!.name))]

  return (
    <section className="card">
      <h2>
        Oferta #{offer.no}: {offer.from.name} → {offer.to.name}
      </h2>
      <OfferInfo o={offer} now={now} />
      <p className={onMarket && offer.expiresAt - now < 15 * 60_000 ? 'error' : 'muted'}>
        {onMarket ? `Zniknie z giełdy za ${fmtDuration((offer.expiresAt - now) / 1000)}` : 'Oferta zniknęła z giełdy.'}
      </p>
      <p className="muted">{names.length ? `Pasuje: ${names.join(', ')}` : 'Żaden pojazd z floty tego nie przewiezie.'}</p>
      <div className="actions">
        <button className="primary" disabled={!onMarket} onClick={() => take(offer.id)}>
          Weź zlecenie
        </button>
        {offer.source !== 'ads' && <BasketToggle id={offer.id} label />}
      </div>
    </section>
  )
}

function OrderDetails({ id }: { id: string }) {
  const now = useGameNow()
  const order = useGame((s) => s.orders.find((o) => o.id === id))
  if (!order) return null
  return (
    <section className="card">
      <h2>
        Zlecenie #{order.no}: {order.from.name} → {order.to.name}
      </h2>
      <OrderBody order={order} now={now} />
    </section>
  )
}

/**
 * Zlecenie: status, warunki, pojazd z etapami, akcje. Ten sam widok w „Moje zlecenia” i po rozwinięciu karty
 * w kolejce pojazdu (`inQueue`: etapy pokazuje już karta, a pojazd jest wybrany).
 */
function OrderBody({ order, now, inQueue }: { order: Order; now: number; inQueue?: boolean }) {
  const vehicles = useGame((s) => s.vehicles)
  const selectVehicle = useGame((s) => s.selectVehicle)
  const stage = orderStage(order, vehicles, now)
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null

  return (
    <>
      <p>
        <StageBadge stage={stage} /> <LateBadges late={lateness(order, vehicles, now)} order={order} />
      </p>
      <OfferInfo o={order} now={now} />
      {order.status === 'accepted' && <Assign order={order} now={now} />}
      {found && !inQueue && (
        <>
          <h3>
            <button className="link" title="Pokaż pojazd i jego kolejkę" onClick={() => selectVehicle(found.vehicle.id)}>
              Pojazd {found.vehicle.name}
            </button>
            <span className="muted">
              {found.jobIndex > 0 && ` · ${found.jobIndex + 1}. w kolejce`}
              {now < jobDepartsAt(found.job) && ` · wyjazd ${fmtWhen(jobDepartsAt(found.job), now)}`}
            </span>
          </h3>
          <PhaseList phases={found.job.phases} now={now} />
        </>
      )}
      {order.status === 'done' && (
        <p className="muted">
          Dostarczone {order.doneAt && fmtDateTime(order.doneAt)}. Zapłata {fmtMoney(order.paid ?? order.price)}
          {order.penaltyZl ? `, kara za spóźnienie ${fmtMoney(-order.penaltyZl)}` : ''}.
        </p>
      )}
      {order.status === 'cancelled' && order.penaltyZl && <p className="error">Kara za rezygnację: {fmtMoney(-order.penaltyZl)}.</p>}
      <OrderActions order={order} now={now} />
    </>
  )
}

function OrderActions({ order, now }: { order: Order; now: number }) {
  const vehicles = useGame((s) => s.vehicles)
  const unassign = useGame((s) => s.unassign)
  const cancel = useGame((s) => s.cancelOrder)
  // Wszystkie hooki przed wczesnym `return`: inaczej React wywraca całą aplikację, gdy zmieni się `terms.allowed`.
  const queueBusy = useGame((s) => s.queueBusy)
  const terms = cancelTerms(order, vehicles, now)
  if (!terms.allowed) return null
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null
  const busy = !!found && queueBusy.includes(found.vehicle.id)
  const onCancel = () => {
    const msg = terms.free
      ? 'Zrezygnować ze zlecenia? Wróci na giełdę, bez kosztów.'
      : `Termin darmowej rezygnacji minął. Kara: ${fmtMoney(cancelPenalty(order.price))}. Na pewno?`
    if (confirm(msg)) cancel(order.id)
  }
  return (
    <>
      <div className="actions">
        {found && (
          <button disabled={busy} onClick={() => unassign(order.id)} title="Zlecenie wraca do „przyjęte”; dalsze zadania pojazdu zostaną przeliczone">
            Cofnij przydział
          </button>
        )}
        <button className={terms.free ? '' : 'danger'} disabled={busy} onClick={onCancel}>
          {terms.free ? 'Zrezygnuj' : 'Zrezygnuj (kara)'}
        </button>
      </div>
      <p className="muted">
        {terms.free
          ? `Rezygnacja bez kosztów do ${fmtWhen(order.freeCancelUntil, now)}.`
          : `Darmowa rezygnacja minęła: kara ${fmtMoney(cancelPenalty(order.price))}.`}
      </p>
    </>
  )
}

/** Wybór pojazdu i podgląd planu dla przyjętego zlecenia. */
function Assign({ order, now }: { order: Order; now: number }) {
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const drivers = useGame((s) => s.drivers)
  const plan = useGame((s) => s.plan)
  const queueBusy = useGame((s) => s.queueBusy)
  const dispatcher = useGame((s) => s.dispatcher)
  const planVehicle = useGame((s) => s.planVehicle)
  const confirmPlan = useGame((s) => s.confirmPlan)
  const onTime = useGame((s) => s.departOnTime)
  const setOnTime = useGame((s) => s.setDepartOnTime)
  const aToB = plan?.orderId === order.id ? plan.aToB : null
  const toA = plan?.orderId === order.id ? plan.toA : null

  const options = dispatchOptions(order, vehicles, trailers, now, drivers, dispatcher)
    .map((opt) => ({ ...opt, v: vehicles.find((x) => x.id === opt.vehicleId)!, t: trailers.find((x) => x.id === opt.trailerId) ?? null }))
    .sort((x, y) => x.estArrival - y.estArrival)
  const fits = options.filter((o) => !o.problem)
  // Szacunek kosztów jazdy przed wyznaczeniem tras: dojazd w linii prostej × 1,2, trasa A→B z OSRM albo szacunkowa.
  const abM = aToB?.status === 'ready' ? aToB.value.distanceM : order.estKm * 1000
  const estFuel = (v: Vehicle, from: { pos: [number, number]; trailerId: string | null }) =>
    fuelFor(v, !!from.trailerId, estRoadM(from.pos, order.from.pos) + abM).total
  const misfits = options.filter((o) => o.problem)
  const swaps = swapOptions(order, vehicles, trailers, drivers)
  const planned = vehicles.find((x) => x.id === plan?.vehicleId)
  let preview: { phases: Phase[]; job: Job; early: boolean } | null = null
  if (planned && toA?.status === 'ready' && aToB?.status === 'ready') {
    const from = queueEnd(planned, now)
    const driver = drivers.find((d) => d.vehicleId === planned.id)
    const hos = driver ? hosAt(driver.hos, planned.jobs, from.at) : null
    const legs = [from.at, from.pos, order, routeFor(planned, toA.value), routeFor(planned, aToB.value), hos] as const
    const phases = orderPhases(...legs, onTime)
    // Czy wyjazd od razu oznacza czekanie pod załadunkiem (wtedy jest sens wybierać).
    const direct = onTime ? orderPhases(...legs, false) : phases
    const arrive = direct.find((p) => p.kind === 'drive')!.endAt
    preview = {
      phases,
      job: { kind: 'order', orderId: order.id, phases, endPlaceName: order.to.name },
      early: arrive < order.loadFrom - ARRIVE_EARLY_MS,
    }
  }
  const late = preview ? planLateness(order, preview.job) : null
  // Ciągnik jedzie z naczepą, którą będzie miał po kolejce.
  const fuel = preview && planned ? jobFuel({ ...planned, trailerId: queueEnd(planned, now).trailerId }, preview.job) : null
  const latePenalty = preview ? jobLatePenalty(order, preview.job) : 0

  return (
    <>
      <h3>Przydziel pojazd</h3>
      <p className="hint">
        Pojazdy w obecnym zestawie, także zajęte: zlecenie trafi na koniec ich kolejki (kolejność zmienisz w panelu pojazdu).
        Kolejność listy: szacowany przyjazd na załadunek (z odległości w linii prostej i z przerwami kierowcy, dokładny czas po
        wybraniu).
      </p>
      {fits.length === 0 && <p className="hint">Żaden pojazd w obecnym zestawie nie pasuje.</p>}
      <ul className="list">
        {fits.map(({ v, t, from, estArrival }) => (
          <li key={v.id}>
            <button
              className={['row', plan?.vehicleId === v.id ? 'active' : '', v.jobs.length === 0 ? 'free-now' : ''].join(' ')}
              disabled={aToB?.status !== 'ready' || queueBusy.includes(v.id)}
              onClick={() => planVehicle(v.id)}
            >
              <strong>
                {v.name}
                {t && ` + ${t.name}`} <small>{t ? trailerModel(t).name : vehicleModel(v).name}</small>
              </strong>
              <span>
                {v.jobs.length === 0 ? <span className="badge fit-ok">wolny teraz</span> : `w kolejce ${v.jobs.length} · wolny od ${fmtWhen(from.at, now)}, `}
                {from.atBase ? 'w bazie' : `okolice: ${from.locName}`}
                {t && t.id !== v.trailerId && ` · po podpięciu ${t.name}`}
              </span>
              <span className={estArrival > order.loadTo ? 'error' : ''}>
                ≈ na załadunku {fmtWhen(estArrival, now)}
                {estArrival > order.loadTo && ' (po oknie)'}
              </span>
              <span className="estimate">
                ≈ wynik {fmtMoney(order.price - estFuel(v, from))} (koszty jazdy ≈ {fmtMoney(estFuel(v, from))})
              </span>
            </button>
          </li>
        ))}
      </ul>
      {swaps.length > 0 && (
        <>
          <h3>Pasowałyby po przepięciu naczepy</h3>
          <ul className="list">
            {swaps.map((s) => (
              <SwapRow key={`${s.vehicleId}-${s.trailerId}`} {...s} />
            ))}
          </ul>
        </>
      )}
      {misfits.length > 0 && (
        <details className="misfits">
          <summary>Nie pasują ({misfits.length})</summary>
          <ul className="plain">
            {misfits.map(({ v, t, problem }) => (
              <li key={v.id}>
                <strong>{v.name}</strong> <span className="muted">{t ? `${t.name} ${trailerModel(t).name}` : vehicleModel(v).name}</span>
                <br />
                <span className="error">{problem}</span>
                {v.jobs.length > 0 && vehicleModel(v).cls === 'tractor' && <span className="muted"> · ma zadania, nie przepnie naczepy</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {toA?.status === 'loading' && <p>Wyznaczam dojazd do punktu A…</p>}
      {toA?.status === 'error' && <p className="error">Nie udało się wyznaczyć dojazdu: {toA.message}</p>}
      {preview && late && (
        <>
          <h3>Plan</h3>
          {preview.early && (
            <div className="depart">
              <span>Wyjazd:</span>
              <label>
                <input type="radio" checked={!onTime} onChange={() => setOnTime(false)} /> od razu
              </label>
              <label>
                <input type="radio" checked={onTime} onChange={() => setOnTime(true)} /> tak, żeby zdążyć (na miejscu {ARRIVE_EARLY_MS / 60_000} min przed
                oknem)
              </label>
            </div>
          )}
          {preview.early && onTime && (
            <p className="muted">
              Wyjazd {fmtWhen(jobDepartsAt(preview.job), now)}, do tego czasu {planned!.jobs.length ? 'stoi po poprzednim zadaniu' : 'stoi na miejscu'} (kierowca
              odpoczywa).
            </p>
          )}
          <PhaseList phases={preview.phases} now={now} preview />
          {fuel && (
            <dl>
              <dt>Stawka</dt>
              <dd>{fmtMoney(order.price)}</dd>
              <dt>Paliwo</dt>
              <dd>
                {fmtMoney(-fuel.cost)}{' '}
                <span className="muted">
                  ({fmtKm(toA!.status === 'ready' ? toA!.value.distanceM : 0)} dojazdu + {fmtKm(aToB!.status === 'ready' ? aToB!.value.distanceM : 0)}{' '}
                  kursu = {Math.round(fuel.km)} km, {Math.round(fuel.litres)} l)
                </span>
              </dd>
              {fuel.road > 0 && (
                <>
                  <dt>Drogi i serwis</dt>
                  <dd>
                    {fmtMoney(-fuel.road)} <span className="muted">(e-TOLL, opony, serwis)</span>
                  </dd>
                </>
              )}
              {latePenalty > 0 && (
                <>
                  <dt>Kara</dt>
                  <dd className="error">{fmtMoney(-latePenalty)} (spóźniony rozładunek)</dd>
                </>
              )}
              <dt>Wynik kursu</dt>
              <dd>
                <strong className={order.price - fuel.total - latePenalty < 0 ? 'money-minus' : 'money-plus'}>
                  {fmtMoney(order.price - fuel.total - latePenalty)}
                </strong>{' '}
                <span className="muted">bez kosztów stałych</span>
              </dd>
            </dl>
          )}
          {late.load && <p className="error">Pojazd nie zdąży na okno załadunku: zlecenie będzie spóźnione.</p>}
          {!late.load && late.delivery && <p className="error">Rozładunek po terminie.</p>}
          <div className="actions">
            <button className="primary" disabled={queueBusy.includes(planned!.id)} onClick={confirmPlan}>
              {planned!.jobs.length ? 'Dodaj do kolejki' : 'Wyślij'}
            </button>
          </div>
        </>
      )}
    </>
  )
}

/** Akcja asynchroniczna z komunikatem o błędzie (np. wyznaczanie trasy). */
function useAction() {
  const [state, setState] = useState<'idle' | 'loading' | { error: string }>('idle')
  const run = async (fn: () => Promise<void> | void) => {
    setState('loading')
    try {
      await fn()
      setState('idle')
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  return { loading: state === 'loading', error: typeof state === 'object' ? state.error : null, run }
}

/** Ciągnik + wolna naczepa: przepięcie od ręki albo dojazd po nią. */
function CoupleRow({ v, t, title }: { v: Vehicle; t: Trailer; title: ReactNode }) {
  const fetchTrailer = useGame((s) => s.fetchTrailer)
  const trailers = useGame((s) => s.trailers)
  const { loading, error, run } = useAction()
  const here = samePlace(v.pos, t.pos)
  const old = trailers.find((x) => x.id === v.trailerId)
  const where = t.atBase ? 'w bazie' : `okolice: ${t.locName}`
  const fuel = here ? null : fuelFor(v, !!v.trailerId, estRoadM(v.pos, t.pos))
  return (
    <li>
      <button className="row" disabled={loading} onClick={() => run(() => fetchTrailer(v.id, t.id))}>
        <strong>{title}</strong>
        <span>
          {here
            ? `podepnie od ręki (${where})`
            : `dojedzie po nią (${where}), ≈ ${fmtDuration(estDriveMs(v, v.pos, t.pos) / 1000)}, koszty jazdy ≈ ${fmtMoney(fuel!.total)}`}
          {old && ` · zostawi ${old.name} ${here ? 'tutaj' : 'na jej miejscu'}`}
        </span>
        {loading && <span>Wyznaczam trasę…</span>}
        {error && <span className="error">{error}</span>}
      </button>
    </li>
  )
}

function SwapRow({ vehicleId, trailerId }: { vehicleId: string; trailerId: string }) {
  const v = useGame((s) => s.vehicles.find((x) => x.id === vehicleId))
  const t = useGame((s) => s.trailers.find((x) => x.id === trailerId))
  const trailers = useGame((s) => s.trailers)
  if (!v || !t) return null
  const own = trailers.find((x) => x.id === v.trailerId)
  return (
    <CoupleRow
      v={v}
      t={t}
      title={
        <>
          {v.name} <small>{own ? `teraz ${own.name} ${trailerModel(own).name}` : 'solo'}</small> → {t.name}{' '}
          <small>{trailerModel(t).name}</small>
        </>
      }
    />
  )
}

/** Etapy zadania z godzinami; bieżący wyróżniony. */
function PhaseList({ phases, now, preview }: { phases: Phase[]; now: number; preview?: boolean }) {
  // Podgląd planu i zadanie czekające w kolejce nie mają jeszcze bieżącego etapu.
  const started = !preview && now >= phases[0].startAt
  const current = started ? phases.findIndex((p) => now < p.endAt) : -2
  return (
    <ol className="timeline">
      {phases.map((p, i) => {
        const done = started && (current === -1 || i < current)
        return (
          <li key={i} className={done ? 'done' : i === current ? 'current' : ''}>
            <span>{p.label}</span>
            <span className="muted">
              {p.kind === 'drive' && `${fmtKm(p.route.distanceM)}, `}
              {i === current ? `zostało ${fmtDuration((p.endAt - now) / 1000)} · do ${fmtWhen(p.endAt, now)}` : `${fmtDuration((p.endAt - p.startAt) / 1000)} · do ${fmtWhen(p.endAt, now)}`}
              <PhaseRests p={p} />
            </span>
          </li>
        )
      })}
    </ol>
  )
}

const NAMEPLATE_CLASS: Record<VehicleClass, string> = { van: 'bus', rigid: 'solówka', tractor: 'ciągnik' }

function VehicleDetails({ id }: { id: string }) {
  const now = useGameNow()
  const v = useGame((s) => s.vehicles.find((x) => x.id === id))
  const trailers = useGame((s) => s.trailers)
  const selectTrailer = useGame((s) => s.selectTrailer)
  const searchForVehicle = useGame((s) => s.searchForVehicle)
  if (!v) return null
  const view = vehicleView(v, now)
  const model = vehicleModel(v)
  const trailer = trailers.find((t) => t.id === v.trailerId) ?? null
  const cap = trailer ? trailerModel(trailer).capacity : model.capacity

  return (
    <div className="vpanel">
      {/* Tabliczka znamionowa: numer, rejestracja, marka, parametry, własność. */}
      <section className="nameplate">
        <div className="np-top">
          <span className="np-no">{v.name}</span>
          <span className="plate">{v.plate}</span>
          <span className="np-class" title={CLASS_NAMES[model.cls]}>{NAMEPLATE_CLASS[model.cls]}</span>
        </div>
        <div className="np-model">{unitMakeModel({ kind: 'vehicle', unit: v })}</div>
        <div className="muted small">
          {model.name}
          {trailer && (
            <>
              {' + '}
              <button className="link" onClick={() => selectTrailer(trailer.id)}>
                {trailer.name}
              </button>{' '}
              {trailerModel(trailer).name}
            </>
          )}
        </div>
        <div className="np-specs">
          {cap ? (
            <>
              <span>{BODY_NAMES[cap.body]}</span>
              <span>{fmtTons(cap.capacityKg)}</span>
              {cap.pallets > 0 && <span>{cap.pallets} pal.</span>}
            </>
          ) : (
            <span>bez naczepy</span>
          )}
          <span title={model.cls === 'tractor' ? (trailer ? 'z naczepą' : 'solo') : undefined}>{fuelL100(v, !!trailer)} l/100 km</span>
        </div>
        <details className="more np-own">
          <summary>
            <OwnershipShort u={{ kind: 'vehicle', unit: v }} />
          </summary>
          <Ownership u={{ kind: 'vehicle', unit: v }} compact />
        </details>
      </section>

      <section className="vp-status">
        <p className={`status status-${view.mode}`}>{view.label}</p>
        <div className="actions">
          <button onClick={() => searchForVehicle(v.id)} title="Giełda: oferty, które ten pojazd przewiezie, blisko miejsca, gdzie będzie wolny, z szacunkiem, czy zdąży">
            Szukaj ładunku
          </button>
          <ReturnToBase v={v} now={now} />
        </div>
      </section>

      <section>
        <h3 className="vp-title">Kierowca</h3>
        <VehicleDriver v={v} now={now} />
      </section>

      <section>
        {v.jobs.length > 0 ? (
          <JobQueue v={v} now={now} progress={view.jobProgress} />
        ) : (
          <>
            <h3 className="vp-title">Kolejka zadań</h3>
            <QueueSlots v={v} now={now} />
            <p className="hint small">Pusta. Wybierz zlecenie w „Moje zlecenia” albo poszukaj ładunku.</p>
          </>
        )}
      </section>
      {model.cls === 'tractor' && <TrailerPicker v={v} />}
    </div>
  )
}

/** Ile zleceń jest w kolejce pojazdu i ile pozwala dyspozytor (powrót do bazy się nie liczy). */
function QueueSlots({ v, now }: { v: Vehicle; now: number }) {
  const dispatcher = useGame((s) => s.dispatcher)
  const limit = queueLimit(dispatcher)
  if (limit === Infinity) return null
  const used = queueUsed(v, now)
  return (
    <p className={`small ${used >= limit ? 'error' : 'muted'}`}>
      Zlecenia w kolejce: {used}/{limit}
      {dispatcher ? '' : ' (bez dyspozytora jedno naraz; zatrudnisz go we Flota → Kierowcy)'}
      {used >= limit && '. Następne przydzielisz, gdy pojazd zacznie rozładunek.'}
    </p>
  )
}

/**
 * Kolejka zadań pojazdu. Zadania, które się jeszcze nie zaczęły, można przestawiać i zdejmować:
 * dojazdy liczą się wtedy od nowa (serwer tras), reszta etapów zostaje.
 */
function JobQueue({ v, now, progress }: { v: Vehicle; now: number; progress: number }) {
  const orders = useGame((s) => s.orders)
  const trailers = useGame((s) => s.trailers)
  const busy = useGame((s) => s.queueBusy.includes(v.id))
  const revealOrder = useGame((s) => s.revealOrder)
  const cancelJob = useGame((s) => s.cancelJob)
  const moveJob = useGame((s) => s.moveJob)
  const redirectJob = useGame((s) => s.redirectJob)
  const setJobDepart = useGame((s) => s.setJobDepart)
  const setJobRest = useGame((s) => s.setJobRest)
  const focusJob = useGame((s) => s.focusJob)
  const focused = useGame((s) => (s.selection?.kind === 'vehicle' ? s.selection.job : undefined))
  // Rozwinięte karty: przetrwają przeliczenie kolejki (zlecenie po id). Ostatnio rozwinięta jest wyróżniona na mapie.
  const [open, setOpen] = useState<string[]>([])
  const keep = firstMovable(v, now)
  const redirect = (i: number, o: Order | null) => {
    const cur = v.jobs[0]
    const curOrder = cur.orderId ? orders.find((x) => x.id === cur.orderId) : null
    const what = curOrder ? `zlecenie #${curOrder.no} (jeszcze bez ładunku)` : 'powrót do bazy'
    const msg =
      `Przekierować ${v.name}? Pojazd przerwie ${what} tam, gdzie jest, najpierw zrobi #${o?.no}, a potem wróci do przerwanego.` +
      (curOrder ? `
Sprawdź po zmianie, czy zdąży na okno załadunku #${curOrder.no}.` : '')
    if (confirm(msg)) redirectJob(v.id, i)
  }
  const remove = (i: number, o: Order | null) => {
    const started = i < keep
    const msg = started
      ? `Zdjąć trwające zadanie? Pojazd zatrzyma się tam, gdzie jest${o ? ', zlecenie wróci do „przyjęte”' : ''}.`
      : o
        ? `Zdjąć zlecenie #${o.no} z kolejki? Wróci do „przyjęte”.`
        : null
    if (!msg || confirm(msg)) cancelJob(v.id, i)
  }

  return (
    <>
      <h3 className="vp-title">
        Kolejka zadań <span className="count">{v.jobs.length}</span>
        {busy && <span className="muted small"> przeliczam dojazdy…</span>}
      </h3>
      <QueueSlots v={v} now={now} />
      <ol className="queue">
        {v.jobs.map((j, i) => {
          const o = j.orderId ? (orders.find((x) => x.id === j.orderId) ?? null) : null
          const late = o ? planLateness(o, j) : null
          const load = j.phases.find((p) => p.kind === 'load')
          const loaded = j.kind === 'order' && !!load && now >= load.startAt
          const started = i < keep
          const running = started && i === 0
          const key = jobKey(j)
          const expanded = open.includes(key)
          const toggle = () => {
            setOpen(expanded ? open.filter((k) => k !== key) : [...open, key])
            if (!expanded) focusJob(v.id, key)
            else if (focused === key) focusJob(v.id, null)
          }
          const km = j.phases.reduce((sum, p) => sum + (p.kind === 'drive' ? p.route.distanceM : 0), 0)
          const kind = o ? 'order' : j.kind === 'trailer' ? 'trailer' : 'base'
          return (
            <li
              key={`${j.orderId ?? j.kind}-${j.phases[0].startAt}`}
              className={['job-card', `job-${kind}`, running ? 'running' : '', focused === key ? 'focused' : '', late?.load || late?.delivery ? 'late' : ''].join(' ')}
            >
              <div className="job-head">
                <span className="job-no" title={running ? 'W trakcie' : `${i + 1}. w kolejce`}>
                  {kind === 'base' ? '⌂' : kind === 'trailer' ? '⇄' : i + 1}
                </span>
                <button className="job-title" onClick={toggle} title={expanded ? 'Zwiń' : 'Pokaż szczegóły'} aria-expanded={expanded}>
                  <strong>{o ? `${o.from.name} → ${o.to.name}` : jobTitle(j, trailers)}</strong>
                  <span className="job-sub">
                    {o ? `#${o.no} · ${o.cargo}, ${fmtTons(o.weightKg)}` : `${kind === 'base' ? 'pusty przejazd' : 'przepięcie naczepy'} · ${fmtKm(km)}`}
                  </span>
                </button>
                {o && <span className="job-price">{fmtMoney(o.price)}</span>}
                <span className="job-actions">
                  {!started && canRedirect(v, i, now) && (
                    <button
                      className="mini"
                      title="Zrób teraz (przekierowanie): pojazd przerwie bieżące zadanie, zrobi to zlecenie i wróci do przerwanego"
                      disabled={busy}
                      onClick={() => redirect(i, o)}
                    >
                      ⤒ teraz
                    </button>
                  )}
                  {!started && (
                    <>
                      <button className="mini" title="Wcześniej (dojazdy przeliczą się od nowa)" disabled={busy || i - 1 < keep} onClick={() => moveJob(v.id, i, -1)}>
                        ↑
                      </button>
                      <button className="mini" title="Później (dojazdy przeliczą się od nowa)" disabled={busy || i + 1 >= v.jobs.length} onClick={() => moveJob(v.id, i, 1)}>
                        ↓
                      </button>
                    </>
                  )}
                  {!loaded && (
                    <button className="mini" title="Zdejmij z kolejki" disabled={busy} onClick={() => remove(i, o)}>
                      ✕
                    </button>
                  )}
                </span>
              </div>
              {running && (
                <div className="job-now">
                  <span>{currentPhaseLabel(j, now)}</span>
                  <div className="progress">
                    <div style={{ width: `${progress * 100}%` }} />
                  </div>
                </div>
              )}
              <div className="job-times">
                <span>
                  <small>wyjazd</small>
                  {fmtWhen(jobDepartsAt(j), now)}
                </span>
                {load && (
                  <span>
                    <small>załadunek</small>
                    {fmtWhen(load.startAt, now)}
                  </span>
                )}
                <span>
                  <small>{kind === 'base' ? 'w bazie' : 'koniec'}</small>
                  {fmtWhen(kind === 'base' ? firstDrive(j).endAt : jobEndsAt(j), now)}
                </span>
                {kind === 'base' && j.restAtEnd && (
                  <span>
                    <small>odpoczynek do</small>
                    {fmtWhen(jobEndsAt(j), now)}
                  </span>
                )}
              </div>
              {late?.load && (
                <p className="job-warn">
                  ⚠ Nie zdąży na załadunek (okno do {fmtWhen(o!.loadTo, now)}).
                  {restBeforeLoad(j, now) && <span className="muted"> Przed załadunkiem: {restBeforeLoad(j, now)}.</span>}
                </p>
              )}
              {!late?.load && late?.delivery && <p className="job-warn">⚠ Rozładunek po terminie (do {fmtWhen(o!.deliverBy, now)}).</p>}
              <div className="job-foot">
                {!started && j.kind === 'order' ? (
                  <span
                    className="seg"
                    title="„Na czas”: pojazd stoi tam, gdzie skończył poprzednie zadanie (kierowca odpoczywa), i rusza tak, żeby być na załadunku przed oknem"
                  >
                    <span className="muted">wyjazd</span>
                    <button className={!j.departOnTime ? 'active' : ''} disabled={busy} onClick={() => void setJobDepart(v.id, i, false)}>
                      od razu
                    </button>
                    <button className={j.departOnTime ? 'active' : ''} disabled={busy} onClick={() => void setJobDepart(v.id, i, true)}>
                      na czas
                    </button>
                  </span>
                ) : !started && j.kind === 'return' ? (
                  <label
                    className="job-rest"
                    title="Po powrocie kierowca robi w bazie pełny odpoczynek dobowy (bus: sen 9 h) i dopiero potem rusza do następnego zadania"
                  >
                    <input type="checkbox" checked={!!j.restAtEnd} disabled={busy} onChange={(e) => void setJobRest(v.id, i, e.target.checked)} /> odpocznij w bazie
                  </label>
                ) : (
                  <span />
                )}
                <button className="job-more" onClick={toggle}>
                  {expanded ? 'zwiń ▴' : o ? 'szczegóły ▾' : 'etapy ▾'}
                </button>
              </div>
              {expanded && (
                <div className="job-details">
                  <PhaseList phases={j.phases} now={now} />
                  {o && (
                    <>
                      <OrderBody order={o} now={now} inQueue />
                      <button className="link" onClick={() => revealOrder(o.id)}>
                        Otwórz w „Moje zlecenia” →
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}

const jobTitle = (j: Job, trailers: Trailer[]) =>
  j.kind === 'trailer' ? `Jazda po naczepę ${trailers.find((t) => t.id === j.trailerId)?.name ?? ''}` : 'Powrót do bazy'

/** Co pojazd robi teraz w trwającym zadaniu (krótko, do karty). */
function currentPhaseLabel(j: Job, now: number): string {
  const p = j.phases.find((x) => now < x.endAt) ?? j.phases[j.phases.length - 1]
  return p.label
}

/** Odpoczynek wstawiony tuż przed załadunkiem (powód spóźnienia), z godzinami. */
function restBeforeLoad(j: Job, now: number): string | null {
  const i = j.phases.findIndex((p) => p.kind === 'load')
  const p = i > 0 ? j.phases[i - 1] : null
  return p?.kind === 'rest' ? `${p.label.toLowerCase()} (${fmtWhen(p.startAt, now)}–${fmtWhen(p.endAt, now)})` : null
}

/** Przycisk powrotu do bazy (w pasku akcji pojazdu); szacunek trasy i paliwa w podpowiedzi. */
function ReturnToBase({ v, now }: { v: Vehicle; now: number }) {
  const returnToBase = useGame((s) => s.returnToBase)
  const base = useGame((s) => s.base)
  const { loading, error, run } = useAction()
  const end = queueEnd(v, now)
  if (end.atBase) return null
  const fuel = fuelFor(v, !!end.trailerId, estRoadM(end.pos, base.pos))
  return (
    <>
      <button
        disabled={loading}
        onClick={() => run(() => returnToBase(v.id))}
        title={`Powrót do bazy${v.jobs.length ? ` po kolejce, z: ${end.locName}` : ''}: ≈ ${Math.round(fuel.km)} km, koszty jazdy ≈ ${fmtMoney(fuel.total)} (naliczane po dojeździe)`}
      >
        {loading ? 'Wyznaczam trasę…' : v.jobs.length ? '⌂ Po kolejce do bazy' : '⌂ Wróć do bazy'}
      </button>
      {error && <span className="error small">Nie udało się: {error}</span>}
    </>
  )
}

function TrailerPicker({ v }: { v: Vehicle }) {
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const setTrailer = useGame((s) => s.setTrailer)
  if (!isIdleTractor(v)) return null
  const free = trailers
    .filter((t) => isTrailerFree(t, vehicles))
    .sort((a, b) => estDriveMs(v, v.pos, a.pos) - estDriveMs(v, v.pos, b.pos))
  return (
    <>
      <h3>Zmień naczepę</h3>
      <ul className="list">
        {v.trailerId && v.atBase && (
          <li>
            <button className="row" onClick={() => setTrailer(v.id, null)}>
              <strong>Odepnij naczepę</strong>
              <span>zostanie w bazie, ciągnik jedzie solo</span>
            </button>
          </li>
        )}
        {free.map((t) => (
          <CoupleRow
            key={t.id}
            v={v}
            t={t}
            title={
              <>
                {t.name} <small>{trailerModel(t).name}</small> <small className="muted">{trailerCapText(t)}</small>
              </>
            }
          />
        ))}
      </ul>
      {free.length === 0 && <p className="hint">Brak wolnych naczep.</p>}
    </>
  )
}

function TrailerDetails({ id }: { id: string }) {
  const t = useGame((s) => s.trailers.find((x) => x.id === id))
  const vehicles = useGame((s) => s.vehicles)
  const selectVehicle = useGame((s) => s.selectVehicle)
  const setTrailer = useGame((s) => s.setTrailer)
  if (!t) return null
  const st = trailerStatus(t, vehicles)
  const owner = vehicles.find((v) => v.id === t.vehicleId)
  const free = isTrailerFree(t, vehicles)
  const tractors = vehicles
    .filter(isIdleTractor)
    .sort((a, b) => estDriveMs(a, a.pos, t.pos) - estDriveMs(b, b.pos, t.pos))
  return (
    <section className="card">
      <h2>
        {t.name} <span className="plate">{t.plate}</span>
      </h2>
      <p>
        {unitMakeModel({ kind: 'trailer', unit: t })}
        <br />
        {trailerModel(t).name}
        <br />
        <span className="muted">{trailerCapText(t)}</span>
      </p>
      <p className={`status status-${st.tone}`}>
        {owner ? (
          <>
            podpięta do{' '}
            <button className="link" onClick={() => selectVehicle(owner.id)}>
              {owner.name}
            </button>
            {owner.jobs.length > 0 && ' (w trasie)'}
          </>
        ) : (
          st.text
        )}
      </p>
      {owner && (
        <>
          <div className="actions">
            <button disabled={!isIdleTractor(owner) || !owner.atBase} onClick={() => setTrailer(owner.id, null)}>
              Odepnij
            </button>
          </div>
          <p className="muted">
            {owner.jobs.length > 0
              ? `${owner.name} ma zadania w kolejce: odepnij po ich zakończeniu.`
              : !owner.atBase
                ? 'Odpiąć można na razie tylko w bazie.'
                : `Naczepa zostanie wolna w bazie, ${owner.name} będzie solo.`}
          </p>
        </>
      )}
      {free && (
        <>
          <h3>Podepnij do ciągnika</h3>
          <ul className="list">
            {tractors.map((v) => (
              <CoupleRow
                key={v.id}
                v={v}
                t={t}
                title={
                  <>
                    {v.name} <small>{v.atBase ? 'w bazie' : `okolice: ${v.locName}`}</small>
                  </>
                }
              />
            ))}
          </ul>
          {tractors.length === 0 && <p className="hint">Brak ciągników bez zadań. Zmienić naczepę może tylko ciągnik z pustą kolejką.</p>}
        </>
      )}
      <Ownership u={{ kind: 'trailer', unit: t }} />
    </section>
  )
}

function BaseDetails() {
  const base = useGame((s) => s.base)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const select = useGame((s) => s.selectVehicle)
  const here = vehicles.filter((v) => v.atBase && v.jobs.length === 0)
  const selectTrailer = useGame((s) => s.selectTrailer)
  const freeTrailers = trailers.filter((t) => t.atBase && isTrailerFree(t, vehicles))
  return (
    <section className="card">
      <h2>Baza {base.name}</h2>
      <h3>Pojazdy w bazie</h3>
      {here.length === 0 && <p className="hint">Brak.</p>}
      <ul className="list">
        {here.map((v) => (
          <li key={v.id}>
            <button className="row" onClick={() => select(v.id)}>
              <strong>{v.name}</strong>
              <span>{unitText(v, trailers)}</span>
            </button>
          </li>
        ))}
      </ul>
      <h3>Wolne naczepy</h3>
      {freeTrailers.length === 0 && <p className="hint">Brak.</p>}
      <ul className="list">
        {freeTrailers.map((t) => (
          <li key={t.id}>
            <button className="row" onClick={() => selectTrailer(t.id)}>
              <strong>
                {t.name} <small>{trailerModel(t).name}</small>
              </strong>
              <span>{trailerCapText(t)}</span>
            </button>
          </li>
        ))}
      </ul>
      <PlatePrefixSetting />
    </section>
  )
}

function EventLog() {
  const events = useGame((s) => s.events)
  if (events.length === 0) return null
  return (
    <section className="events">
      <h2>Zdarzenia</h2>
      <ul className="plain">
        {events.slice(0, 20).map((e, i) => (
          <li key={i} className={e.warn ? 'warn' : e.important ? 'important' : ''}>
            <time>{fmtDateTime(e.at)}</time> {e.text}
          </li>
        ))}
      </ul>
    </section>
  )
}
