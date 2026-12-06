/**
 * Tablice rejestracyjne: wyróżnik powiatu (miasta) i losowa część.
 *
 * Wyróżniki: Kraków KK (od 2022), Poznań PY (od 2022), Wrocław DX (od 2024), Łódź EL, Szczecin ZS, Kalisz PK, Konin PN,
 * Ruda Śląska SL, Sopot GSP, Świnoujście ZSW, Żory SZO, Jastrzębie-Zdrój SJZ, Piekary Śląskie SPI, pow. tarnogórski STA
 * sprawdzone w pl.wikipedia.org/wiki/Tablice_rejestracyjne_w_Polsce (2026-12). Reszta z pamięci, do weryfikacji
 * (to tylko podpowiedź; gracz ustawia własny wyróżnik). Miejscowości, które nie są miastami na prawach powiatu,
 * dostają wyróżnik powiatu, w którym leżą.
 */
export const TOWN_PLATE: Record<string, string> = {
  warszawa: 'WA', wroclaw: 'DX', krakow: 'KK', lodz: 'EL', poznan: 'PY', gdansk: 'GD', szczecin: 'ZS', lublin: 'LU',
  bydgoszcz: 'CB', bialystok: 'BI', katowice: 'SK', gdynia: 'GA', czestochowa: 'SC', radom: 'WR', torun: 'CT', rzeszow: 'RZ',
  sosnowiec: 'SO', kielce: 'TK', olsztyn: 'NO', 'bielsko-biala': 'SB', gliwice: 'SG', zabrze: 'SZ', bytom: 'SY', 'zielona-gora': 'FZ',
  rybnik: 'SR', 'ruda-slaska': 'SL', opole: 'OP', tychy: 'ST', elblag: 'NE', plock: 'WP', 'gorzow-wielkopolski': 'FG',
  'dabrowa-gornicza': 'SD', tarnow: 'KT', koszalin: 'ZK', wloclawek: 'CW', walbrzych: 'DB', chorzow: 'SH', legnica: 'DL',
  kalisz: 'PK', grudziadz: 'CG', jaworzno: 'SJ', slupsk: 'GS', 'jastrzebie-zdroj': 'SJZ', 'nowy-sacz': 'KN', 'jelenia-gora': 'DJ',
  siedlce: 'WS', pila: 'PP', 'ostrow-wielkopolski': 'POS', myslowice: 'SM', lubin: 'DLU', konin: 'PN', inowroclaw: 'CIN',
  suwalki: 'BS', 'piotrkow-trybunalski': 'EP', stargard: 'ZST', gniezno: 'PGN', pruszkow: 'WPR', glogow: 'DGL', pabianice: 'EPA',
  'siemianowice-slaskie': 'SI', zory: 'SZO', leszno: 'PL', 'tarnowskie-gory': 'STA', 'ostrowiec-swietokrzyski': 'TOS', lomza: 'BL',
  elk: 'NEL', zamosc: 'LZ', chelm: 'LC', 'tomaszow-mazowiecki': 'ETM', przemysl: 'RP', mielec: 'RMI', tczew: 'GTC',
  'stalowa-wola': 'RST', 'kedzierzyn-kozle': 'OK', bedzin: 'SBE', 'biala-podlaska': 'LB', zgierz: 'EZG', swidnica: 'DSW',
  belchatow: 'EBE', legionowo: 'WL', 'piekary-slaskie': 'SPI', piaseczno: 'WPI', rumia: 'GWE', raciborz: 'SRC', ostroleka: 'WO',
  zawiercie: 'SZA', wejherowo: 'GWE', swietochlowice: 'SW', skierniewice: 'ES', 'starogard-gdanski': 'GST', 'wodzislaw-slaski': 'SWD',
  pulawy: 'LPU', krosno: 'RK', tarnobrzeg: 'RT', otwock: 'WOT', radomsko: 'ERA', debica: 'RDE', starachowice: 'TST', zabki: 'WWL',
  kolobrzeg: 'ZKL', kutno: 'EKU', marki: 'WWL', nysa: 'ONY', mikolow: 'SMI', ciechanow: 'WCI', 'skarzysko-kamienna': 'TSK',
  'minsk-mazowiecki': 'WM', sieradz: 'ESI', 'zdunska-wola': 'EZD', zyrardow: 'WZY', chojnice: 'GCH', swinoujscie: 'ZSW',
  szczecinek: 'ZSZ', swidnik: 'LSW', kwidzyn: 'GKW', malbork: 'GMB', boleslawiec: 'DBL', oswiecim: 'KOS', 'nowa-sol': 'FNW',
  knurow: 'SGL', wolomin: 'WWL', jaroslaw: 'RJA', zary: 'FZA', olesnica: 'DOL', sanok: 'RSA', 'czechowice-dziedzice': 'SBI',
  chrzanow: 'KCH', lebork: 'GLE', brzeg: 'OB', sochaczew: 'WSC', cieszyn: 'SCI', jaslo: 'RJS', 'grodzisk-mazowiecki': 'WGM',
  olkusz: 'KOL', 'nowy-targ': 'KNT', olawa: 'DOA', lubon: 'PZ', sopot: 'GSP', ilawa: 'NIL', krasnik: 'LKR', ostroda: 'NOS',
  wrzesnia: 'PWR', dzierzoniow: 'DDZ', 'pruszcz-gdanski': 'GDA', mlawa: 'WML', police: 'ZPL', zywiec: 'SZY', myszkow: 'SMY',
  czeladz: 'SBE', augustow: 'BAU', zgorzelec: 'DZG', swarzedz: 'PZ', bochnia: 'KBC', bielawa: 'DDZ', brodnica: 'CBR', srem: 'PSE',
  krotoszyn: 'PKR', 'nowy-dwor-mazowiecki': 'WND', gizycko: 'NGI', reda: 'GWE', lukow: 'LLU', kobylka: 'WWL',
  'czerwionka-leszczyny': 'SRB', lowicz: 'ELC', wieliczka: 'KWI', jarocin: 'PJA', gorlice: 'KGR', wyszkow: 'WWY', ketrzyn: 'NKE',
  wagrowiec: 'PWA', zakopane: 'KTT', klodzko: 'DKL', pszczyna: 'SPS', bilgoraj: 'LBL', turek: 'PTU', swiecie: 'CSW',
  'bielsk-podlaski': 'BBI', zagan: 'FZG', 'sroda-wielkopolska': 'PSR', skawina: 'KRA', walcz: 'PWL', koscian: 'PKS',
  koscierzyna: 'GKS', lubliniec: 'SLU', bialogard: 'ZBI', kluczbork: 'OKL', szczytno: 'NSZ', bartoszyce: 'NBA', swiebodzice: 'DSW',
  goleniow: 'ZGL', 'aleksandrow-lodzki': 'EZG', 'ostrow-mazowiecka': 'WOR', plonsk: 'WPL', polkowice: 'DPL', orzesze: 'SMI',
  'laziska-gorne': 'SMI', jawor: 'DJA', swiebodzin: 'FSW', grajewo: 'BGR', zambrow: 'BZA', piastow: 'WPR', mragowo: 'NMR',
  'nowa-ruda': 'DKL', sulejowek: 'WM', jozefow: 'WOT', sandomierz: 'TSA', rydultowy: 'SWD', dzialdowo: 'NDZ', lubartow: 'LLB',
  kolo: 'PKL', rawicz: 'PRA', gryfino: 'ZGR', wielun: 'EWI', gostyn: 'PGO', luban: 'DLB', trzcianka: 'PCT', strykow: 'EZG',
  blonie: 'WWE',
}

/** Podpowiedź wyróżnika dla bazy (po id miejscowości); nieznana miejscowość: brak podpowiedzi. */
export const suggestPlatePrefix = (townId: string): string | null => TOWN_PLATE[townId] ?? null

/** Litery w części losowej (bez B, D, I, O, Z, które myli się z cyframi). */
const LETTERS = 'ACEFGHJKLMNPRSTUVWXY'
const DIGITS = '0123456789'

/** Wzory części losowej: C = cyfra, L = litera. Wyróżnik 2-literowy: 5 znaków, 3-literowy: 4 lub 5. */
const PATTERNS_2 = ['CCCCC', 'CCCCL', 'CCCLL', 'CLCCC', 'CLLCC']
const PATTERNS_3 = ['LCCC', 'CCLL', 'CLCC', 'CCLC', 'CLLC', 'CCCLL', 'CCCCL']

/** Wyróżnik wpisany przez gracza: wielkie litery, 1–3 znaki, same litery. */
export function normalizePrefix(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 3)
}

/** Numer wpisany przez gracza: wielkie litery i cyfry, pojedyncze spacje, do 10 znaków. */
export function normalizePlate(s: string): string {
  return s
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 10)
}

/** Losowy numer z wyróżnikiem, różny od zajętych. */
export function randomPlate(prefix: string, rand: () => number, taken: Set<string>): string {
  const p = normalizePrefix(prefix) || 'X'
  const patterns = p.length >= 3 ? PATTERNS_3 : PATTERNS_2
  for (let i = 0; i < 1000; i++) {
    const pattern = patterns[Math.floor(rand() * patterns.length)]
    let tail = ''
    for (const ch of pattern) {
      const pool = ch === 'C' ? DIGITS : LETTERS
      tail += pool[Math.floor(rand() * pool.length)]
    }
    // Część losowa nie zaczyna się od zera (jak na prawdziwych tablicach).
    if (tail[0] === '0') continue
    const plate = `${p} ${tail}`
    if (!taken.has(plate)) return plate
  }
  throw new Error('Brak wolnych numerów rejestracyjnych')
}
