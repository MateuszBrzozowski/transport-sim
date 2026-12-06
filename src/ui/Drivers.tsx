import { useState } from 'react'
import { activeCandidates, canDrive, LICENSE_FOR, LICENSE_NAMES, NIGHT_AWAY } from '../sim/drivers'
import { REST_NAMES, hosSummary } from '../sim/hos'
import { hosAt, vehicleView } from '../sim/job'
import type { Driver, Phase, Vehicle } from '../sim/types'
import { vehicleModel } from '../sim/vehicles'
import { driverLocked, useGame, useGameNow } from '../store/game'
import { type Column, DataTable } from './DataTable'
import { fmtDuration, fmtMoney, fmtWhen } from './format'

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
  return (
    <dl>
      <dt title="Od końca ostatniego odpoczynku dobowego">Jazda w dniu pracy</dt>
      <dd>
        {hrs(s.dayDriveMs)} z {hrs(s.dayLimitMs)}
        {bar(s.dayDriveMs, s.dayLimitMs)}
      </dd>
      <dt title="Odpoczynek dobowy musi się zmieścić w 24 h od początku dnia pracy; liczą się jazda, załadunki, rozładunki i krótsze postoje">
        Dzień pracy
      </dt>
      <dd>
        {s.dayStart === null ? (
          'nie zaczął (po odpoczynku dobowym)'
        ) : (
          <>
            od {fmtWhen(s.dayStart, now)}, odpoczynek dobowy ({hrs(s.dutyRestMs)}) najpóźniej od {fmtWhen(s.dutyEndAt, now)}
            {bar(now - s.dayStart, s.dutyEndAt - s.dayStart)}
          </>
        )}
      </dd>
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
      {h.restMs > 0 && (
        <>
          <dt>Odpoczywa</dt>
          <dd>od {hrs(h.restMs)}</dd>
        </>
      )}
    </dl>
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
  return (
    <>
      <h3>Kierowca</h3>
      {d ? (
        <p>
          <button className="link" onClick={() => selectDriver(d.id)}>
            {d.name}
          </button>{' '}
          <span className="muted">kat. {LICENSE_NAMES[d.license]}</span>
        </p>
      ) : (
        <p className="error">Brak kierowcy: pojazd nie dostanie zleceń (potrzebna kat. {LICENSE_NAMES[need]}).</p>
      )}
      {d && <HosInfo d={d} now={now} />}
      {canChange ? (
        others.length > 0 && (
          <label className="field">
            {d ? 'Zmień kierowcę: ' : 'Przypisz kierowcę: '}
            <select value="" onChange={(e) => e.target.value && assign(e.target.value, v.id)}>
              <option value="">wybierz…</option>
              {others.map((x) => {
                const cur = vehicles.find((y) => y.id === x.vehicleId)
                return (
                  <option key={x.id} value={x.id}>
                    {x.name} (kat. {LICENSE_NAMES[x.license]}){cur ? `, teraz ${cur.name}` : ', bez pojazdu'}
                  </option>
                )
              })}
            </select>
          </label>
        )
      ) : (
        <p className="hint">Kierowcę zmienisz, gdy pojazd stanie w bazie bez zadań.</p>
      )}
    </>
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
        Prawo jazdy kat. {LICENSE_NAMES[d.license]} · {fmtMoney(d.wageDay)} / dobę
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
      <h3>Pojazd</h3>
      {locked ? (
        <p className="hint">Przesiąść kierowcę można w bazie, gdy pojazd nie ma zadań ({locked}).</p>
      ) : (
        <>
          {targets.length === 0 && <p className="hint">Brak pojazdów w bazie bez zadań, którymi może jechać.</p>}
          <ul className="list">
            {targets.map((x) => {
              const cur = drivers.find((y) => y.vehicleId === x.id)
              const curLocked = cur && driverLocked(cur, vehicles)
              return (
                <li key={x.id}>
                  <button className="row" disabled={!!curLocked} onClick={() => assign(d.id, x.id)}>
                    <strong>
                      {x.name} <small>{vehicleModel(x).name}</small>
                    </strong>
                    <span>{cur ? `teraz jeździ ${cur.name} (zostanie bez pojazdu)` : 'bez kierowcy'}</span>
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
  const candidates = activeCandidates(seed, now, new Set(hired))
  const vehicleOf = (d: Driver) => vehicles.find((v) => v.id === d.vehicleId)

  const columns: Column<Driver>[] = [
    { key: 'name', label: 'Kierowca', render: (d) => <strong>{d.name}</strong>, sort: (d) => d.name },
    { key: 'lic', label: 'Kat.', render: (d) => LICENSE_NAMES[d.license], sort: (d) => d.license },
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
        return `${hrs(s.dayDriveMs)} / ${hrs(s.dayLimitMs)}`
      },
    },
    {
      key: 'week',
      label: 'W tygodniu',
      render: (d) => {
        const s = hosSummary(hosAt(d.hos, vehicleOf(d)?.jobs ?? [], now))
        return `${hrs(s.weekDriveMs)} / ${hrs(s.weekLimitMs)}`
      },
    },
    { key: 'wage', label: 'Koszt / dobę', render: (d) => fmtMoney(d.wageDay), sort: (d) => d.wageDay, align: 'right' },
  ]
  const free = vehicles.filter((v) => !drivers.some((d) => d.vehicleId === v.id))
  return (
    <>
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
              <button className="row" onClick={() => confirm(`Zatrudnić: ${c.name} (kat. ${LICENSE_NAMES[c.license]}) za ${fmtMoney(c.wageDay)} / dobę?`) && hire(c.id)}>
                <strong>
                  {c.name} <small>kat. {LICENSE_NAMES[c.license]}</small>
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
