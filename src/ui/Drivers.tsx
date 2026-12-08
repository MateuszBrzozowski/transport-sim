import { useState } from 'react'
import { activeCandidates, canDrive, LICENSE_FOR, LICENSE_NAMES, NIGHT_AWAY, licenseText } from '../sim/drivers'
import { REST_NAMES, hosOutlook, hosSummary } from '../sim/hos'
import { hosAt, vehicleView } from '../sim/job'
import type { Driver, Phase, Vehicle } from '../sim/types'
import { vehicleModel } from '../sim/vehicles'
import { candidateMarket, driverLocked, useGame, useGameNow } from '../store/game'
import { type Column, DataTable } from './DataTable'
import { fmtDuration, fmtMoney, fmtWhen } from './format'
import { DispatcherBar } from './Dispatcher'

const hrs = (ms: number) => fmtDuration(ms / 1000)

/** Czas pracy kierowcy w chwili `now` (z zadaniami jego pojazdu). */
function useHos(d: Driver, now: number) {
  const v = useGame((s) => s.vehicles.find((x) => x.id === d.vehicleId))
  return hosAt(d.hos, v?.jobs ?? [], now)
}

/** Co kierowca robi teraz. */
function driverStatus(d: Driver, vehicles: Vehicle[], now: number): { text: string; mode: string } {
  const v = vehicles.find((x) => x.id === d.vehicleId)
  if (!v) return { text: 'bez pojazdu', mode: 'base' }
  const view = vehicleView(v, now)
  return { text: `${v.name}: ${view.label}`, mode: view.mode }
}

/** Liczniki czasu pracy: dzień, jazda ciągła, tydzień, odpoczynek tygodniowy. */
export function HosInfo({ d, now }: { d: Driver; now: number }) {
  const h = useHos(d, now)
  const s = hosSummary(h)
  const bar = (used: number, limit: number) => (
    <div className="progress">
      <div style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
    </div>
  )
  const dutyDay = (
    <>
      <dt title="Odpoczynek dobowy musi się zmieścić w 24 h od początku dnia pracy; liczą się jazda, załadunki, rozładunki i krótsze postoje">
        Dzień pracy
      </dt>
      <dd>
        {s.dayStart === null ? (
          'nie zaczął (po odpoczynku dobowym)'
        ) : (
          <>
            od {fmtWhen(s.dayStart, now)}, odpoczynek {h.noTacho ? 'nocny' : 'dobowy'} ({hrs(s.dutyRestMs)}) najpóźniej od {fmtWhen(s.dutyEndAt, now)}
            {bar(now - s.dayStart, s.dutyEndAt - s.dayStart)}
          </>
        )}
      </dd>
    </>
  )
  const resting = h.restMs > 0 && (
    <>
      <dt>Odpoczywa</dt>
      <dd>od {hrs(h.restMs)}</dd>
    </>
  )
  if (h.noTacho)
    return (
      <dl>
        <dt>Zasady</dt>
        <dd title="Bus do 3,5 t w kraju nie ma tachografu">bus bez tachografu: odpoczynek nocny i wolne raz w tygodniu</dd>
        {dutyDay}
        <dt>Jazda w dniu pracy</dt>
        <dd>{hrs(s.dayDriveMs)}</dd>
        <dt>W tygodniu</dt>
        <dd>{hrs(s.weekDriveMs)}</dd>
        <dt>Wolne (35 h)</dt>
        <dd>najpóźniej {fmtWhen(s.weeklyDueAt, now)}</dd>
        {resting}
      </dl>
    )
  return (
    <dl>
      <dt title="Od końca ostatniego odpoczynku dobowego">Jazda w dniu pracy</dt>
      <dd>
        {hrs(s.dayDriveMs)} z {hrs(s.dayLimitMs)}
        {bar(s.dayDriveMs, s.dayLimitMs)}
      </dd>
      {dutyDay}
      <dt>Bez przerwy</dt>
      <dd>
        {hrs(s.contDriveMs)} z 4 h 30 min
        {bar(s.contDriveMs, 4.5 * 3_600_000)}
      </dd>
      <dt>W tygodniu</dt>
      <dd>
        {hrs(s.weekDriveMs)} z {hrs(s.weekLimitMs)}
        {bar(s.weekDriveMs, s.weekLimitMs)}
      </dd>
      <dt>Odpoczynek tyg.</dt>
      <dd>najpóźniej {fmtWhen(s.weeklyDueAt, now)}</dd>
      <dt>Zostało</dt>
      <dd>
        {s.extLeft} × dzień 10 h w tym tygodniu, {s.reducedLeft} × skrócony odpoczynek (9 h)
      </dd>
      {resting}
    </dl>
  )
}

const REST_ACC: Record<keyof typeof REST_NAMES, string> = { break: 'przerwę', daily: 'odpoczynek dobowy', weekly: 'odpoczynek tygodniowy' }

/** Co dalej z kierowcą, bez znajomości przepisów: kiedy stanie, ile mu zostało, kiedy ma wolne. */
export function HosOutlookInfo({ d, now }: { d: Driver; now: number }) {
  const h = useHos(d, now)
  const o = hosOutlook(h)
  const r = o.resting
  if (h.noTacho)
    return (
      <>
        <h3>Co dalej</h3>
        <ul className="outlook">
          {r && (
            <li>
              Stoi od {hrs(r.forMs)}.{' '}
              {r.weeklyLeftMs === 0
                ? 'Wolne zaliczone (termin następnego liczy się od końca tego postoju).'
                : r.dailyLeftMs === 0
                  ? `Wyspany: może jechać. Jeszcze ${hrs(r.weeklyLeftMs)} postoju i zaliczy wolne.`
                  : `Jeszcze ${hrs(r.dailyLeftMs)} postoju i zaliczy odpoczynek nocny.`}
            </li>
          )}
          <li>
            {o.next.driveMs > 0 ? (
              <>
                {o.next.kind === 'weekly' ? 'Do wolnego' : 'W tym dniu pracy'} może jeszcze jechać <strong>{hrs(o.next.driveMs)}</strong>, potem{' '}
                {o.next.kind === 'weekly' ? 'ma wolne' : 'śpi'} {hrs(o.next.restMs)}.
              </>
            ) : (
              <>
                Teraz musi {o.next.kind === 'weekly' ? <strong>mieć wolne</strong> : <strong>się przespać</strong>} ({hrs(o.next.restMs)}), zanim znowu pojedzie: może
                ruszyć od <strong>{fmtWhen(o.readyAt, now)}</strong>.
              </>
            )}
          </li>
          <li>
            <strong>Wolne (35 h)</strong> musi zacząć najpóźniej {fmtWhen(o.weeklyDueAt, now)}, wtedy będzie wolny do {fmtWhen(o.weeklyFreeUntil, now)}. Możesz dać
            wolne wcześniej: wystarczy, że postoi co najmniej 35 h (np. weekend w bazie). Potem termin liczy się od nowa, 6 dób od końca wolnego.
          </li>
        </ul>
        <details className="rules">
          <summary>Zasady w skrócie (bus)</summary>
          <ul>
            <li>Bus do 3,5 t w kraju nie ma tachografu: nie obowiązują przerwy co 4,5 h ani limity jazdy w dniu i tygodniu.</li>
            <li>Kierowca musi się jednak wyspać: odpoczynek nocny 9 h musi się zmieścić w 24 h od początku dnia pracy, więc dzień pracy trwa najwyżej 15 h.</li>
            <li>Raz w tygodniu wolne: 35 h bez pracy (kodeks pracy), najpóźniej po 6 dobach od poprzedniego. Jeśli wypadnie w trasie, kierowca stanie tam, gdzie będzie.</li>
            <li>Każdy postój co najmniej 9 h (w bazie, czekanie na okno) liczy się jako odpoczynek nocny, a co najmniej 35 h jako wolne.</li>
            <li>Po przesiadce na ciężarówkę (kat. C) od razu obowiązują pełne zasady z tachografem.</li>
          </ul>
        </details>
      </>
    )
  return (
    <>
      <h3>Co dalej</h3>
      <ul className="outlook">
        {r && (
          <li>
            Stoi od {hrs(r.forMs)} (postój liczy się jako odpoczynek).{' '}
            {r.weeklyLeftMs === 0
              ? 'Odpoczynek tygodniowy już zaliczony (termin następnego liczy się od końca tego postoju).'
              : r.dailyLeftMs === 0
                ? `Dobowy zaliczony; jeszcze ${hrs(r.weeklyLeftMs)} postoju i zaliczy tygodniowy (do ${fmtWhen(now + r.weeklyLeftMs, now)}).`
                : `Jeszcze ${hrs(r.dailyLeftMs)} postoju i zaliczy dobowy, ${hrs(r.weeklyLeftMs)} i tygodniowy.`}
          </li>
        )}
        <li>
          {o.next.driveMs > 0 ? (
            <>
              Bez postoju może jechać jeszcze <strong>{hrs(o.next.driveMs)}</strong>, potem musi zrobić {REST_ACC[o.next.kind]} ({hrs(o.next.restMs)}).
            </>
          ) : (
            <>
              Teraz musi zrobić <strong>{REST_ACC[o.next.kind]}</strong> ({hrs(o.next.restMs)}), zanim znowu pojedzie: może ruszyć od{' '}
              <strong>{fmtWhen(o.readyAt, now)}</strong>.
            </>
          )}
        </li>
        <li>
          W tym dniu pracy zostało <strong>{hrs(o.dayLeftMs)}</strong> jazdy.
        </li>
        <li className={o.weekLeftMs < o.dayLeftMs ? 'error' : ''}>
          W tym tygodniu zostało <strong>{hrs(o.weekLeftMs)}</strong> jazdy. Licznik zeruje się sam w poniedziałek o 00:00 ({fmtWhen(o.weekResetAt, now)}).
        </li>
        <li>
          <strong>Wolne (odpoczynek tygodniowy, 45 h)</strong> musi zacząć najpóźniej {fmtWhen(o.weeklyDueAt, now)}. Wtedy będzie wolny do{' '}
          {fmtWhen(o.weeklyFreeUntil, now)}, więc nie planuj mu zleceń na ten czas. Możesz dać wolne wcześniej: wystarczy, że postoi w bazie co najmniej 45 h (np.
          weekend). Potem termin liczy się od nowa, 6 dób od końca wolnego.
        </li>
      </ul>
      <details className="rules">
        <summary>Zasady w skrócie</summary>
        <ul>
          <li>Po 4,5 h jazdy przerwa 45 min.</li>
          <li>W dniu pracy najwyżej 9 h jazdy (2 razy w tygodniu 10 h).</li>
          <li>
            Odpoczynek dobowy 11 h (3 razy między tygodniowymi można 9 h) musi się zmieścić w 24 h od początku dnia pracy, więc dzień pracy trwa najwyżej 13–15 h,
            licząc też załadunki, rozładunki i czekanie.
          </li>
          <li>W tygodniu (od poniedziałku) najwyżej 56 h jazdy, w dwóch kolejnych tygodniach razem 90 h.</li>
          <li>Odpoczynek tygodniowy 45 h najpóźniej po 6 dobach od poprzedniego.</li>
          <li>Każdy postój (w bazie, czekanie na okno) liczy się jako odpoczynek. Załadunek i rozładunek to praca, nie przerwa.</li>
          <li>Gra sama wstawia przerwy i odpoczynki do planu kursu. Jeśli odpoczynek tygodniowy wypadnie w trasie, kierowca stanie na 45 h tam, gdzie będzie.</li>
        </ul>
      </details>
    </>
  )
}

/** Przerwy i odpoczynki w środku jazdy (pod etapem w planie). */
export function PhaseRests({ p }: { p: Phase }) {
  if (p.kind !== 'drive' || !p.rests?.length) return null
  return (
    <span className="sub">
      {' '}
      w tym: {p.rests.map((r) => `${REST_NAMES[r.kind].toLowerCase()} ${hrs(r.ms)}`).join(', ')}
    </span>
  )
}

/** Kierowca w panelu pojazdu: kto jeździ, zmiana kierowcy w bazie. */
export function VehicleDriver({ v, now }: { v: Vehicle; now: number }) {
  const drivers = useGame((s) => s.drivers)
  const vehicles = useGame((s) => s.vehicles)
  const selectDriver = useGame((s) => s.selectDriver)
  const assign = useGame((s) => s.assignDriver)
  const d = drivers.find((x) => x.vehicleId === v.id) ?? null
  const canChange = v.atBase && v.jobs.length === 0
  const need = LICENSE_FOR[vehicleModel(v).cls]
  const others = drivers.filter((x) => x.id !== d?.id && canDrive(x.license, v) && !driverLocked(x, vehicles))
  const change = canChange && others.length > 0 && (
    <select className="driver-change" value="" onChange={(e) => e.target.value && assign(e.target.value, v.id)} title="Kierowcę zmienisz, gdy pojazd stoi w bazie bez zadań">
      <option value="">{d ? 'Zmień kierowcę…' : 'Przypisz kierowcę…'}</option>
      {others.map((x) => {
        const cur = vehicles.find((y) => y.id === x.vehicleId)
        return (
          <option key={x.id} value={x.id}>
            {x.name} (kat. {licenseText(x.license)}){cur ? `, teraz ${cur.name}` : ', bez pojazdu'}
          </option>
        )
      })}
    </select>
  )
  if (!d)
    return (
      <div className="driver-card missing">
        <p className="error">Brak kierowcy: pojazd nie dostanie zleceń (potrzebna kat. {LICENSE_NAMES[need]}).</p>
        {change}
      </div>
    )
  return (
    <div className="driver-card">
      <div className="driver-head">
        <span className="avatar">{initials(d.name)}</span>
        <div className="driver-who">
          <button className="link" onClick={() => selectDriver(d.id)}>
            {d.name}
          </button>
          <span className="muted small">
            kat. {licenseText(d.license)}
            {d.hos.noTacho && ' · bus bez tachografu'}
          </span>
        </div>
        {change}
      </div>
      <DriverGlance d={d} now={now} />
      <details className="more">
        <summary>Czas pracy: szczegóły i zasady</summary>
        <HosInfo d={d} now={now} />
        <HosOutlookInfo d={d} now={now} />
      </details>
      {!canChange && <p className="muted small">Kierowcę zmienisz, gdy pojazd stanie w bazie bez zadań.</p>}
    </div>
  )
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

/** Kierowca w jednym zdaniu i pasek dnia pracy (karta kierowcy w panelu pojazdu). */
function DriverGlance({ d, now }: { d: Driver; now: number }) {
  const h = useHos(d, now)
  const o = hosOutlook(h)
  const s = hosSummary(h)
  const restName = h.noTacho && o.next.kind === 'daily' ? 'sen' : h.noTacho && o.next.kind === 'weekly' ? 'wolne' : REST_NAMES[o.next.kind].toLowerCase()
  const text =
    o.next.driveMs > 0
      ? `Może jechać jeszcze ${hrs(o.next.driveMs)}, potem ${restName} ${hrs(o.next.restMs)}.`
      : `Teraz musi zrobić: ${restName} ${hrs(o.next.restMs)}${o.resting ? `, zostało ${hrs(o.readyAt - now)}` : ''}.`
  return (
    <div className="driver-glance">
      <p>
        {o.resting && <span className="muted">Odpoczywa od {hrs(o.resting.forMs)}. </span>}
        {text}
        {o.next.driveMs === 0 && (
          <>
            {' '}
            Może pracować od <strong>{fmtWhen(o.readyAt, now)}</strong>.
          </>
        )}
      </p>
      {s.dayStart !== null && (
        <div className="glance-bar" title={`Dzień pracy od ${fmtWhen(s.dayStart, now)}, odpoczynek najpóźniej od ${fmtWhen(s.dutyEndAt, now)}`}>
          <span className="muted small">dzień pracy</span>
          <div className="progress">
            <div style={{ width: `${Math.min(100, ((now - s.dayStart) / (s.dutyEndAt - s.dayStart)) * 100)}%` }} />
          </div>
          <span className="muted small">do {fmtWhen(s.dutyEndAt, now)}</span>
        </div>
      )}
    </div>
  )
}

/** Szczegóły kierowcy w prawym panelu. */
export function DriverDetails({ id }: { id: string }) {
  const now = useGameNow()
  const d = useGame((s) => s.drivers.find((x) => x.id === id))
  const vehicles = useGame((s) => s.vehicles)
  const drivers = useGame((s) => s.drivers)
  const selectVehicle = useGame((s) => s.selectVehicle)
  const assign = useGame((s) => s.assignDriver)
  const fire = useGame((s) => s.fireDriver)
  if (!d) return null
  const v = vehicles.find((x) => x.id === d.vehicleId)
  const locked = driverLocked(d, vehicles)
  const st = driverStatus(d, vehicles, now)
  const targets = vehicles.filter((x) => x.id !== d.vehicleId && x.atBase && x.jobs.length === 0 && canDrive(d.license, x))
  return (
    <section className="card">
      <h2>{d.name}</h2>
      <p>
        Prawo jazdy kat. {licenseText(d.license)} · {fmtMoney(d.wageDay)} / dobę
        <br />
        <span className="muted">
          Zatrudnienie: {fmtWhen(d.hiredAt, now)}. Poza pensją dieta i nocleg {fmtMoney(NIGHT_AWAY)} za każdą noc poza bazą.
        </span>
      </p>
      <p className={`status status-${st.mode}`}>
        {v ? (
          <button className="link" onClick={() => selectVehicle(v.id)}>
            {st.text}
          </button>
        ) : (
          st.text
        )}
      </p>
      <h3>Czas pracy</h3>
      <HosInfo d={d} now={now} />
      <HosOutlookInfo d={d} now={now} />
      <h3>Pojazd</h3>
      {locked ? (
        <p className="hint">Przesiąść kierowcę można w bazie, gdy pojazd nie ma zadań ({locked}).</p>
      ) : (
        <>
          {targets.length === 0 && <p className="hint">Brak pojazdów w bazie bez zadań, którymi może jechać.</p>}
          <ul className="list">
            {/* Najpierw pojazdy bez kierowcy (zielone), potem te, którymi ktoś już jeździ (żółte). */}
            {[...targets]
              .sort((x, y) => Number(drivers.some((z) => z.vehicleId === x.id)) - Number(drivers.some((z) => z.vehicleId === y.id)))
              .map((x) => {
                const cur = drivers.find((y) => y.vehicleId === x.id)
                const curLocked = cur && driverLocked(cur, vehicles)
                return (
                  <li key={x.id}>
                    <button className={cur ? 'row taken' : 'row free-now'} disabled={!!curLocked} onClick={() => assign(d.id, x.id)}>
                      <strong>
                        {x.name} <small>{vehicleModel(x).name}</small>
                      </strong>
                      {cur ? (
                        <span>
                          <span className="badge stage-accepted">jeździ nim {cur.name}</span> zostanie bez pojazdu
                        </span>
                      ) : (
                        <span>
                          <span className="badge fit-ok">bez kierowcy</span> wolny
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
          </ul>
          <div className="actions">
            {v && <button onClick={() => assign(d.id, null)}>Zdejmij z pojazdu</button>}
            <button
              className="danger"
              onClick={() => confirm(`Zwolnić: ${d.name}? Pensja za rozpoczętą dobę zostanie naliczona.`) && fire(d.id)}
            >
              Zwolnij
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/** Zakładka Flota → Kierowcy: zatrudnieni i kandydaci. */
export function DriversTab() {
  const now = useGameNow(1000)
  const drivers = useGame((s) => s.drivers)
  const vehicles = useGame((s) => s.vehicles)
  const seed = useGame((s) => s.seed)
  const hired = useGame((s) => s.hiredCandidates)
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectDriver)
  const hire = useGame((s) => s.hireDriver)
  const [showCandidates, setShowCandidates] = useState(false)
  const daily = useGame((s) => s.daily)
  const foundedAt = useGame((s) => s.foundedAt)
  const balance = useGame((s) => s.balance)
  const bankReached = useGame((s) => s.bankReached)
  const scenario = useGame((s) => s.scenario)
  const candidates = activeCandidates(seed, now, new Set(hired), candidateMarket({ daily, foundedAt, balance, bankReached, scenario }, now))
  const vehicleOf = (d: Driver) => vehicles.find((v) => v.id === d.vehicleId)

  const columns: Column<Driver>[] = [
    { key: 'name', label: 'Kierowca', render: (d) => <strong>{d.name}</strong>, sort: (d) => d.name },
    { key: 'lic', label: 'Kat.', render: (d) => licenseText(d.license), sort: (d) => d.license },
    { key: 'vehicle', label: 'Pojazd', render: (d) => vehicleOf(d)?.name ?? <span className="muted">–</span>, sort: (d) => vehicleOf(d)?.name ?? '' },
    {
      key: 'status',
      label: 'Teraz',
      render: (d) => {
        const st = driverStatus(d, vehicles, now)
        return <span className={`status status-${st.mode}`}>{st.text}</span>
      },
    },
    {
      key: 'day',
      label: 'Jazda dziś',
      render: (d) => {
        const s = hosSummary(hosAt(d.hos, vehicleOf(d)?.jobs ?? [], now))
        return d.hos.noTacho ? `${hrs(s.dayDriveMs)} (bus)` : `${hrs(s.dayDriveMs)} / ${hrs(s.dayLimitMs)}`
      },
    },
    {
      key: 'week',
      label: 'W tygodniu',
      render: (d) => {
        const s = hosSummary(hosAt(d.hos, vehicleOf(d)?.jobs ?? [], now))
        return d.hos.noTacho ? hrs(s.weekDriveMs) : `${hrs(s.weekDriveMs)} / ${hrs(s.weekLimitMs)}`
      },
    },
    { key: 'wage', label: 'Koszt / dobę', render: (d) => fmtMoney(d.wageDay), sort: (d) => d.wageDay, align: 'right' },
  ]
  const free = vehicles.filter((v) => !drivers.some((d) => d.vehicleId === v.id))
  return (
    <>
      <DispatcherBar />
      <div className="drivers-bar">
        <span className="muted">
          Pensje razem {fmtMoney(drivers.reduce((s, d) => s + d.wageDay, 0))} / dobę
          {free.length > 0 && ` · bez kierowcy: ${free.map((v) => v.name).join(', ')}`}
        </span>
        <button onClick={() => setShowCandidates(!showCandidates)}>
          {showCandidates ? 'Ukryj kandydatów' : `Kandydaci do pracy (${candidates.length})`}
        </button>
      </div>
      {showCandidates && (
        <ul className="list candidates">
          {candidates.length === 0 && <li className="hint">Nikt teraz nie szuka pracy. Nowi kandydaci pojawiają się kilka razy na dobę.</li>}
          {candidates.map((c) => (
            <li key={c.id}>
              <button className="row" onClick={() => confirm(`Zatrudnić: ${c.name} (kat. ${licenseText(c.license)}) za ${fmtMoney(c.wageDay)} / dobę?`) && hire(c.id)}>
                <strong>
                  {c.name} <small>kat. {licenseText(c.license)}</small>
                </strong>
                <span>
                  oczekuje {fmtMoney(c.wageDay)} / dobę · czeka na odpowiedź do {fmtWhen(c.until, now)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <DataTable
        rows={drivers}
        columns={columns}
        rowKey={(d) => d.id}
        selectedKey={selection?.kind === 'driver' ? selection.id : null}
        onRowClick={(d) => select(d.id)}
        empty="Brak kierowców. Zatrudnij kogoś z listy kandydatów."
      />
    </>
  )
}
