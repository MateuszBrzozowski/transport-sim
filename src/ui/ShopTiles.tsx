import { useState } from 'react'
import { BRAND_DISCLAIMER, CATALOG_TRAILERS, CATALOG_VEHICLES, type CatalogTrailer, type CatalogVehicle } from '../data/catalog'
import { bankTier, levelFor } from '../sim/company'
import { DEFAULT_LEASE, leaseTerms } from '../sim/ownership'
import { TRAILER_MODELS, VEHICLE_MODELS, type VehicleClass } from '../sim/vehicles'
import { leaseOwed, useGame } from '../store/game'
import { BankPanel } from './Company'
import { Filters } from './common'
import { fmtMoney } from './format'
import { LeaseRate, PriceCell, fuelText, trailerCap, useBankLevel, vehicleCap } from './Shop'

/**
 * Sklep w kafelkach: kategoria (wg prawa jazdy) → marka → modele. Typ zabudowy (np. wywrotka, HDS)
 * wybiera się przełącznikami na ekranie kategorii, bo w jednej marce bywa kilka typów.
 */

type Category = VehicleClass | 'trailer'
type Item = CatalogVehicle | CatalogTrailer

interface CategoryInfo {
  id: Category
  name: string
  license: string
  icon: string
  text: string
}

const CATEGORIES: CategoryInfo[] = [
  { id: 'van', name: 'Busy', license: 'kat. B', icon: '🚐', text: 'Do 3,5 t: przeprowadzki, paczki, drobnica. Najtańszy start.' },
  { id: 'rigid', name: 'Solówki', license: 'kat. C', icon: '🚚', text: 'Do kilkunastu ton: plandeka, chłodnia, wywrotka, HDS.' },
  { id: 'tractor', name: 'Ciągniki siodłowe', license: 'kat. C+E', icon: '🚛', text: 'Do naczep: pełne ładunki, trasy krajowe.' },
  { id: 'trailer', name: 'Naczepy', license: 'do ciągnika', icon: '▭', text: 'Firanka, chłodnia, wywrotka, cysterna, silos, laweta.' },
]

const itemsOf = (cat: Category): Item[] => (cat === 'trailer' ? CATALOG_TRAILERS : CATALOG_VEHICLES.filter((c) => VEHICLE_MODELS[c.type].cls === cat))
const typeName = (cat: Category, type: string) =>
  cat === 'trailer' ? TRAILER_MODELS[type as keyof typeof TRAILER_MODELS].name : VEHICLE_MODELS[type as keyof typeof VEHICLE_MODELS].name
const leaseCls = (cat: Category): VehicleClass => (cat === 'trailer' ? 'tractor' : cat)
const minPrice = (items: Item[]) => Math.min(...items.map((c) => c.price))
const plural = (n: number) => (n === 1 ? 'model' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'modele' : 'modeli')

export function ShopTiles({ onList }: { onList: () => void }) {
  const [cat, setCat] = useState<Category | null>(null)
  const [type, setType] = useState('')
  const [make, setMake] = useState<string | null>(null)
  const level = useBankLevel()
  const selection = useGame((s) => s.selection)
  const select = useGame((s) => s.selectShop)
  const selected = selection?.kind === 'shop' ? selection.id : null
  const owed = useGame((s) => leaseOwed(s, s.fixedPaidUntil))
  // Ile limitu leasingu zostanie po zakupie (przy domyślnej wpłacie), żeby od razu było widać, co się zmieści.
  const limitAfter = (price: number) => bankTier(level).limit - owed - price * (1 - DEFAULT_LEASE.down)
  const leaseOk = (c: Category) => bankTier(level).classes.includes(leaseCls(c))
  const lockText = (c: Category) => `🔒 leasing od poziomu ${levelFor(leaseCls(c))} banku`

  const goCat = (c: Category | null) => {
    setCat(c)
    setType('')
    setMake(null)
  }
  const catInfo = CATEGORIES.find((c) => c.id === cat)
  const inCat = cat ? itemsOf(cat).filter((c) => !type || c.type === type) : []
  const types = cat ? [...new Set(itemsOf(cat).map((c) => c.type))] : []
  const makes = [...new Set(inCat.map((c) => c.make))].sort((a, b) => a.localeCompare(b, 'pl'))
  const models = make ? inCat.filter((c) => c.make === make).sort((a, b) => a.price - b.price) : []

  return (
    <>
      <Filters>
        <nav className="crumbs">
          <button className={cat ? 'link' : 'current'} onClick={() => goCat(null)}>
            Sklep
          </button>
          {catInfo && (
            <>
              <span>›</span>
              <button className={make ? 'link' : 'current'} onClick={() => setMake(null)}>
                {catInfo.name} ({catInfo.license})
              </button>
            </>
          )}
          {make && (
            <>
              <span>›</span>
              <span className="current">{make}</span>
            </>
          )}
        </nav>
        {cat && types.length > 1 && (
          <div className="tabs">
            <button className={type === '' ? 'active' : ''} onClick={() => setType('')}>
              Wszystkie
            </button>
            {types.map((t) => (
              <button key={t} className={type === t ? 'active' : ''} onClick={() => setType(t)}>
                {typeName(cat, t)}
              </button>
            ))}
          </div>
        )}
        <button className="ghost push-right" onClick={onList} title="Cały katalog w tabeli, z sortowaniem">
          Widok: lista
        </button>
      </Filters>
      <BankPanel />

      {!cat && (
        <div className="tiles tiles-big">
          {CATEGORIES.map((c) => {
            const items = itemsOf(c.id)
            return (
              <button key={c.id} className="tile" onClick={() => goCat(c.id)}>
                <span className="tile-icon">{c.icon}</span>
                <strong>{c.name}</strong>
                <span className="tile-license">{c.license}</span>
                <span className="muted small">{c.text}</span>
                <span className="small">
                  {items.length} {plural(items.length)} · od {fmtMoney(minPrice(items))}
                </span>
                {!leaseOk(c.id) && <span className="tile-lock small">{lockText(c.id)}</span>}
              </button>
            )
          })}
        </div>
      )}

      {cat && !make && (
        <div className="tiles">
          {makes.map((m) => {
            const items = inCat.filter((c) => c.make === m)
            const mTypes = [...new Set(items.map((c) => typeName(cat, c.type)))]
            return (
              <button key={m} className="tile" onClick={() => setMake(m)}>
                <strong className="tile-make">{m}</strong>
                <span className="small">
                  {items.length} {plural(items.length)} · od {fmtMoney(minPrice(items))}
                </span>
                {(types.length > 1 || mTypes.length > 1) && <span className="muted small">{mTypes.join(', ')}</span>}
              </button>
            )
          })}
        </div>
      )}

      {cat && make && (
        <div className="tiles">
          {models.map((c) => {
            const vehicle = cat !== 'trailer'
            return (
              <button key={c.id} className={`tile model${c.id === selected ? ' active' : ''}`} onClick={() => select(vehicle ? 'vehicle' : 'trailer', c.id)}>
                <strong>{c.model}</strong>
                <span className="muted small">{typeName(cat, c.type)}</span>
                <span className="small">{vehicle ? vehicleCap(c as CatalogVehicle) : trailerCap(c as CatalogTrailer)}</span>
                {vehicle && (
                  <span className="muted small">
                    {(c as CatalogVehicle).hp} KM · {fuelText(c as CatalogVehicle)}/100 km
                  </span>
                )}
                <span className="tile-price">
                  <PriceCell price={c.price} est={c.est} />
                </span>
                <span className="small">
                  {leaseOk(cat) ? (
                    <>
                      leasing <LeaseRate monthly={leaseTerms(c.price, DEFAULT_LEASE, 0).monthly} />
                      {limitAfter(c.price) >= 0 ? (
                        <div className="sub">limit po zakupie: zostanie {fmtMoney(Math.round(limitAfter(c.price)))}</div>
                      ) : (
                        <div className="sub error">ponad limit leasingu o {fmtMoney(Math.round(-limitAfter(c.price)))}</div>
                      )}
                    </>
                  ) : (
                    <span className="tile-lock">{lockText(cat)}</span>
                  )}
                </span>
              </button>
            )
          })}
        </div>
      )}
      <p className="hint pad small">
        {BRAND_DISCLAIMER} Ceny netto, nowe, orientacyjne z ogłoszeń; „≈” to szacunek. Kliknij model, żeby kupić (formularz po prawej).
      </p>
    </>
  )
}
