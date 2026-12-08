import { useState } from 'react'
import { type Requirement, reqMet } from '../sim/company'
import { DISPATCHER_TIERS, type DispatcherLevel, NO_DISPATCHER_SLOTS, availableLevels, dispatcherRequirements, dispatcherTier } from '../sim/dispatcher'
import { companyOf, fmtSlots, useGame, useGameNow } from '../store/game'
import { fmtMoney } from './format'

/**
 * Biuro: dyspozytor w bazie (Flota → Kierowcy). Bez niego pojazd ma jedno zlecenie naraz; z nim można planować z wyprzedzeniem.
 * Drabina poziomów: obecny wyróżniony, dostępne z przyciskiem, zablokowane z postępem wymagań.
 */

/** Wymaganie z paskiem postępu. */
function ReqProgress({ r }: { r: Requirement }) {
  const met = reqMet(r)
  return (
    <div className={`req-progress ${met ? 'met' : ''}`}>
      <div className="small">
        {met ? '✓' : '○'} {r.label}: <strong>{Math.floor(r.have)}</strong> z {r.need}
      </div>
      <div className="limit-bar">
        <div className="used" style={{ width: `${Math.max(0, Math.min(100, (r.have / r.need) * 100))}%` }} />
      </div>
    </div>
  )
}

export function DispatcherBar() {
  const now = useGameNow(5000)
  const dispatcher = useGame((s) => s.dispatcher)
  const setDispatcher = useGame((s) => s.setDispatcher)
  const daily = useGame((s) => s.daily)
  const foundedAt = useGame((s) => s.foundedAt)
  const balance = useGame((s) => s.balance)
  const bankReached = useGame((s) => s.bankReached)
  const scenario = useGame((s) => s.scenario)
  const { stats, level: bank } = companyOf({ daily, foundedAt, balance, bankReached, scenario }, now)
  const hired = dispatcher?.level ?? 0
  const available = availableLevels(stats.delivered, bank)
  const canRaise = available.some((l) => l > hired)
  // Rozwinięte na start, gdy jest coś do zrobienia (można zatrudnić albo awansować); potem decyduje gracz.
  const [open, setOpen] = useState<boolean | null>(null)
  const expanded = open ?? canRaise

  const change = (level: DispatcherLevel | null) => {
    if (level === null) {
      if (confirm('Zwolnić dyspozytora? Zadania już w kolejkach zostaną, ale nowe zlecenia przydzielisz po jednym na pojazd.')) setDispatcher(null)
      return
    }
    const t = dispatcherTier(level)
    const what = !dispatcher ? `Zatrudnić: ${t.name}?` : level > hired ? `Awansować dyspozytora na „${t.name}”?` : `Obniżyć do „${t.name}”? Zadania już w kolejkach zostaną.`
    if (confirm(`${what}\nKolejka pojazdu: ${fmtSlots(t.slots)}, pensja ${fmtMoney(t.wageDay)} / dobę (płatna o północy).`)) setDispatcher(level)
  }

  const cur = dispatcher ? dispatcherTier(dispatcher.level) : null
  return (
    <div className="dispatcher">
      <div className="dispatcher-head">
        <span>
          <strong>Dyspozytor</strong>{' '}
          {cur ? (
            <>
              {cur.name} · kolejka pojazdu: <strong>{fmtSlots(cur.slots)}</strong>{' '}
              <span className="muted">· {dispatcher!.wageDay ? `${fmtMoney(dispatcher!.wageDay)} / dobę` : 'bez pensji'}</span>
            </>
          ) : (
            <span className="muted">brak · każdy pojazd ma {fmtSlots(NO_DISPATCHER_SLOTS)} naraz</span>
          )}
          {canRaise && <span className="badge fit-ok">{cur ? 'możesz awansować' : 'możesz zatrudnić'}</span>}
        </span>
        <button onClick={() => setOpen(!expanded)}>{expanded ? 'Zwiń' : 'Poziomy'}</button>
      </div>
      {expanded && (
        <>
          <div className="dispatcher-ladder">
            <div className={`dl-card ${hired === 0 ? 'current' : ''}`}>
              <div className="dl-name">Bez dyspozytora</div>
              <div className="dl-slots">{NO_DISPATCHER_SLOTS}</div>
              <div className="muted small">zlecenie naraz</div>
              <div className="muted small">0 zł / dobę</div>
              <div className="dl-action">
                {hired === 0 ? <span className="badge">teraz</span> : <button onClick={() => change(null)}>Zwolnij</button>}
              </div>
            </div>
            {DISPATCHER_TIERS.map((t) => {
              const unlocked = available.includes(t.level)
              const here = hired === t.level
              return (
                <div key={t.level} className={`dl-card ${here ? 'current' : unlocked ? 'open' : 'locked'}`}>
                  <div className="dl-name">
                    {unlocked ? '' : '🔒 '}
                    {t.level}. {t.name}
                  </div>
                  <div className="dl-slots">{t.slots === Infinity ? '∞' : t.slots}</div>
                  <div className="muted small">{t.slots === Infinity ? 'bez limitu' : 'zleceń naraz'}</div>
                  <div className="muted small">{fmtMoney(t.wageDay)} / dobę</div>
                  <div className="dl-action">
                    {here ? (
                      <span className="badge fit-ok">zatrudniony</span>
                    ) : unlocked ? (
                      <button className={t.level > hired ? 'primary' : ''} onClick={() => change(t.level)}>
                        {!dispatcher ? 'Zatrudnij' : t.level > hired ? 'Awansuj' : 'Obniż'}
                      </button>
                    ) : (
                      dispatcherRequirements(t, stats.delivered, bank).map((r) => <ReqProgress key={r.label} r={r} />)
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <p className="hint small">
            Limit liczy zlecenia przydzielone pojazdowi i jeszcze przed rozładunkiem. Powrót do bazy i jazda po naczepę się nie liczą. Przy zmianie
            poziomu albo zwolnieniu płacisz pensję do tej chwili; to, co już jest w kolejkach, zostaje.
          </p>
        </>
      )}
    </div>
  )
}
