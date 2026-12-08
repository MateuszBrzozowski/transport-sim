import { useState } from 'react'
import { DISPATCHER_TIERS, NO_DISPATCHER_SLOTS, dispatcherMissing, dispatcherTier } from '../sim/dispatcher'
import { companyOf, fmtSlots, useGame, useGameNow } from '../store/game'
import { fmtMoney } from './format'

/**
 * Biuro: dyspozytor w bazie (Flota → Kierowcy). Bez niego pojazd ma jedno zlecenie naraz; z nim można planować z wyprzedzeniem.
 * Wyższe poziomy odblokowuje rozwój firmy (dostarczone zlecenia, poziom banku).
 */
export function DispatcherBar() {
  const now = useGameNow(5000)
  const dispatcher = useGame((s) => s.dispatcher)
  const setDispatcher = useGame((s) => s.setDispatcher)
  const daily = useGame((s) => s.daily)
  const foundedAt = useGame((s) => s.foundedAt)
  const balance = useGame((s) => s.balance)
  const bankReached = useGame((s) => s.bankReached)
  const scenario = useGame((s) => s.scenario)
  const [open, setOpen] = useState(false)
  const { stats, level: bank } = companyOf({ daily, foundedAt, balance, bankReached, scenario }, now)
  const cur = dispatcher ? dispatcherTier(dispatcher.level) : null

  return (
    <div className="dispatcher">
      <div className="drivers-bar">
        <span>
          <strong>Dyspozytor:</strong>{' '}
          {cur ? (
            <>
              {cur.name}, kolejka pojazdu: {fmtSlots(cur.slots)}{' '}
              <span className="muted">· {dispatcher!.wageDay ? `${fmtMoney(dispatcher!.wageDay)} / dobę` : 'bez pensji'}</span>
            </>
          ) : (
            <span className="muted">brak, każdy pojazd ma {fmtSlots(NO_DISPATCHER_SLOTS)} naraz (powrót do bazy się nie liczy)</span>
          )}
        </span>
        <button onClick={() => setOpen(!open)}>{open ? 'Zwiń' : cur ? 'Zmień' : 'Zatrudnij dyspozytora'}</button>
      </div>
      {open && (
        <ul className="list">
          {DISPATCHER_TIERS.map((t) => {
            const missing = dispatcherMissing(t, stats.delivered, bank)
            const here = dispatcher?.level === t.level
            return (
              <li key={t.level} className="row">
                <strong>
                  {t.level}. {t.name}
                </strong>
                <span>
                  Kolejka pojazdu: {fmtSlots(t.slots)} · {fmtMoney(t.wageDay)} / dobę
                </span>
                {missing.length > 0 ? (
                  <span className="muted small">Wymaga: {missing.join(', ')}</span>
                ) : here ? (
                  <span className="badge fit-ok">zatrudniony</span>
                ) : (
                  <button
                    onClick={() => {
                      const what = cur ? `Zmienić dyspozytora na „${t.name}”?` : `Zatrudnić: ${t.name}?`
                      if (confirm(`${what} Pensja ${fmtMoney(t.wageDay)} / dobę, płatna o północy.`)) setDispatcher(t.level)
                    }}
                  >
                    {cur ? 'Zmień na ten' : 'Zatrudnij'}
                  </button>
                )}
              </li>
            )
          })}
          {cur && (
            <li>
              <button
                onClick={() => {
                  if (confirm('Zwolnić dyspozytora? Zadania już w kolejkach zostaną, ale nowe zlecenia przydzielisz po jednym.')) setDispatcher(null)
                }}
              >
                Zwolnij dyspozytora
              </button>
            </li>
          )}
          <li className="hint small">
            Limit liczy zlecenia przydzielone pojazdowi i jeszcze przed rozładunkiem. Powrót do bazy i jazda po naczepę się nie liczą.
            Po obniżeniu poziomu to, co już jest w kolejkach, zostaje.
          </li>
        </ul>
      )}
    </div>
  )
}
