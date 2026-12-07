import type { Feature, FeatureCollection, Geometry } from 'geojson'
import {
  type GeoJSONSource,
  type SymbolLayerSpecification,
  LngLatBounds, Map as MlMap, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef } from 'react'
import { jobKey, vehicleView } from '../sim/job'
import { offerById } from '../sim/market'
import type { LngLat, Offer } from '../sim/types'
import { nowInGame, useGame } from '../store/game'
import { mapTheme, useTheme } from '../ui/theme'

// Kafelki: darmowe style OpenFreeMap (bez klucza API), adres zależy od motywu (`ui/theme.ts`).
const FONT = ['Noto Sans Bold']

// MapLibre 6 szuka workera obok swojego modułu, a Vite (dev i build) przenosi pliki,
// więc bez tego worker się nie ładuje: mapa jest pusta i nie odpala zdarzenia 'load'.
// Import `?url` sprawia, że Vite sam poda poprawny adres pliku.
setWorkerUrl(workerUrl)

const CLICKABLE = ['trucks', 'orders', 'order-ends', 'base']

export function MapView() {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const map = new MlMap({
      container: containerRef.current!,
      style: mapTheme().style,
      center: [19.3, 52.0],
      zoom: 5.6,
      maxBounds: [
        [9, 47],
        [30, 57.5],
      ],
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'top-left')
    const stopInset = followDrawer(map, containerRef.current!)

    let raf = 0
    let unsubscribe = () => {}

    // 'style.load' odpala przy starcie i po każdej zmianie stylu (motywu):
    // nowy styl nie ma naszych ikon, źródeł ani warstw, więc dodajemy je od nowa.
    let prevSelection = ''
    map.on('style.load', () => {
      addIcons(map)
      addLayers(map)
      syncStatic(map)
    })

    map.on('load', () => {
      const sync = () => {
        if (!ready(map)) return
        syncStatic(map)
        const sel = useGame.getState().selection
        const key = JSON.stringify(sel)
        if (key !== prevSelection) {
          prevSelection = key
          focusSelection(map)
        }
      }
      sync()
      unsubscribe = useGame.subscribe(sync)

      const frame = () => {
        if (ready(map)) syncTrucks(map)
        raf = requestAnimationFrame(frame)
      }
      frame()
    })

    const unsubscribeTheme = useTheme.subscribe((s, prev) => {
      if (s.theme !== prev.theme) map.setStyle(mapTheme().style, { diff: false })
    })

    const hitsAt = (x: number, y: number) =>
      map.getLayer('base')
        ? map.queryRenderedFeatures(
            [
              [x - 8, y - 8],
              [x + 8, y + 8],
            ],
            { layers: CLICKABLE },
          )
        : []

    map.on('click', (e) => {
      const hits = hitsAt(e.point.x, e.point.y)
      const game = useGame.getState()
      const first = (layer: string) => hits.find((f) => f.layer.id === layer)
      const truck = first('trucks')
      if (truck) return game.selectVehicle(String(truck.properties.id))
      const order = first('orders') ?? first('order-ends')
      if (order) {
        const id = String(order.properties.id)
        return game.orders.some((o) => o.id === id) ? game.selectOrder(id) : game.selectOffer(id)
      }
      if (first('base')) return game.selectBase()
      game.clearSelection()
    })

    map.on('mousemove', (e) => {
      map.getCanvas().style.cursor = hitsAt(e.point.x, e.point.y).length > 0 ? 'pointer' : ''
    })

    return () => {
      cancelAnimationFrame(raf)
      stopInset()
      unsubscribe()
      unsubscribeTheme()
      map.remove()
    }
  }, [])

  return <div ref={containerRef} className="map" />
}

type Props = Record<string, string | number | boolean>
const feature = (geometry: Geometry, properties: Props = {}): Feature => ({ type: 'Feature', geometry, properties })
const point = (pos: LngLat, props?: Props) => feature({ type: 'Point', coordinates: pos }, props)
const lineF = (coords: LngLat[], props?: Props) => feature({ type: 'LineString', coordinates: coords }, props)
const fc = (features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const source = (map: MlMap, id: string) => map.getSource(id) as GeoJSONSource
/** Czy nasze warstwy są w stylu (w trakcie zmiany motywu ich nie ma). */
const ready = (map: MlMap) => !!map.getSource('trucks')

function addLayers(map: MlMap) {
  const COLORS = mapTheme()
  for (const id of ['base', 'orders', 'order-ends', 'job-routes', 'preview', 'trucks']) {
    map.addSource(id, { type: 'geojson', data: fc([]) })
  }
  const label = (field: string, size = 12, offset = 1.3): SymbolLayerSpecification['layout'] => ({
    'text-field': ['get', field],
    'text-font': FONT,
    'text-size': size,
    'text-offset': [0, offset],
    'text-anchor': 'top',
    'text-optional': true,
  })
  const halo = { 'text-halo-color': COLORS.halo, 'text-halo-width': 2 }

  map.addLayer({
    id: 'job-routes',
    type: 'line',
    source: 'job-routes',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['get', 'color'],
      'line-width': ['case', ['get', 'selected'], 5, 3],
      'line-opacity': ['case', ['get', 'selected'], 0.9, 0.35],
    },
  })
  map.addLayer({
    id: 'preview',
    type: 'line',
    source: 'preview',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-dasharray': [1.5, 1.2] },
  })
  map.addLayer({
    id: 'orders',
    type: 'circle',
    source: 'orders',
    paint: {
      'circle-radius': 6,
      'circle-color': COLORS.order,
      'circle-stroke-color': COLORS.stroke,
      'circle-stroke-width': 2,
    },
  })
  map.addLayer({
    id: 'order-labels',
    type: 'symbol',
    source: 'orders',
    layout: { ...label('label', 11, 0.9) },
    paint: { 'text-color': COLORS.orderText, ...halo },
  })
  map.addLayer({
    id: 'order-ends',
    type: 'circle',
    source: 'order-ends',
    paint: {
      'circle-radius': 9,
      'circle-color': ['get', 'color'],
      'circle-stroke-color': COLORS.stroke,
      'circle-stroke-width': 2.5,
    },
  })
  map.addLayer({
    id: 'order-end-labels',
    type: 'symbol',
    source: 'order-ends',
    layout: { ...label('label', 12, 1.2), 'text-allow-overlap': true },
    paint: { 'text-color': COLORS.text, ...halo },
  })
  map.addLayer({
    id: 'base',
    type: 'symbol',
    source: 'base',
    layout: {
      'icon-image': 'base',
      'icon-allow-overlap': true,
      ...label('label', 13, 1.4),
      'text-allow-overlap': true,
    },
    paint: { 'text-color': COLORS.base, ...halo },
  })
  map.addLayer({
    id: 'trucks',
    type: 'symbol',
    source: 'trucks',
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['case', ['get', 'selected'], 1.25, 0.95],
      'icon-rotate': ['get', 'bearing'],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      ...label('name', 11, 1.6),
    },
    paint: { 'text-color': COLORS.text, ...halo },
  })
}

/** Rzeczy, które zmieniają się tylko po akcjach gracza i po rozliczeniu etapów. */
function syncStatic(map: MlMap) {
  const COLORS = mapTheme()
  const { base, vehicles, orders, selection, plan, seed } = useGame.getState()
  const selectedId = selection?.kind === 'order' || selection?.kind === 'offer' ? selection.id : null
  const selectedVehicleId = selection?.kind === 'vehicle' ? selection.id : null

  const atBase = vehicles.filter((v) => v.atBase && v.jobs.length === 0).length
  source(map, 'base').setData(fc([point(base.pos, { label: `Baza ${base.name}${atBase ? ` · ${atBase} poj.` : ''}` })]))

  // Giełdy nie rysujemy (byłoby nieczytelnie); tylko zlecenia gracza czekające na załadunek.
  source(map, 'orders').setData(
    fc(
      orders
        .filter((o) => o.status === 'accepted' && o.id !== selectedId)
        .map((o) => point(o.from.pos, { id: o.id, label: `#${o.no}` })),
    ),
  )

  // Punkty A i B: wybranej oferty/zlecenia, zadania rozwiniętego w kolejce pojazdu albo jego bieżącego zlecenia.
  const focusKey = selection?.kind === 'vehicle' ? (selection.job ?? null) : null
  const selectedJobs = vehicles.find((v) => v.id === selectedVehicleId)?.jobs ?? []
  const focusJob = focusKey ? (selectedJobs.find((j) => jobKey(j) === focusKey) ?? null) : null
  const vehicleOrderId = focusKey ? focusJob?.orderId : selectedJobs.find((j) => j.orderId)?.orderId
  const highlightedId = selectedId ?? vehicleOrderId ?? null
  const highlighted: Offer | null = highlightedId
    ? (orders.find((o) => o.id === highlightedId) ?? offerById(seed, highlightedId))
    : null
  source(map, 'order-ends').setData(
    fc(
      highlighted
        ? [
            point(highlighted.from.pos, { id: highlighted.id, color: COLORS.pickup, label: `A: ${highlighted.from.name}` }),
            point(highlighted.to.pos, { id: highlighted.id, color: COLORS.dropoff, label: `B: ${highlighted.to.name}` }),
          ]
        : [],
    ),
  )

  // Pozostała część tras pojazdów (wszystkie zadania z kolejki); zadanie rozwinięte w kolejce w całości i tylko ono wyróżnione.
  const now = nowInGame()
  source(map, 'job-routes').setData(
    fc(
      vehicles.flatMap((v) =>
        v.jobs.flatMap((job) =>
          job.phases.flatMap((p) =>
            p.kind === 'drive' && (p.endAt > now || job === focusJob)
              ? [
                  lineF(p.route.coords, {
                    selected: focusJob ? job === focusJob : v.id === selectedVehicleId || (!!job.orderId && job.orderId === selectedId),
                    color: job.kind === 'order' && p === job.phases.find((x) => x.kind === 'drive') ? COLORS.approach : COLORS.drive,
                  }),
                ]
              : [],
          ),
        ),
      ),
    ),
  )

  const preview: Feature[] = []
  if (plan?.aToB.status === 'ready') preview.push(lineF(plan.aToB.value.coords, { color: COLORS.order }))
  if (plan?.toA?.status === 'ready') preview.push(lineF(plan.toA.value.coords, { color: COLORS.approach }))
  source(map, 'preview').setData(fc(preview))
}

/** Pozycje ciężarówek, co klatkę. Stojące w bazie widać w etykiecie bazy. */
function syncTrucks(map: MlMap) {
  const { vehicles, selection } = useGame.getState()
  const now = nowInGame()
  source(map, 'trucks').setData(
    fc(
      vehicles
        .filter((v) => v.jobs.length > 0 || !v.atBase)
        .map((v) => {
          const view = vehicleView(v, now)
          return point(view.pos, {
            id: v.id,
            name: v.name,
            bearing: view.bearing,
            icon: `truck-${view.mode}`,
            selected: selection?.kind === 'vehicle' && selection.id === v.id,
          })
        }),
    ),
  )
}

/** Po ilu ms bez zmiany wysokości panelu uznajemy, że animacja się skończyła. */
const INSET_SETTLE_MS = 80

/**
 * Dolny panel nachodzi na mapę (mapa ma stały rozmiar, więc animacja panelu jej nie szarpie).
 * Po animacji mapa dostaje widoczną część jako `padding`: przybliżenia i środkowanie celują w to, co widać,
 * a obraz zostaje na miejscu (środek przestawiamy na punkt, który już jest na środku widocznej części).
 */
function followDrawer(map: MlMap, container: HTMLElement): () => void {
  const workspace = container.closest('.workspace') as HTMLElement | null
  const drawer = workspace?.querySelector('.drawer') as HTMLElement | null
  if (!workspace || !drawer) return () => {}
  let timer = 0
  const apply = () => {
    const bottom = Math.min(drawer.offsetHeight, container.clientHeight - 60)
    if (map.getPadding().bottom === bottom) return
    const center = map.unproject([container.clientWidth / 2, (container.clientHeight - bottom) / 2])
    map.jumpTo({ center, padding: { top: 0, left: 0, right: 0, bottom } })
  }
  const obs = new ResizeObserver(() => {
    // Kontrolki mapy (np. atrybucja) idą za panelem na bieżąco, sama mapa dopiero po animacji.
    workspace.style.setProperty('--drawer-h', `${drawer.offsetHeight}px`)
    clearTimeout(timer)
    timer = window.setTimeout(apply, INSET_SETTLE_MS)
  })
  obs.observe(drawer)
  obs.observe(container)
  return () => {
    clearTimeout(timer)
    obs.disconnect()
  }
}

function focusSelection(map: MlMap) {
  const { selection, vehicles, orders, base, seed } = useGame.getState()
  if (!selection) return
  if (selection.kind === 'base') return map.easeTo({ center: base.pos, duration: 700 })
  if (selection.kind === 'trailer') {
    const t = useGame.getState().trailers.find((x) => x.id === selection.id)
    const owner = vehicles.find((v) => v.id === t?.vehicleId)
    const pos = owner ? vehicleView(owner, nowInGame()).pos : t?.pos
    if (pos) map.easeTo({ center: pos, duration: 700 })
    return
  }
  if (selection.kind === 'vehicle') {
    const v = vehicles.find((x) => x.id === selection.id)
    const job = selection.job ? v?.jobs.find((j) => jobKey(j) === selection.job) : null
    if (job) return fitRoute(map, job.phases.flatMap((p) => (p.kind === 'drive' ? p.route.coords : [])))
    if (v && (v.jobs.length > 0 || !v.atBase)) map.easeTo({ center: vehicleView(v, nowInGame()).pos, duration: 700 })
    else map.easeTo({ center: base.pos, duration: 700 })
    return
  }
  const o = orders.find((x) => x.id === selection.id) ?? offerById(seed, selection.id)
  if (!o) return
  fitRoute(map, [o.from.pos, o.to.pos])
}

/** Przybliża mapę do punktów (trasy, A i B) w widocznej części mapy. */
function fitRoute(map: MlMap, coords: LngLat[]) {
  if (!coords.length) return
  const bounds = coords.reduce((b, c) => b.extend(c), new LngLatBounds(coords[0], coords[0]))
  // Odstęp od brzegów mniejszy, gdy panel zasłania prawie całą mapę (inaczej trasa się nie zmieści).
  const visible = map.getContainer().clientHeight - (map.getPadding().bottom ?? 0)
  const padding = Math.max(10, Math.min(120, (visible - 60) / 2))
  map.fitBounds(bounds, { padding, maxZoom: 11, duration: 700 })
}

/** Ikony rysowane na canvasie. Strzałka jest skierowana na północ i obracana wg kierunku jazdy. */
function addIcons(map: MlMap) {
  const COLORS = mapTheme()
  const draw = (name: string, color: string, shape: 'arrow' | 'dot' | 'house') => {
    const size = 48
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = color
    ctx.strokeStyle = COLORS.stroke
    ctx.lineWidth = 4
    if (shape === 'house') {
      ctx.beginPath()
      ctx.roundRect(5, 5, 38, 38, 8)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.moveTo(24, 12)
      ctx.lineTo(36, 23)
      ctx.lineTo(33, 23)
      ctx.lineTo(33, 35)
      ctx.lineTo(15, 35)
      ctx.lineTo(15, 23)
      ctx.lineTo(12, 23)
      ctx.closePath()
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.arc(24, 24, 18, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      if (shape === 'arrow') {
        ctx.moveTo(24, 11)
        ctx.lineTo(34, 32)
        ctx.lineTo(24, 27)
        ctx.lineTo(14, 32)
        ctx.closePath()
      } else {
        ctx.arc(24, 24, 7, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    if (map.hasImage(name)) map.removeImage(name)
    map.addImage(name, ctx.getImageData(0, 0, size, size), { pixelRatio: 2 })
  }
  draw('truck-drive', COLORS.drive, 'arrow')
  draw('truck-work', COLORS.work, 'dot')
  draw('truck-free', COLORS.free, 'dot')
  draw('truck-wait', COLORS.wait, 'dot')
  draw('truck-rest', COLORS.rest, 'dot')
  draw('truck-base', COLORS.base, 'dot')
  draw('base', COLORS.base, 'house')
}
