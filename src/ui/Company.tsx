import { BANK_TIERS, LEASE_CLASS_NAMES, LIMIT_PER_REVENUE, MARKET_FEE_MONTH, type Requirement, bankRequirements, bankTier, marketRequirements, reqMet, revenueToFit } from '../sim/company'
import { DEFAULT_LEASE } from '../sim/ownership'
import { VEHICLE_MODELS, type VehicleClass } from '../sim/vehicles'
import { CATALOG_TRAILERS, CATALOG_VEHICLES } from '../data/catalog'
import { companyOf, leaseOwed, useGame, useGameNow } from '../store/game'
import { fmtMoney } from './format'
import { LimitBar } from './Shop'

/** Rozwój firmy: bank (leasing) i dostęp do giełdy, z postępem wymagań (docs/rozwoj.md). */

const reqValue = (r: Requirement, x: number) =>
  r.unit === 'days' ? `${Math.floor(x)} dni` : r.unit === 'money' ? fmtMoney(Math.round(x)) : `${Math.floor(x)}`

/** Lista wymagań: ✓ spełnione, inaczej „ma / trzeba”. */
export function Requirements({ list }: { list: Requirement[] }) {
  return (
    <ul className="reqs">
      {list.map((r) => (
        <li key={r.label} className={reqMet(r) ? 'met' : ''}>
          <span>{reqMet(r) ? '✓' : '○'}</span> {r.label}:{' '}
          {r.label === 'Saldo nieujemne' ? (
            <strong>{fmtMoney(Math.round(r.have))}</strong>
          ) : (
            <>
              <strong>{reqValue(r, r.have)}</strong> z {reqValue(r, r.need)}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Ile sfinansuje bank przy najtańszym pojeździe klasy (domyślna wpłata własna); ciągnik razem z najtańszą naczepą. */
function cheapestFinanced(cls: VehicleClass): number {
  const vehicle = Math.min(...CATALOG_VEHICLES.filter((v) => VEHICLE_MODELS[v.type].cls === cls).map((v) => v.price))
  const trailer = cls === 'tractor' ? Math.min(...CATALOG_TRAILERS.map((t) => t.price)) : 0
  return (vehicle + trailer) * (1 - DEFAULT_LEASE.down)
}

const NEXT_NAMES: Record<VehicleClass, string> = { van: 'Kolejny bus', rigid: 'Kolejna solówka', tractor: 'Kolejny zestaw (ciągnik + naczepa)' }

/** Czy w limicie zmieści się kolejny pojazd klasy (najtańszy), a jeśli nie: ile jeszcze przychodu. */
function NextVehicle({ cls, need }: { cls: VehicleClass; need: number | null }) {
  return (
    <li className={need === 0 ? 'met' : ''}>
      <span>{need === 0 ? '✓' : '○'}</span> {NEXT_NAMES[cls]} w leasingu:{' '}
      {need === 0 ? <strong>mieści się w limicie</strong> : need === null ? 'nie na tym poziomie banku' : <>jeszcze <strong>{fmtMoney(need)}</strong> przychodu</>}
    </li>
  )
}

/** Stan firmy w oczach banku: poziom, na co leasing, limit i co dalej. */
export function BankPanel() {
  const now = useGameNow(5000)
  const state = useGame()
  const { stats, level, limit } = companyOf(state, now)
  const tier = bankTier(level)
  const owed = leaseOwed(state, now)
  const next = BANK_TIERS.find((t) => t.level === level + 1)
  return (
    <div className="bank-panel">
      <div>
        <strong>
          Bank: poziom {level} („{tier.name}”)
        </strong>
        <div className="muted small">
          Leasing na: {tier.classes.map((c) => LEASE_CLASS_NAMES[c]).join(', ')}
        </div>
        <LimitBar owed={owed} limit={limit} />
        <div className="small">
          Limit leasingu: w użyciu {fmtMoney(owed)} z {fmtMoney(limit)}, <strong>wolne {fmtMoney(Math.max(0, limit - owed))}</strong>
        </div>
        <div className="muted small">
          {limit < tier.cap
            ? `Limit rośnie z obrotem: ${LIMIT_PER_REVENUE} zł za każdą złotówkę przychodu ze zleceń, na tym poziomie do ${fmtMoney(tier.cap)}.`
            : `Pułap poziomu ${level} osiągnięty (${fmtMoney(tier.cap)}).`}
        </div>
        <ul className="reqs">
          {tier.classes.map((c) => (
            <NextVehicle key={c} cls={c} need={revenueToFit(level, limit, owed, cheapestFinanced(c))} />
          ))}
        </ul>
      </div>
      {next && (
        <div>
          <span className="muted small">
            Poziom {next.level} („{next.name}”): leasing także na {next.classes.filter((c) => !tier.classes.includes(c)).map((c) => LEASE_CLASS_NAMES[c]).join(', ')}, limit do {fmtMoney(next.cap)}
          </span>
          <Requirements list={bankRequirements(stats, next.level)} />
        </div>
      )}
    </div>
  )
}

/** Zamknięta giełda: co trzeba, żeby giełda przyjęła firmę, i wykup abonamentu. */
export function MarketLocked() {
  const now = useGameNow(5000)
  const state = useGame()
  const buy = useGame((s) => s.buyMarketAccess)
  const list = marketRequirements(companyOf(state, now).stats)
  const ready = list.every(reqMet)
  return (
    <div className="locked pad">
      <h3>🔒 Giełda transportowa</h3>
      <p>
        Na giełdzie ładunki dają spedycje i duże firmy, a przewoźnika weryfikują: chcą firmy z historią. Na start szukaj kursów w ogłoszeniach. Giełda ma też
        abonament: {fmtMoney(MARKET_FEE_MONTH)} / mies. (naliczany co dobę).
      </p>
      <Requirements list={list} />
      <button className="primary" disabled={!ready} onClick={() => confirm(`Wykupić abonament giełdy za ${fmtMoney(MARKET_FEE_MONTH)} / mies.?`) && buy()}>
        Wykup abonament giełdy
      </button>
    </div>
  )
}
