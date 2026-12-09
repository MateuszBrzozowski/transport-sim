import { useState } from 'react'
import { LEDGER_NAMES, type LedgerEntry } from '../sim/money'
import { type Unit, fleetDaily } from '../sim/ownership'
import { type Period, type PeriodStats, type PeriodUnit, changePct, periodStats, periods } from '../sim/stats'
import { useGame } from '../store/game'
import { ColumnChart } from './Charts'
import { DataTable, type Column } from './DataTable'
import { Filters } from './common'
import { countOf, fmtMoney, fmtMoneyCompact, fmtRate, fmtWhen } from './format'

const UNITS: { unit: PeriodUnit; label: string; count: number; cur: string; prev: string }[] = [
  { unit: 'day', label: 'Dni', count: 14, cur: 'Dziś', prev: 'wczoraj' },
  { unit: 'week', label: 'Tygodnie', count: 12, cur: 'Ten tydzień', prev: 'poprzedni tydzień' },
  { unit: 'month', label: 'Miesiące', count: 12, cur: 'Ten miesiąc', prev: 'poprzedni miesiąc' },
]

const DAY = 24 * 3_600_000

/**
 * Okres porównawczy dla bieżącego (w toku): przy tygodniach i miesiącach tyle samo pierwszych dni
 * poprzedniego okresu, żeby nie porównywać połowy tygodnia z całym. Przy dniach: cały wczorajszy dzień.
 */
function samePart(cur: Period, prev: Period, now: number, unit: PeriodUnit): Period {
  if (unit === 'day') return prev
  const days = Math.ceil((now - cur.start) / DAY)
  const end = new Date(prev.start)
  end.setDate(end.getDate() + days)
  return { ...prev, end: Math.min(prev.end, end.getTime()) }
}

/** Kafelek z wartością i zmianą względem okresu porównawczego. */
function Kpi({ label, value, prev, fmt, upIsGood = true, hint }: { label: string; value: number; prev: number; fmt: (v: number) => string; upIsGood?: boolean; hint?: string }) {
  const pct = changePct(value, prev)
  const good = pct !== null && (pct > 0) === upIsGood
  return (
    <div className="kpi" title={hint}>
      <span>{label}</span>
      <strong>{fmt(value)}</strong>
      <small className={pct === null || Math.abs(pct) < 0.5 ? 'muted' : good ? 'money-plus' : 'money-minus'}>
        {pct === null ? `było ${fmt(prev)}` : `${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(Math.round(pct))}% (było ${fmt(prev)})`}
      </small>
    </div>
  )
}

const isMidnight = (t: number) => new Date(t).setHours(0, 0, 0, 0) === t
const fmtDayShort = (t: number) => new Date(t).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' })

const perKm = (s: PeriodStats) => (s.loadedKm ? s.income / s.loadedKm : 0)
const perOrder = (s: PeriodStats) => (s.delivered ? s.income / s.delivered : 0)

export function FinanceTab({ now }: { now: number }) {
  const ledger = useGame((s) => s.ledger)
  const daily = useGame((s) => s.daily)
  const balance = useGame((s) => s.balance)
  const vehicles = useGame((s) => s.vehicles)
  const trailers = useGame((s) => s.trailers)
  const drivers = useGame((s) => s.drivers)
  const deliveries = useGame((s) => s.deliveries)
  const paidUntil = useGame((s) => s.fixedPaidUntil)
  const [unitId, setUnitId] = useState<PeriodUnit>('day')
  const [showTable, setShowTable] = useState(false)
  const u = UNITS.find((x) => x.unit === unitId)!

  const units: Unit[] = [
    ...vehicles.map((unit): Unit => ({ kind: 'vehicle', unit })),
    ...trailers.map((unit): Unit => ({ kind: 'trailer', unit })),
    ...deliveries,
  ]
  const fixed = fleetDaily(units, now)
  const wages = drivers.reduce((sum, d) => sum + d.wageDay, 0)

  const list = periods(now, u.unit, u.count)
  // Koszty stałe za bieżącą dobę księgują się dopiero o północy: do okresu w toku doliczamy to, co narosło do teraz.
  const part = Math.max(0, now - paidUntil) / DAY
  const accrued = { lease: fixed.lease * part, insurance: fixed.insurance * part, staff: wages * part }
  const accruedSum = accrued.lease + accrued.insurance + accrued.staff
  const stats = periodStats(daily, list).map((s, i, all) =>
    i < all.length - 1
      ? s
      : {
          ...s,
          lease: s.lease + accrued.lease,
          insurance: s.insurance + accrued.insurance,
          staff: s.staff + accrued.staff,
          costs: s.costs + accruedSum,
          result: s.result - accruedSum,
        },
  )
  const cur = stats[stats.length - 1]
  const prevPeriod = samePart(list[list.length - 1], list[list.length - 2], now, u.unit)
  const [prev] = periodStats(daily, [prevPeriod])
  const short = (t: number) => new Date(t).toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' })
  const prevName =
    u.unit === 'day'
      ? `wczoraj (${short(prevPeriod.start)})`
      : prevPeriod.end - prevPeriod.start <= DAY
        ? `${u.prev}, ${short(prevPeriod.start)}`
        : `${u.prev}, ${short(prevPeriod.start)} – ${short(prevPeriod.end - 1)}`

  const tableCols: Column<PeriodStats>[] = [
    { key: 'p', label: 'Okres', render: (s) => <span className="nowrap">{s.period.title}{s === cur ? ' (w toku)' : ''}</span>, sort: (s) => s.period.start },
    { key: 'inc', label: 'Przychody', render: (s) => fmtMoney(s.income), sort: (s) => s.income, align: 'right' },
    { key: 'fuel', label: 'Paliwo', render: (s) => fmtMoney(-s.fuel), sort: (s) => s.fuel, align: 'right' },
    { key: 'road', label: 'Drogi i serwis', render: (s) => fmtMoney(-s.road), sort: (s) => s.road, align: 'right' },
    { key: 'lease', label: 'Leasing', render: (s) => fmtMoney(-s.lease), sort: (s) => s.lease, align: 'right' },
    { key: 'ins', label: 'Ubezp.', render: (s) => fmtMoney(-s.insurance), sort: (s) => s.insurance, align: 'right' },
    { key: 'staff', label: 'Kierowcy', render: (s) => fmtMoney(-s.staff), sort: (s) => s.staff, align: 'right' },
    { key: 'pen', label: 'Kary', render: (s) => fmtMoney(-s.penalty), sort: (s) => s.penalty, align: 'right' },
    {
      key: 'res',
      label: 'Wynik',
      render: (s) => <strong className={s.result < 0 ? 'money-minus' : 'money-plus'}>{fmtMoney(s.result)}</strong>,
      sort: (s) => s.result,
      align: 'right',
    },
    { key: 'ord', label: 'Zlecenia', render: (s) => `${s.delivered}${s.late ? ` (${s.late} spóźn.)` : ''}`, sort: (s) => s.delivered, align: 'right' },
    { key: 'km', label: 'zł/km', render: (s) => (s.loadedKm ? fmtRate(perKm(s)) : '–'), sort: perKm, align: 'right' },
    { key: 'fleet', label: 'Zakup i sprzedaż', render: (s) => (s.fleet ? fmtMoney(s.fleet, true) : '–'), sort: (s) => s.fleet, align: 'right' },
  ]
  const ledgerCols: Column<LedgerEntry>[] = [
    {
      key: 'at',
      label: 'Kiedy',
      render: (e) => (
        <span className="nowrap">
          {fmtWhen(e.at, now)}
          {/* Koszty stałe księgowane o północy dotyczą doby, która właśnie minęła. */}
          {isMidnight(e.at) && <span className="muted"> · za {fmtDayShort(e.at - 1)}</span>}
        </span>
      ),
      sort: (e) => e.at,
    },
    { key: 'kind', label: 'Rodzaj', render: (e) => LEDGER_NAMES[e.kind], sort: (e) => e.kind },
    { key: 'text', label: 'Opis', render: (e) => e.text },
    {
      key: 'amount',
      label: 'Kwota',
      render: (e) => <span className={e.amount < 0 ? 'money-minus' : 'money-plus'}>{fmtMoney(e.amount, true)}</span>,
      sort: (e) => e.amount,
      align: 'right',
    },
  ]
  const fixedTile = (label: string, zl: number) => (
    <div>
      <span>{label}</span>
      <strong>{fmtMoney(zl)} / dobę</strong>
    </div>
  )

  return (
    <>
      <div className="fin-summary">
        <div>
          <span>Saldo</span>
          <strong className={balance < 0 ? 'money-minus' : ''}>{fmtMoney(balance)}</strong>
        </div>
        {fixedTile('Raty leasingowe', fixed.lease)}
        {fixedTile('Ubezpieczenie floty', fixed.insurance)}
        {fixedTile('Pensje kierowców', wages)}
        {fixedTile('Koszty stałe razem', fixed.lease + fixed.insurance + wages)}
      </div>
      <Filters>
        <span>Okresy:</span>
        <div className="tabs">
          {UNITS.map((x) => (
            <button key={x.unit} className={x.unit === unitId ? 'active' : ''} onClick={() => setUnitId(x.unit)}>
              {x.label}
            </button>
          ))}
        </div>
        <span className="muted small">
          Wynik = przychody − paliwo, drogi i serwis, leasing, ubezpieczenie, kierowcy i kary (bez zakupu i sprzedaży floty). W okresie w toku koszty stałe liczone do teraz
          (księgują się o północy).
        </span>
      </Filters>
      <div className="kpis">
        <div className="kpi-head">
          <strong>{u.cur}</strong>
          <span className="muted small">w toku · porównanie: {prevName}</span>
          <span className="muted small" title="Raty, ubezpieczenie, pensje i diety księgują się o północy za dobę, która minęła (w historii: „00:00 · za …”)">
            w kosztach stałe narosłe od północy ≈ {fmtMoney(accruedSum)}
          </span>
        </div>
        <Kpi label="Przychody" value={cur.income} prev={prev.income} fmt={fmtMoney} />
        <Kpi
          label="Koszty"
          value={cur.costs}
          prev={prev.costs}
          fmt={fmtMoney}
          upIsGood={false}
          hint={`Paliwo, drogi i serwis oraz kary okresu plus koszty stałe: zaksięgowane za pełne doby i narosłe od dzisiejszej północy (≈ ${fmtMoney(accruedSum)}). Operacje z 00:00 dotyczą doby poprzedniej.`}
        />
        <Kpi label="Wynik" value={cur.result} prev={prev.result} fmt={fmtMoney} />
        <Kpi label="Dostarczone zlecenia" value={cur.delivered} prev={prev.delivered} fmt={String} />
        <Kpi label="Spóźnione" value={cur.late} prev={prev.late} fmt={String} upIsGood={false} />
        <Kpi label="Średnio za zlecenie" value={perOrder(cur)} prev={perOrder(prev)} fmt={fmtMoney} />
        <Kpi label="Przychód za km kursu" value={perKm(cur)} prev={perKm(prev)} fmt={fmtRate} hint="Przychody / km kursów z ładunkiem (bez pustych dojazdów)" />
      </div>
      <div className="charts">
        <ColumnChart
          title="Przychody i koszty"
          labels={list.map((p) => p.label)}
          titles={list.map((p) => p.title)}
          series={[
            { key: 'inc', name: 'Przychody', color: 'var(--viz-1)', values: stats.map((s) => s.income) },
            { key: 'cost', name: 'Koszty', color: 'var(--viz-2)', values: stats.map((s) => s.costs) },
          ]}
          format={fmtMoney}
          formatAxis={fmtMoneyCompact}
          partialLast
          extra={(i) => (
            <div className="muted small">
              wynik {fmtMoney(stats[i].result)} · {countOf(stats[i].delivered, 'zlecenie', 'zlecenia', 'zleceń')}
            </div>
          )}
        />
        <ColumnChart
          title="Wynik"
          labels={list.map((p) => p.label)}
          titles={list.map((p) => p.title)}
          series={[{ key: 'res', name: 'Wynik', color: 'var(--viz-1)', negColor: 'var(--viz-neg)', values: stats.map((s) => s.result) }]}
          format={fmtMoney}
          formatAxis={fmtMoneyCompact}
          partialLast
          extra={(i) => (
            <div className="muted small">
              przychody {fmtMoney(stats[i].income)} − koszty {fmtMoney(stats[i].costs)}
            </div>
          )}
        />
        <ColumnChart
          title="Dostarczone zlecenia"
          labels={list.map((p) => p.label)}
          titles={list.map((p) => p.title)}
          series={[{ key: 'ord', name: 'Zlecenia', color: 'var(--viz-1)', values: stats.map((s) => s.delivered) }]}
          format={String}
          formatAxis={String}
          partialLast
          extra={(i) => (stats[i].late ? <div className="muted small">w tym spóźnione: {stats[i].late}</div> : null)}
        />
      </div>
      <div className="section-bar">
        <button className="link" onClick={() => setShowTable(!showTable)}>
          {showTable ? '▾' : '▸'} Tabela okresów
        </button>
      </div>
      {showTable && <DataTable rows={[...stats].reverse()} columns={tableCols} rowKey={(s) => String(s.period.start)} />}
      <div className="section-bar">
        <strong>Historia operacji</strong>
      </div>
      <DataTable
        rows={ledger}
        columns={ledgerCols}
        rowKey={(e) => `${e.at}-${e.kind}-${e.text}-${e.amount}`}
        empty="Brak operacji. Pierwsze wpływy po dostarczeniu zlecenia; raty, ubezpieczenie i pensje o północy."
      />
    </>
  )
}
