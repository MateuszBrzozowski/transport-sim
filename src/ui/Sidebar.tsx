import { useState } from 'react'
import { cancelTerms, findJob, lateness, orderStage, planLateness } from '../sim/contract'
import { buildPhases, jobEndsAt, queueEnd, vehicleView } from '../sim/job'
import { REACH_NAMES, isOnMarket, offerById } from '../sim/market'
import type { Job, Offer, Order, Phase, Vehicle } from '../sim/types'
import { CLASS_NAMES, dispatchOptions, routeFor, trailerModel, vehicleModel } from '../sim/vehicles'
import { BODY_NAMES } from '../sim/vehicles'
import { useGame, useGameNow } from '../store/game'
import { LateBadges, StageBadge, bodiesText, capText, cargoText, unitText } from './common'
import { fmtDateTime, fmtDuration, fmtKm, fmtTime, fmtTons, fmtWhen, fmtWindow } from './format'

export function Sidebar() {
  const selection = useGame((s) => s.selection)
  return (
    <aside className="sidebar">
      {selection?.kind === 'offer' && <OfferDetails id={selection.id} />}
      {selection?.kind === 'order' && <OrderDetails id={selection.id} />}
      {selection?.kind === 'vehicle' && <VehicleDetails id={selection.id} />}
      {selection?.kind === 'base' && <BaseDetails />}
      {!selection && <p className="hint">Wybierz ofertę z giełdy, swoje zlecenie albo pojazd.</p>}
      <EventLog />
    </aside>
  )
}

/** Wspólne informacje o ofercie i zleceniu. */
function OfferInfo({ o, now }: { o: Offer; now: number }) {
  const plan = useGame((s) => s.plan)
  const aToB = plan?.orderId === o.id ? plan.aToB : null
  return (
    <dl>
      <dt>Towar</dt>
      <dd>{cargoText(o)}</dd>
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
  const take = useGame((s) => s.takeOffer)
  const offer = offerById(seed, id)
  if (mine) return <OrderDetails id={id} />
  if (!offer) return null
  const onMarket = isOnMarket(offer, now)
  const fitting = dispatchOptions(offer, vehicles, trailers, now).filter((x) => !x.problem)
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
      </div>
    </section>
  )
}

function OrderDetails({ id }: { id: string }) {
  const now = useGameNow()
  const order = useGame((s) => s.orders.find((o) => o.id === id))
  const vehicles = useGame((s) => s.vehicles)
  if (!order) return null
  const stage = orderStage(order, vehicles, now)
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null

  return (
    <section className="card">
      <h2>
        Zlecenie #{order.no}: {order.from.name} → {order.to.name}
      </h2>
      <p>
        <StageBadge stage={stage} /> <LateBadges late={lateness(order, vehicles, now)} order={order} />
      </p>
      <OfferInfo o={order} now={now} />
      {order.status === 'accepted' && <Assign order={order} now={now} />}
      {found && (
        <>
          <h3>
            {found.vehicle.name}
            {found.jobIndex > 0 && <span className="muted"> · w kolejce, start {fmtWhen(found.job.phases[0].startAt, now)}</span>}
          </h3>
          <PhaseList phases={found.job.phases} now={now} />
        </>
      )}
      {order.status === 'done' && <p className="muted">Dostarczone {order.doneAt && fmtDateTime(order.doneAt)}.</p>}
      <OrderActions order={order} now={now} />
    </section>
  )
}

function OrderActions({ order, now }: { order: Order; now: number }) {
  const vehicles = useGame((s) => s.vehicles)
  const unassign = useGame((s) => s.unassign)
  const cancel = useGame((s) => s.cancelOrder)
  const terms = cancelTerms(order, vehicles, now)
  if (!terms.allowed) return null
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null
  const later = found ? found.vehicle.jobs.length - found.jobIndex - 1 : 0
  const onCancel = () => {
    const msg = terms.free
      ? 'Zrezygnować ze zlecenia? Wróci na giełdę, bez kosztów.'
      : 'Termin darmowej rezygnacji minął. Rezygnacja oznacza dużą karę. Na pewno?'
    if (confirm(msg)) cancel(order.id)
  }
  return (
    <>
      <div className="actions">
        {found && (
          <button
            onClick={() =>
              (later === 0 || confirm(`Z kolejki ${found.vehicle.name} zejdą też ${later} kolejne zadania. Dalej?`)) && unassign(order.id)
            }
          >
            Cofnij przydział
          </button>
        )}
        <button className={terms.free ? '' : 'danger'} onClick={onCancel}>
          {terms.free ? 'Zrezygnuj' : 'Zrezygnuj (kara)'}
        </button>
      </div>
      <p className="muted">
        {terms.free ? `Rezygnacja bez kosztów do ${fmtWhen(order.freeCancelUntil, now)}.` : 'Darmowa rezygnacja minęła: tylko z karą.'}
      </p>
    </>
  )
}

/** Wybór pojazdu i podgląd planu dla przyjętego zlecenia. */
function Assign({ order, now }: { order: Order; now: number }) {
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const plan = useGame((s) => s.plan)
  const planVehicle = useGame((s) => s.planVehicle)
  const confirmPlan = useGame((s) => s.confirmPlan)
  const aToB = plan?.orderId === order.id ? plan.aToB : null
  const toA = plan?.orderId === order.id ? plan.toA : null

  const options = dispatchOptions(order, vehicles, trailers, now)
    .map((opt) => ({ ...opt, v: vehicles.find((x) => x.id === opt.vehicleId)!, t: trailers.find((x) => x.id === opt.trailerId) ?? null }))
    .sort((x, y) => Number(!!x.problem) - Number(!!y.problem) || x.estArrival - y.estArrival)

  const planned = vehicles.find((x) => x.id === plan?.vehicleId)
  let preview: { phases: Phase[]; job: Job } | null = null
  if (planned && toA?.status === 'ready' && aToB?.status === 'ready') {
    const from = queueEnd(planned, now)
    const phases = buildPhases(from.at, from.pos, [
      { kind: 'drive', label: `Dojazd do: ${order.from.name}`, route: routeFor(planned, toA.value) },
      { kind: 'wait', label: 'Oczekiwanie na okno załadunku', until: order.loadFrom },
      { kind: 'load', label: `Załadunek: ${order.from.name}`, durationS: order.loadS },
      { kind: 'drive', label: `Transport do: ${order.to.name}`, route: routeFor(planned, aToB.value) },
      { kind: 'unload', label: `Rozładunek: ${order.to.name}`, durationS: order.unloadS },
    ])
    preview = { phases, job: { kind: 'order', orderId: order.id, phases, endPlaceName: order.to.name } }
  }
  const late = preview ? planLateness(order, preview.job) : null

  return (
    <>
      <h3>Przydziel pojazd</h3>
      <ul className="list">
        {options.map(({ v, t, trailerId, problem, from, estArrival }) => (
          <li key={`${v.id}-${trailerId}`}>
            <button
              className={plan?.vehicleId === v.id && plan.trailerId === trailerId ? 'row active' : 'row'}
              disabled={aToB?.status !== 'ready' || !!problem}
              onClick={() => planVehicle(v.id, trailerId)}
            >
              <strong>
                {v.name}
                {t && ` + ${t.name}`} <small>{t ? trailerModel(t).name : vehicleModel(v).name}</small>
              </strong>
              {problem ? (
                <span className="error">{problem}</span>
              ) : (
                <>
                  <span>
                    {v.jobs.length === 0 ? 'wolny teraz' : `wolny od ${fmtWhen(from.at, now)}`},{' '}
                    {from.atBase ? 'w bazie' : `okolice: ${from.locName}`}
                    {t && t.id !== v.trailerId && ' · podepnie naczepę w bazie'}
                  </span>
                  <span className={estArrival > order.loadTo ? 'error' : ''}>
                    ≈ na załadunku {fmtWhen(estArrival, now)}
                    {estArrival > order.loadTo && ' (po oknie)'}
                  </span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
      {toA?.status === 'loading' && <p>Wyznaczam dojazd do punktu A…</p>}
      {toA?.status === 'error' && <p className="error">Nie udało się wyznaczyć dojazdu: {toA.message}</p>}
      {preview && late && (
        <>
          <h3>Plan</h3>
          <PhaseList phases={preview.phases} now={now} preview />
          {late.load && <p className="error">Pojazd nie zdąży na okno załadunku: zlecenie będzie spóźnione.</p>}
          {!late.load && late.delivery && <p className="error">Rozładunek po terminie.</p>}
          <div className="actions">
            <button className="primary" onClick={confirmPlan}>
              {planned!.jobs.length ? 'Dodaj do kolejki' : 'Wyślij'}
            </button>
          </div>
        </>
      )}
    </>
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
              {i === current ? `zostało ${fmtDuration((p.endAt - now) / 1000)}` : `${fmtDuration((p.endAt - p.startAt) / 1000)} · do ${fmtTime(p.endAt)}`}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

function VehicleDetails({ id }: { id: string }) {
  const now = useGameNow()
  const v = useGame((s) => s.vehicles.find((x) => x.id === id))
  const orders = useGame((s) => s.orders)
  const trailers = useGame((s) => s.trailers)
  const selectOrder = useGame((s) => s.selectOrder)
  if (!v) return null
  const view = vehicleView(v, now)
  const model = vehicleModel(v)
  const trailer = trailers.find((t) => t.id === v.trailerId) ?? null
  const jobTitle = (j: Job) => {
    const o = orders.find((x) => x.id === j.orderId)
    return o ? `Zlecenie #${o.no}: ${o.from.name} → ${o.to.name}` : 'Powrót do bazy'
  }

  return (
    <section className="card">
      <h2>{v.name}</h2>
      <p>
        {model.name}
        {model.cls !== 'tractor' && ` (${CLASS_NAMES[model.cls]})`}
        {trailer && ` + ${trailer.name} ${trailerModel(trailer).name}`}
        <br />
        <span className="muted">
          {capText(v, trailer)} · spalanie {model.fuelL100} l/100 km{model.cls === 'tractor' && ' (solo)'}
        </span>
      </p>
      <p className={`status status-${view.mode}`}>{view.label}</p>
      {v.jobs.map((j, i) => (
        <div key={i} className="job">
          <h3>
            {j.orderId ? (
              <button className="link" onClick={() => selectOrder(j.orderId!)}>
                {jobTitle(j)}
              </button>
            ) : (
              jobTitle(j)
            )}
            {i > 0 && <span className="muted"> · start {fmtWhen(j.phases[0].startAt, now)}</span>}
          </h3>
          {i === 0 ? (
            <>
              <div className="progress">
                <div style={{ width: `${view.jobProgress * 100}%` }} />
              </div>
              <PhaseList phases={j.phases} now={now} />
            </>
          ) : (
            <p className="muted">koniec {fmtWhen(jobEndsAt(j), now)}</p>
          )}
        </div>
      ))}
      {v.jobs.length === 0 && <p className="hint">Wybierz zlecenie w „Moje zlecenia”, żeby przydzielić pojazd.</p>}
      {vehicleModel(v).cls === 'tractor' && v.atBase && v.jobs.length === 0 && <TrailerPicker v={v} />}
      <ReturnToBase v={v} now={now} />
    </section>
  )
}

function ReturnToBase({ v, now }: { v: Vehicle; now: number }) {
  const returnToBase = useGame((s) => s.returnToBase)
  const [state, setState] = useState<'idle' | 'loading' | string>('idle')
  if (queueEnd(v, now).atBase) return null
  return (
    <>
      <div className="actions">
        <button
          disabled={state === 'loading'}
          onClick={async () => {
            setState('loading')
            try {
              await returnToBase(v.id)
              setState('idle')
            } catch (e) {
              setState(e instanceof Error ? e.message : String(e))
            }
          }}
        >
          {state === 'loading' ? 'Wyznaczam trasę…' : v.jobs.length ? 'Po kolejce wróć do bazy' : 'Wróć do bazy'}
        </button>
      </div>
      {state !== 'idle' && state !== 'loading' && <p className="error">Nie udało się: {state}</p>}
    </>
  )
}

function TrailerPicker({ v }: { v: Vehicle }) {
  const trailers = useGame((s) => s.trailers)
  const setTrailer = useGame((s) => s.setTrailer)
  const free = trailers.filter((t) => t.atBase && !t.vehicleId)
  return (
    <>
      <h3>Naczepa</h3>
      <ul className="list">
        {v.trailerId && (
          <li>
            <button className="row" onClick={() => setTrailer(v.id, null)}>
              <strong>Odepnij naczepę</strong>
            </button>
          </li>
        )}
        {free.map((t) => (
          <li key={t.id}>
            <button className="row" onClick={() => setTrailer(v.id, t.id)}>
              <strong>
                Podepnij {t.name} <small>{trailerModel(t).name}</small>
              </strong>
              <span>{capText(v, t)}</span>
            </button>
          </li>
        ))}
      </ul>
      {free.length === 0 && <p className="hint">W bazie nie ma wolnych naczep.</p>}
    </>
  )
}

function BaseDetails() {
  const base = useGame((s) => s.base)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const select = useGame((s) => s.selectVehicle)
  const here = vehicles.filter((v) => v.atBase && v.jobs.length === 0)
  const freeTrailers = trailers.filter((t) => t.atBase && !t.vehicleId)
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
      <ul className="plain">
        {freeTrailers.map((t) => (
          <li key={t.id}>
            <strong>{t.name}</strong> {trailerModel(t).name} ({BODY_NAMES[trailerModel(t).capacity.body]},{' '}
            {fmtTons(trailerModel(t).capacity.capacityKg)})
          </li>
        ))}
      </ul>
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
