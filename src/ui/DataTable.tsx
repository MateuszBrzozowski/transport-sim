import { type ReactNode, useEffect, useRef, useState } from 'react'

export interface Column<T> {
  key: string
  label: string
  render: (row: T) => ReactNode
  /** Wartość do sortowania; bez niej kolumny nie da się sortować. */
  sort?: (row: T) => number | string
  align?: 'right'
  title?: string
}

interface Props<T> {
  rows: T[]
  columns: Column<T>[]
  rowKey: (row: T) => string
  selectedKey?: string | null
  onRowClick?: (row: T) => void
  rowClass?: (row: T) => string
  initialSort?: { key: string; dir: 1 | -1 }
  empty?: ReactNode
  /** Najwyżej tyle wierszy (po sortowaniu); reszta tylko w liczniku. */
  limit?: number
  /** Druga sekcja pod belką, sortowana tak samo jak główna (bez sortowania: w kolejności podanej). */
  tail?: { label: ReactNode; rows: T[] } | null
}

/** Tabela z sortowaniem po kliknięciu w nagłówek. */
export function DataTable<T>(props: Props<T>) {
  const { rows, columns, rowKey, selectedKey, onRowClick, rowClass, initialSort, empty, limit, tail } = props
  const [sort, setSort] = useState(initialSort ?? null)
  const selectedRow = useRef<HTMLTableRowElement>(null)
  // Wybrany wiersz (np. z panelu bocznego) przewijamy do widoku; gdy już widać, nic się nie rusza.
  useEffect(() => {
    selectedRow.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedKey])
  const col = columns.find((c) => c.key === sort?.key)
  const sortRows = (list: T[]) =>
    col?.sort && sort
      ? [...list].sort((a, b) => {
          const x = col.sort!(a)
          const y = col.sort!(b)
          return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
        })
      : list
  const sorted = sortRows(rows)
  const shown = limit ? sorted.slice(0, limit) : sorted

  const renderRow = (row: T) => {
    const key = rowKey(row)
    return (
      <tr
        key={key}
        ref={key === selectedKey ? selectedRow : undefined}
        className={[key === selectedKey ? 'selected' : '', rowClass?.(row) ?? ''].join(' ')}
        onClick={() => onRowClick?.(row)}
      >
        {columns.map((c) => (
          <td key={c.key} className={c.align ?? ''}>
            {c.render(row)}
          </td>
        ))}
      </tr>
    )
  }

  return (
    <table className="table">
      <thead>
        <tr>
          {columns.map((c) => (
            <th
              key={c.key}
              className={[c.sort ? 'sortable' : '', c.align ?? ''].join(' ')}
              title={c.title}
              onClick={() => c.sort && setSort(sort?.key === c.key ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: 1 })}
            >
              {c.label}
              {sort?.key === c.key && (sort.dir === 1 ? ' ▲' : ' ▼')}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {shown.map(renderRow)}
        {sorted.length === 0 && (
          <tr>
            <td colSpan={columns.length} className="empty">
              {empty ?? 'Brak.'}
            </td>
          </tr>
        )}
        {shown.length < sorted.length && (
          <tr className="note">
            <td colSpan={columns.length}>
              Pokazano {shown.length} z {sorted.length}. Zawęź filtrami albo zmień sortowanie.
            </td>
          </tr>
        )}
        {tail && (
          <>
            <tr className="separator">
              <td colSpan={columns.length}>{tail.label}</td>
            </tr>
            {sortRows(tail.rows).map(renderRow)}
          </>
        )}
      </tbody>
    </table>
  )
}
