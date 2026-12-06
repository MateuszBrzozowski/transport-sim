import { type ReactNode, useEffect, useRef, useState } from 'react'

/**
 * Wykres kolumnowy w SVG (bez biblioteki): kilka serii obok siebie albo jedna seria ze znakiem (wynik ±).
 * Kolory tylko ze zmiennych motywu (`--viz-*` w index.css). Najechanie albo fokus na okres pokazuje wszystkie
 * wartości; te same liczby są w tabeli pod wykresami, więc podpowiedź niczego nie ukrywa.
 */

export interface Series {
  key: string
  name: string
  /** Zmienna CSS koloru, np. `var(--viz-1)`. */
  color: string
  values: number[]
  /** Kolor wartości ujemnych (seria ze znakiem). */
  negColor?: string
}

interface Props {
  title: string
  /** Etykiety okresów na osi (krótkie). */
  labels: string[]
  /** Pełne opisy okresów do podpowiedzi. */
  titles: string[]
  series: Series[]
  format: (v: number) => string
  /** Skrócony zapis wartości na osi Y. */
  formatAxis: (v: number) => string
  /** Okres w toku (ostatni) rysujemy półprzezroczyście. */
  partialLast?: boolean
  /** Dodatkowy wiersz podpowiedzi dla okresu (np. wynik, liczba zleceń). */
  extra?: (i: number) => ReactNode
  height?: number
}

const PAD = { top: 18, right: 8, bottom: 22, left: 52 }
const BAR_MAX = 24
const GAP = 2
const R = 4

/** „Ładne” podziałki osi: 0 i 3–5 kroków po 1/2/5 × 10^n. */
function ticks(min: number, max: number): number[] {
  const span = Math.max(max - min, 1)
  const raw = span / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  // Kwoty i liczby zleceń są całkowite: krok co najmniej 1 (inaczej podziałki zaokrąglają się do tej samej liczby).
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= 5) ?? 10 * mag)
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const out: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v) || 0)
  return out
}

/** Słupek zaokrąglony na końcu z danymi (4 px), prosty przy osi. */
function barPath(x: number, w: number, y0: number, y1: number): string {
  const h = Math.abs(y1 - y0)
  if (h < 0.5) return ''
  const r = Math.min(R, h, w / 2)
  if (y1 < y0) {
    return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`
  }
  return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 - r} V${y0} Z`
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

export function ColumnChart({ title, labels, titles, series, format, formatAxis, partialLast, extra, height = 170 }: Props) {
  const { ref, width } = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const n = labels.length
  const all = series.flatMap((s) => s.values)
  const tk = ticks(Math.min(0, ...all), Math.max(0, ...all))
  const lo = tk[0]
  const hi = tk[tk.length - 1]
  const plotW = Math.max(0, width - PAD.left - PAD.right)
  const plotH = height - PAD.top - PAD.bottom
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo || 1)) * plotH
  const band = n ? plotW / n : 0
  const barW = Math.max(2, Math.min(BAR_MAX, (band * 0.7 - GAP * (series.length - 1)) / series.length))
  const groupW = barW * series.length + GAP * (series.length - 1)
  const x0 = (i: number) => PAD.left + i * band + (band - groupW) / 2
  // Co która etykieta na osi X, żeby się nie nakładały.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 44))))

  return (
    <figure className="chart">
      <figcaption>
        <strong>{title}</strong>
        {series.length > 1 && (
          <span className="legend">
            {series.map((s) => (
              <span key={s.key}>
                <i style={{ background: s.color }} /> {s.name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <div className="chart-plot" ref={ref} style={{ height }} onMouseLeave={() => setHover(null)}>
        {width > 0 && all.every((v) => v === 0) && <div className="chart-empty muted small">brak w tych okresach</div>}
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={title}>
            {tk.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis' : 'grid'} />
                <text x={PAD.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="tick">
                  {formatAxis(v)}
                </text>
              </g>
            ))}
            {hover !== null && <rect x={PAD.left + hover * band} y={PAD.top} width={band} height={plotH} className="hover-band" />}
            {labels.map((l, i) => (
              <g key={i} opacity={partialLast && i === n - 1 ? 0.55 : 1}>
                {series.map((s, k) => {
                  const v = s.values[i]
                  const color = v < 0 && s.negColor ? s.negColor : s.color
                  return <path key={s.key} d={barPath(x0(i) + k * (barW + GAP), barW, y(0), y(v))} fill={color} />
                })}
                {i % every === (n - 1) % every && (
                  <text x={PAD.left + i * band + band / 2} y={height - 6} textAnchor="middle" className="tick">
                    {l}
                  </text>
                )}
              </g>
            ))}
            {labels.map((_, i) => (
              <rect
                key={i}
                x={PAD.left + i * band}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${titles[i]}: ${series.map((s) => `${s.name} ${format(s.values[i])}`).join(', ')}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            ))}
          </svg>
        )}
        {hover !== null && width > 0 && (
          <div className="chart-tip" style={hover < n / 2 ? { left: PAD.left + (hover + 1) * band + 6 } : { right: width - (PAD.left + hover * band) + 6 }}>
            <div className="muted small">
              {titles[hover]}
              {partialLast && hover === n - 1 ? ' (w toku)' : ''}
            </div>
            {series.map((s) => (
              <div key={s.key} className="tip-row">
                <i style={{ background: s.values[hover] < 0 && s.negColor ? s.negColor : s.color }} />
                <strong>{format(s.values[hover])}</strong> <span className="muted">{s.name}</span>
              </div>
            ))}
            {extra?.(hover)}
          </div>
        )}
      </div>
    </figure>
  )
}
