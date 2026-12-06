import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'dark' | 'light'

/** Ustawienie interfejsu, osobno od zapisu gry (nie znika przy „Nowa gra”). */
export const useTheme = create<{ theme: Theme; toggle: () => void }>()(
  persist(
    (set, get) => ({
      theme: 'dark',
      toggle: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),
    }),
    { name: 'transport-theme' },
  ),
)

const apply = (theme: Theme) => {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}
apply(useTheme.getState().theme)
useTheme.subscribe((s) => apply(s.theme))

/** Kolory warstw mapy (MapLibre nie czyta zmiennych CSS). */
export const MAP_THEMES = {
  dark: {
    style: 'https://tiles.openfreemap.org/styles/fiord',
    drive: '#3b82f6',
    work: '#f97316',
    free: '#22c55e',
    wait: '#eab308',
    rest: '#2dd4bf',
    base: '#a78bfa',
    pickup: '#22c55e',
    dropoff: '#ef4444',
    order: '#f59e0b',
    approach: '#94a3b8',
    stroke: '#0f172a',
    halo: '#1e293b',
    text: '#e5e7eb',
    orderText: '#fcd34d',
  },
  light: {
    style: 'https://tiles.openfreemap.org/styles/liberty',
    drive: '#1d4ed8',
    work: '#ea580c',
    free: '#16a34a',
    wait: '#ca8a04',
    rest: '#0d9488',
    base: '#7c3aed',
    pickup: '#16a34a',
    dropoff: '#dc2626',
    order: '#f59e0b',
    approach: '#64748b',
    stroke: '#ffffff',
    halo: '#ffffff',
    text: '#1f2937',
    orderText: '#92400e',
  },
} as const

export type MapTheme = (typeof MAP_THEMES)[Theme]
export const mapTheme = (): MapTheme => MAP_THEMES[useTheme.getState().theme]
