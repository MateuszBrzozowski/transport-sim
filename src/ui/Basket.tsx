import { useState } from 'react'
import { fetchRoute } from '../routing/osrm'
import { type Chain, type ChainStep, chainLegs, isTight, legKey, planChain } from '../sim/chain'
import { haversineM } from '../sim/geo'
import { queueRefusal } from '../sim/dispatcher'
import { hosAt, queueEnd } from '../sim/job'
import { isOnMarket, offerById } from '../sim/market'
import type { Offer, Route } from '../sim/types'
import { vehicleModel } from '../sim/vehicles'
import { useGame } from '../store/game'
import { DataTable, type Column } from './DataTable'
import { Filters, cargoText, unitText } from './common'
import { countOf, fmtDuration, fmtMoney, fmtWhen, fmtWindow, plural } from './format'

/** Przycisk „do koszyka” przy ofercie (nic nie bierze z giełdy). */
export function BasketToggle({ id, label }: { id: string; label?: boolean }) {
  const inBasket = useGame((s) => s.basket.includes(id))
  const toggle = useGame((s) => s.toggleBasket)
  return (
    <button
      className={inBasket ? 'basket-btn in' : 'basket-btn'}
      title={inBasket ? 'Usuń z koszyka' : 'Dodaj do koszyka (do planowania, nic nie bierze z giełdy)'}
      onClick={(e) => {
        e.stopPropagation()
        toggle(id)
      }}
    >
      {inBasket ? '✓' : '+'}
      {label && (inBasket ? ' W koszyku' : ' Do koszyka')}
    </button>
  )
}

/** Miejscowość w koszyku i w moich zleceniach: klik przenosi na giełdę i szuka załadunków w niej i w okolicy. */
export function TownLink({ name, onTown }: { name: string; onTown: (town: string) => void }) {
  return (
    <button
      className="link town"
      title={`Szukaj na giełdzie załadunków w okolicach: ${name}`}
      onClick={(e) => {
        e.stopPropagation()
        onTown(name)
      }}
    >
      {name}
    </button>
  )
}


type Row = { id: string; offer: Offer | null; step: ChainStep | null; state: 'market' | 'taken' | 'gone' }

/** Koszyk: oferty odłożone z giełdy i szacunkowy plan dnia jednego pojazdu. */
export function BasketTab({ now, onTown }: { now: number; onTown: (town: string) => void }) {
  const seed = useGame((s) => s.seed)
  const basket = useGame((s) => s.basket)
  const orders = useGame((s) => s.orders)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const drivers = useGame((s) => s.drivers)
  const vehicleId = useGame((s) => s.basketVehicleId)
  const selection = useGame((s) => s.selection)
  const queueBusy = useGame((s) => s.queueBusy)
  const dispatcher = useGame((s) => s.dispatcher)
  const onTime = useGame((s) => s.departOnTime)
  const setOnTime = useGame((s) => s.setDepartOnTime)
  const { setBasketVehicle, moveInBasket, sortBasket, clearBasket, takeBasket, queueBasket, toggleBasket, selectOffer, selectOrder } = useGame.getState()
  /** Trasy z serwera po „Sprawdź dokładnie” (klucz `legKey`); powtórne pytania idą z pamięci `fetchRoute`. */
  const [routes, setRoutes] = useState<Record<string, Route>>({})
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)

  const v = vehicles.find((x) => x.id === vehicleId) ?? null
  const offerOf = (id: string): Offer | null => orders.find((o) => o.id === id) ?? offerById(seed, id)
  const stateOf = (id: string, o: Offer | null): Row['state'] =>
    orders.some((x) => x.id === id) ? 'taken' : o && isOnMarket(o, now) ? 'market' : 'gone'

  // Plan liczymy z ofert, które da się jeszcze wziąć (albo już wziętych), w kolejności z koszyka.
  const live = basket.map((id) => ({ id, offer: offerOf(id) })).filter((x) => x.offer && stateOf(x.id, x.offer) !== 'gone')
  let chain: Chain | null = null
  if (v) {
    const start = queueEnd(v, now)
    const trailer = trailers.find((t) => t.id === start.trailerId) ?? null
    const driver = drivers.find((d) => d.vehicleId === v.id)
    const hos = driver ? hosAt(driver.hos, v.jobs, start.at) : null
    chain = planChain(v, trailer, start, live.map((x) => x.offer!), hos, onTime, (a, b) => routes[legKey(a, b)] ?? null)
  }
  // Odcinki planu bez prawdziwej trasy (po zmianie kolejności albo pojazdu dochodzą nowe).
  const missing = v && chain ? chainLegs(queueEnd(v, now).pos, chain).filter(([a, b]) => !routes[legKey(a, b)]) : []
  const exact = !!chain && chain.steps.some((s) => !s.problem) && !missing.length
  const checkExact = async () => {
    const legs = missing
    let done = 0
    setCheckError(null)
    setChecking({ done, total: legs.length })
    try {
      await Promise.all(
        legs.map(([a, b]) =>
          fetchRoute(a, b).then((r) => {
            done++
            setRoutes((prev) => ({ ...prev, [legKey(a, b)]: r }))
            setChecking({ done, total: legs.length })
          }),
        ),
      )
    } catch (e) {
      setCheckError(e instanceof Error ? e.message : String(e))
    } finally {
      setChecking(null)
    }
  }
  const stepOf = (id: string) => chain?.steps.find((s) => s.offer.id === id) ?? null
  const rows: Row[] = basket.map((id) => {
    const offer = offerOf(id)
    return { id, offer, step: stepOf(id), state: stateOf(id, offer) }
  })
  const takeable = rows.filter((r) => r.state === 'market').length
  // Do kolejki: oferty z giełdy i wzięte, jeszcze bez pojazdu.
  const queueable = rows.filter((r) => r.state === 'market' || (r.state === 'taken' && orders.find((o) => o.id === r.id)?.status === 'accepted'))
  const busy = !!v && queueBusy.includes(v.id)
  const problem = chain?.steps.find((s) => s.problem && queueable.some((r) => r.id === s.offer.id))
  const hasDriver = !!v && drivers.some((d) => d.vehicleId === v.id)
  const queueBlock = !v
    ? 'Wybierz pojazd'
    : !hasDriver
      ? `${v.name} nie ma kierowcy`
      : busy
        ? 'Przeliczam trasy…'
        : problem
          ? `#${problem.offer.no}: ${problem.problem}`
          : !queueable.length
            ? 'Brak zleceń do dodania'
            : queueRefusal(v, dispatcher, now, queueable.length)
  const lateCount = chain?.steps.filter((s) => !s.problem && (s.lateLoad || s.lateDelivery) && queueable.some((r) => r.id === s.offer.id)).length ?? 0
  const queueAll = () => {
    const late = lateCount ? `
Uwaga: wg szacunku ${plural(lateCount, 'spóźni', 'spóźnią', 'spóźni')} się ${countOf(lateCount, 'zlecenie', 'zlecenia', 'zleceń')}.` : ''
    const take = takeable ? `Wziąć z giełdy ${countOf(takeable, 'zlecenie', 'zlecenia', 'zleceń')} i dodać` : 'Dodać'
    if (confirm(`${take} ${countOf(queueable.length, 'zlecenie', 'zlecenia', 'zleceń')} do kolejki ${v!.name} w tej kolejności?${late}`)) void queueBasket()
  }

  const columns: Column<Row>[] = [
    {
      key: 'order',
      label: '',
      render: (r) => (
        <span className="nowrap" onClick={(e) => e.stopPropagation()}>
          <button className="mini" title="Wyżej" onClick={() => moveInBasket(r.id, -1)}>
            ↑
          </button>
          <button className="mini" title="Niżej" onClick={() => moveInBasket(r.id, 1)}>
            ↓
          </button>
        </span>
      ),
    },
    { key: 'no', label: 'Nr', render: (r) => (r.offer ? `#${r.offer.no}` : '–') },
    {
      key: 'from',
      label: 'Załadunek',
      render: (r) =>
        r.offer && (
          <>
            <TownLink name={r.offer.from.name} onTown={onTown} />
            <div className="sub">{fmtWindow(r.offer.loadFrom, r.offer.loadTo, now)}</div>
          </>
        ),
    },
    {
      key: 'to',
      label: 'Rozładunek',
      render: (r) =>
        r.offer && (
          <>
            <TownLink name={r.offer.to.name} onTown={onTown} />
            <div className="sub">do {fmtWhen(r.offer.deliverBy, now)}</div>
          </>
        ),
    },
    { key: 'cargo', label: 'Towar', render: (r) => r.offer && <span className="sub">{cargoText(r.offer)}</span> },
    {
      key: 'empty',
      label: 'Pusty dojazd',
      render: (r) => (r.step && !r.step.problem ? `${r.step.exact ? '' : '≈ '}${Math.round(r.step.emptyM / 1000)} km` : '–'),
      align: 'right',
    },
    {
      key: 'arrive',
      label: 'Na załadunku',
      render: (r) => {
        const s = r.step
        if (!s) return '–'
        if (s.problem) return <span className="error">{s.problem}</span>
        return (
          <span className={s.lateLoad ? 'error' : ''}>
            ≈ {fmtWhen(s.loadStart, now)}
            {s.holdMs > 10 * 60_000 && <div className="sub">wyjazd {fmtWhen(s.departAt, now)}</div>}
            {s.waitMs > 10 * 60_000 && <div className="sub">czeka {fmtDuration(s.waitMs / 1000)}</div>}
            {s.restMs > 0 && <div className="sub">przerwy kierowcy {fmtDuration(s.restMs / 1000)}</div>}
            {s.lateLoad && <div className="sub">po oknie</div>}
            {isTight(s.offer.loadTo - s.loadStart) && (
              <div className="sub tight" title="Szacunek z linii prostej; dokładne trasy mogą wyjść dłuższe">
                na styk: zapas {fmtDuration((s.offer.loadTo - s.loadStart) / 1000)}
              </div>
            )}
          </span>
        )
      },
    },
    {
      key: 'unload',
      label: 'Rozładunek ≈',
      render: (r) => {
        const s = r.step
        if (!s || s.problem) return '–'
        return (
          <span className={s.lateDelivery ? 'error' : ''}>
            {fmtWhen(s.unloadStart, now)}
            {s.lateDelivery && <div className="sub">po terminie, kara {fmtMoney(s.penalty)}</div>}
            {isTight(s.offer.deliverBy - s.unloadStart) && (
              <div className="sub tight" title="Szacunek z linii prostej; dokładne trasy mogą wyjść dłuższe">
                na styk: zapas {fmtDuration((s.offer.deliverBy - s.unloadStart) / 1000)}
              </div>
            )}
          </span>
        )
      },
    },
    { key: 'price', label: 'Stawka', render: (r) => (r.offer ? fmtMoney(r.offer.price) : '–'), align: 'right' },
    {
      key: 'fuel',
      label: 'Koszty jazdy',
      render: (r) =>
        r.step && !r.step.problem ? (
          <span className="sub" title={`Paliwo ${fmtMoney(r.step.fuel.cost)}, drogi i serwis ${fmtMoney(r.step.fuel.road)}`}>
            {fmtMoney(-r.step.fuel.total)}
          </span>
        ) : (
          '–'
        ),
      align: 'right',
    },
    {
      key: 'profit',
      label: 'Wynik',
      render: (r) =>
        r.step && !r.step.problem ? (
          <strong className={r.step.profit < 0 ? 'money-minus' : 'money-plus'}>{fmtMoney(r.step.profit)}</strong>
        ) : (
          '–'
        ),
      align: 'right',
    },
    {
      key: 'state',
      label: 'Giełda',
      render: (r) =>
        r.state === 'taken' ? (
          <span className="badge stage-done">wzięte</span>
        ) : r.state === 'gone' ? (
          <span className="badge warn">zniknęła</span>
        ) : (
          <span className={r.offer!.expiresAt - now < 15 * 60_000 ? 'error' : 'sub'}>
            jeszcze {fmtDuration((r.offer!.expiresAt - now) / 1000)}
          </span>
        ),
    },
    {
      key: 'remove',
      label: '',
      render: (r) => (
        <button
          className="mini"
          title="Usuń z koszyka"
          onClick={(e) => {
            e.stopPropagation()
            toggleBasket(r.id)
          }}
        >
          ✕
        </button>
      ),
    },
  ]

  return (
    <>
      <Filters>
        <label>
          Plan dla{' '}
          <select value={vehicleId ?? ''} onChange={(e) => setBasketVehicle(e.target.value || null)}>
            <option value="">wybierz pojazd…</option>
            {vehicles.map((x) => {
              const end = queueEnd(x, now)
              return (
                <option key={x.id} value={x.id}>
                  {x.name}: {unitText(x, trailers)} · {x.jobs.length ? `wolny od ${fmtWhen(end.at, now)}, ${end.locName}` : 'wolny teraz'}
                </option>
              )
            })}
          </select>
        </label>
        <span className="depart" title="Jak przy ręcznym przydziale; zapamiętany wybór">
          Wyjazd:
          <label>
            <input type="radio" checked={!onTime} onChange={() => setOnTime(false)} /> od razu
          </label>
          <label>
            <input type="radio" checked={onTime} onChange={() => setOnTime(true)} /> tak, żeby zdążyć
          </label>
        </span>
        <button onClick={sortBasket} disabled={basket.length < 2}>
          Ułóż wg załadunku
        </button>
        <button
          onClick={() => void checkExact()}
          disabled={!missing.length || !!checking}
          title={
            exact
              ? 'Plan liczony z prawdziwych tras'
              : `Pyta serwer tras o ${countOf(missing.length, 'odcinek', 'odcinki', 'odcinków')} planu (ok. ${Math.ceil(missing.length * 1.1)} s) i liczy czasy dokładnie, jak przy dodaniu do kolejki`
          }
        >
          {checking ? `Sprawdzam trasy ${checking.done}/${checking.total}…` : exact ? '✓ Dokładne trasy' : 'Sprawdź dokładnie'}
        </button>
        {checkError && <span className="error">Serwer tras: {checkError}</span>}
        <button className="ghost" onClick={clearBasket} disabled={!basket.length}>
          Wyczyść
        </button>
        <button
          className="primary"
          disabled={!takeable}
          onClick={() => confirm(`Wziąć z giełdy ${countOf(takeable, 'zlecenie', 'zlecenia', 'zleceń')} z koszyka?`) && takeBasket()}
          title="Bierze zlecenia z giełdy; pojazd przydzielasz potem w „Moje zlecenia” albo drugim przyciskiem"
        >
          Weź wszystkie ({takeable})
        </button>
        <button
          className="primary"
          disabled={!!queueBlock}
          onClick={queueAll}
          title={queueBlock ?? `Bierze z giełdy i dopisuje na koniec kolejki ${v?.name} w kolejności z koszyka (dokładne trasy z serwera)`}
        >
          {busy ? 'Dodaję do kolejki…' : `Weź i dodaj do kolejki${v ? ` ${v.name}` : ''} (${queueable.length})`}
        </button>
      </Filters>
      {v && chain && live.length > 0 && <Summary chain={chain} now={now} start={queueEnd(v, now)} vehicleName={`${v.name}: ${vehicleModel(v).name}`} exact={exact} />}
      {!v && basket.length > 0 && <p className="hint pad">Wybierz pojazd, żeby zobaczyć, czy zdąży z tymi kursami.</p>}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        selectedKey={selection?.kind === 'offer' || selection?.kind === 'order' ? selection.id : null}
        onRowClick={(r) => (r.state === 'taken' ? selectOrder(r.id) : selectOffer(r.id))}
        rowClass={(r) => (r.state === 'gone' ? 'closed' : '')}
        empty="Koszyk jest pusty. Na giełdzie dodaj oferty przyciskiem „+”, żeby zaplanować dzień pojazdu."
      />
    </>
  )
}

function Summary({ chain, now, start, vehicleName, exact }: { chain: Chain; now: number; start: ReturnType<typeof queueEnd>; vehicleName: string; exact: boolean }) {
  const base = useGame((s) => s.base)
  const t = chain.totals
  const tile = (label: string, value: string, className = '', title?: string, sub?: string) => (
    <div title={title}>
      <span>{label}</span>
      <strong className={className}>{value}</strong>
      {sub && <small className="muted">{sub}</small>}
    </div>
  )
  // Wyjazd: przy „tak, żeby zdążyć” pojazd najpierw stoi, więc liczy się wyjazd pierwszego wykonalnego kursu.
  const first = chain.steps.find((s) => !s.problem)
  const free = Math.max(start.at, now)
  const depart = Math.max(first?.departAt ?? free, free)
  const where = start.atBase ? 'z bazy' : `z: ${start.locName}`
  const ok = chain.steps.filter((s) => !s.problem)
  const wait = ok.reduce((sum, s) => sum + s.waitMs + (s === first ? 0 : s.holdMs), 0)
  const rest = ok.reduce((sum, s) => sum + s.restMs, 0)
  const total = chain.end.at - depart
  return (
    <div className="fin-summary">
      {tile('Wyjazd', `${depart <= now + 60_000 ? 'teraz' : fmtWhen(depart, now)}, ${where}`, '', depart > free ? `Wolny od ${free <= now ? 'teraz' : fmtWhen(free, now)}, do wyjazdu stoi (odpoczynek kierowcy)` : undefined)}
      {tile('Koniec ≈', `${fmtWhen(chain.end.at, now)}, ${chain.end.place}`, '', 'Gdzie i kiedy pojazd skończy ostatni kurs', `do bazy ≈ ${Math.round(haversineM(chain.end.pos, base.pos) / 1000)} km`)}
      {tile(
        'Czas (wyjazd → koniec)',
        fmtDuration(total / 1000),
        '',
        `Od wyjazdu do końca ostatniego rozładunku. W tym czekanie na okna i postoje między kursami ≈ ${fmtDuration(wait / 1000)}, przerwy i odpoczynki kierowcy ≈ ${fmtDuration(rest / 1000)}; reszta to jazda, załadunki i rozładunki.`,
        `czekanie ${fmtDuration(wait / 1000)} · odpoczynki ${fmtDuration(rest / 1000)}`,
      )}
      {tile('Km puste / z ładunkiem', `${Math.round(t.emptyKm)} / ${Math.round(t.loadedKm)}`)}
      {tile('Stawki', fmtMoney(t.price))}
      {tile('Koszty jazdy', fmtMoney(-t.fuel), 'money-minus', 'Paliwo oraz drogi i serwis (e-TOLL, opony, serwis), z dojazdami')}
      {t.penalty > 0 && tile('Kary', fmtMoney(-t.penalty), 'money-minus')}
      {tile('Wynik', fmtMoney(t.profit), t.profit < 0 ? 'money-minus' : 'money-plus')}
      {tile('Spóźnione', t.late ? `${t.late}` : 'brak', t.late ? 'money-minus' : '')}
      <div>
        <span>{vehicleName}</span>
        <span>{exact ? 'z prawdziwych tras' : 'szacunek z linii prostej'}, bez kosztów stałych</span>
      </div>
    </div>
  )
}
