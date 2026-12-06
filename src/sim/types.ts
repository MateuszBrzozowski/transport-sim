import type { Hos, RestKind } from './hos'
import type { Body, TrailerModelId, VehicleModelId } from './vehicles'

/** [długość, szerokość] — kolejność jak w GeoJSON i MapLibre. */
export type LngLat = [number, number]

export interface Place {
  id: string
  name: string
  pos: LngLat
}

/** Trasa po drogach: wierzchołki i skumulowany czas dojazdu do każdego z nich. */
export interface Route {
  coords: LngLat[]
  /** cumTime[i] = sekundy od startu do wierzchołka i; cumTime[0] = 0. */
  cumTime: number[]
  distanceM: number
  durationS: number
}

/** Postój kierowcy w trakcie jazdy: po `atS` sekundach jazdy po trasie, trwa `ms`. */
export interface DriveRest {
  atS: number
  ms: number
  kind: RestKind
}

/**
 * Jeden etap zadania. Czasy to czas gry w ms epoki.
 * Jazda może mieć w środku przerwy i odpoczynki kierowcy (`rests`); `endAt` je obejmuje.
 * `rest` to odpoczynek kierowcy poza jazdą (np. przed załadunkiem, który nie zmieściłby się w dniu pracy).
 */
export type Phase =
  | { kind: 'drive'; label: string; route: Route; startAt: number; endAt: number; rests?: DriveRest[] }
  | {
      kind: 'load' | 'unload' | 'wait'
      label: string
      pos: LngLat
      startAt: number
      endAt: number
      /** Postój przed wyjazdem (wyjazd „na czas”): pojazd stoi tam, gdzie skończył poprzednie zadanie. */
      depart?: boolean
    }
  | { kind: 'rest'; rest: RestKind; label: string; pos: LngLat; startAt: number; endAt: number }

/**
 * Zadanie pojazdu: ciąg etapów policzony z góry w chwili przydziału.
 * `order` = zlecenie, `return` = powrót do bazy, `trailer` = dojazd po naczepę i podpięcie jej na miejscu.
 */
export interface Job {
  kind: 'order' | 'return' | 'trailer'
  orderId: string | null
  phases: Phase[]
  /** Pod koniec zadania pojazd stoi tutaj (do opisu „okolice: …”). */
  endPlaceName: string
  /** Zadanie `trailer`: naczepa, którą ciągnik podepnie na końcu (do tej chwili jest dla niego zarezerwowana). */
  trailerId?: string
  /** Czy zadanie kończy się w bazie (`return` zawsze; `trailer`, gdy naczepa stoi w bazie). */
  endAtBase?: boolean
  /** Zlecenie: wyjazd tak, żeby zdążyć na okno załadunku (zamiast od razu). */
  departOnTime?: boolean
}

export interface Vehicle {
  id: string
  name: string
  model: VehicleModelId
  /** Podpięta naczepa (tylko ciągnik). */
  trailerId: string | null
  /** Gdzie stoi, gdy nie ma zadań. */
  pos: LngLat
  atBase: boolean
  /** Opis miejsca postoju poza bazą. */
  locName: string
  /** Kolejka zadań; pierwsze to bieżące, kolejne zaczynają się po końcu poprzedniego. */
  jobs: Job[]
  /** Indeks ostatniego etapu bieżącego zadania, którego rozpoczęcie trafiło do dziennika. */
  loggedPhase: number
}

/** Prawo jazdy: B do 3,5 t, C solówki, C+E zestawy (wyższa obejmuje niższe). */
export type License = 'B' | 'C' | 'CE'

/** Kierowca. Przypisany na stałe do pojazdu (zmiana tylko w bazie, gdy pojazd nie ma zadań). */
export interface Driver {
  id: string
  name: string
  license: License
  /** Koszt pracodawcy za dobę (pensja brutto + składki), zł. */
  wageDay: number
  vehicleId: string | null
  hiredAt: number
  /** Do kiedy naliczono pensję (naliczamy o północy). */
  paidUntil: number
  /**
   * Czas pracy na chwilę `hos.at`. Stan na dowolny moment dalej liczy `driverHos`
   * z zadań pojazdu (zakończone zadania są tu wliczone przy rozliczeniu).
   */
  hos: Hos
}

/** Naczepa. Podpięta jedzie z ciągnikiem; odpięta stoi w `pos`. */
export interface Trailer {
  id: string
  name: string
  model: TrailerModelId
  /** Ciągnik, do którego jest podpięta. */
  vehicleId: string | null
  pos: LngLat
  atBase: boolean
  locName: string
}

/** Punkt załadunku albo rozładunku: konkretne miejsce w miejscowości. */
export interface Stop {
  townId: string
  name: string
  pos: LngLat
}

export type Reach = 'local' | 'regional' | 'national'

/** Oferta na giełdzie. Wynika z ziarna gry i czasu, więc nie jest zapisywana. */
export interface Offer {
  id: string
  no: number
  from: Stop
  to: Stop
  reach: Reach
  /** Szacowana długość trasy po drogach (linia prosta × współczynnik). */
  estKm: number
  cargo: string
  bodies: Body[]
  weightKg: number
  /** Palety EUR; 0 = towar nie na paletach. */
  pallets: number
  /** Stawka za kurs w zł (płatna po rozładunku). */
  price: number
  loadS: number
  unloadS: number
  /** Okno załadunku. */
  loadFrom: number
  loadTo: number
  /** Termin rozładunku. */
  deliverBy: number
  publishedAt: number
  /** Po tym czasie oferta znika z giełdy. */
  expiresAt: number
}

/**
 * Zlecenie wzięte przez gracza. `accepted` = przyjęte, bez pojazdu;
 * `assigned` = przydzielone pojazdowi (zaplanowane albo w realizacji).
 */
export interface Order extends Offer {
  status: 'accepted' | 'assigned' | 'done' | 'cancelled'
  acceptedAt: number
  /** Do kiedy rezygnacja jest darmowa. */
  freeCancelUntil: number
  vehicleId: string | null
  /** Czy gracz dostał już ostrzeżenie o minionym oknie załadunku. */
  lateNotified: boolean
  doneAt?: number
  lateLoad?: boolean
  lateDelivery?: boolean
  /** Anulowane po terminie darmowej rezygnacji. */
  penalty?: boolean
  /** Rozliczenie: zapłata za kurs (stawka) i kary (zł, dodatnie). */
  paid?: number
  penaltyZl?: number
}

export interface GameEvent {
  at: number
  text: string
  /** Wyróżnione zdarzenie, np. ciężarówka skończyła zlecenie i czeka. */
  important?: boolean
  /** Ostrzeżenie, np. spóźnienie. */
  warn?: boolean
}
