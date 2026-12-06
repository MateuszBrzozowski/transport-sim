import type { TrailerModelId, VehicleModelId } from '../sim/vehicles'

/**
 * Sklep: konkretne marki i modele. Typ (`type`) decyduje o rozgrywce (zabudowa, ładowność, prawo jazdy, mnożnik jazdy);
 * marka zmienia cenę i spalanie (później także awaryjność).
 *
 * Ceny w zł netto, nowe egzemplarze. Źródła (2025–2026, ogłoszenia dealerów i portali, nie cenniki producentów):
 * - ciągniki: nowe Volvo FH 540 ok. 550 tys. zł, Scania 500S ok. 547 tys. zł, Volvo FH 420 ok. 477 tys. zł,
 *   Scania 660S V8 4x2 ok. 153 tys. EUR (mobile.de, otomoto, truckscout24);
 * - wywrotki 8x4: Volvo FMX 460 ok. 596 tys. zł, Scania P420 ok. 142 tys. EUR (truck1, otomoto);
 * - busy: Ford Transit 350 ok. 117 tys. zł, Mercedes Sprinter 317 ok. 161 tys. zł (autocentrum);
 *   Renault Master 3,5 t L2H2 146 tys. zł, L3H2 154 tys. zł (cennik 2025 wg superauto.pl);
 * - naczepy: Schmitz Varios (firanka) od 30,9 tys. EUR, Schmitz SKO Cool (chłodnia) 60–67 tys. EUR, Krone Cool Liner ok. 295 tys. zł,
 *   Faymonville (laweta) ok. 209 tys. zł (otomoto, mobile.de).
 * Pozostałe kwoty (oznaczone `est`) to szacunki: brak jawnych cen nowych egzemplarzy, wyliczone z podobnych modeli i ceny zabudowy.
 * Modele w obrębie marki: różna moc, długość, kabina, zabudowa. Spalanie: mnożnik to szacunek (mocniejsze palą więcej,
 * aerodynamiczne mniej), do strojenia. Moc na razie tylko informacyjnie.
 *
 * Nazwy i znaki towarowe należą do ich właścicieli; gra nie jest powiązana z producentami (docs/pojazdy.md, „Sklep”).
 */

export interface CatalogVehicle {
  id: string
  make: string
  model: string
  type: VehicleModelId
  /** Moc silnika, KM (na razie tylko informacyjnie). */
  hp: number
  /** Cena netto, zł. */
  price: number
  /** Mnożnik spalania względem typu. */
  fuel: number
  /** Cena to szacunek, nie z ogłoszenia. */
  est?: boolean
}

export interface CatalogTrailer {
  id: string
  make: string
  model: string
  type: TrailerModelId
  price: number
  est?: boolean
}

/** Pozycja katalogu pojazdów: id, marka, model, typ, moc (KM), cena netto, mnożnik spalania, czy cena to szacunek. */
const v = (id: string, make: string, model: string, type: VehicleModelId, hp: number, price: number, fuel: number, est = true): CatalogVehicle => ({
  id,
  make,
  model,
  type,
  hp,
  price,
  fuel,
  ...(est && { est }),
})

const t = (id: string, make: string, model: string, type: TrailerModelId, price: number, est = true): CatalogTrailer => ({
  id,
  make,
  model,
  type,
  price,
  ...(est && { est }),
})

export const CATALOG_VEHICLES: CatalogVehicle[] = [
  // Busy do 3,5 t: furgon
  v('ford-transit-l2', 'Ford', 'Transit 350 L2H2', 'van', 130, 110_000, 0.98),
  v('ford-transit', 'Ford', 'Transit 350 L3H2', 'van', 130, 117_000, 1.0, false),
  v('ford-transit-l4', 'Ford', 'Transit 350 L4H3', 'van', 165, 128_000, 1.03),
  v('renault-master-l2', 'Renault', 'Master L2H2', 'van', 130, 146_000, 0.99, false),
  v('renault-master', 'Renault', 'Master L3H2', 'van', 140, 154_000, 1.01, false),
  v('renault-master-l4', 'Renault', 'Master L4H3', 'van', 170, 165_000, 1.04),
  v('mb-sprinter-315', 'Mercedes-Benz', 'Sprinter 315 CDI', 'van', 150, 148_000, 0.96),
  v('mb-sprinter', 'Mercedes-Benz', 'Sprinter 317 CDI', 'van', 170, 161_000, 0.97, false),
  v('mb-sprinter-319', 'Mercedes-Benz', 'Sprinter 319 CDI V6', 'van', 190, 182_000, 1.04),
  v('vw-crafter-l3', 'Volkswagen', 'Crafter 35 L3H3', 'van', 140, 135_000, 0.97),
  v('vw-crafter', 'Volkswagen', 'Crafter 35 L4H3', 'van', 177, 145_000, 0.99),
  v('man-tge', 'MAN', 'TGE 3.180 L4H3', 'van', 177, 150_000, 0.99),
  v('iveco-daily-14', 'Iveco', 'Daily 35S14 furgon', 'van', 136, 120_000, 1.0),
  v('iveco-daily', 'Iveco', 'Daily 35S16 furgon', 'van', 156, 130_000, 1.03),
  v('iveco-daily-18', 'Iveco', 'Daily 35S18 Hi-Matic furgon', 'van', 180, 142_000, 1.05),
  v('fiat-ducato-l3', 'Fiat', 'Ducato L3H2', 'van', 140, 108_000, 1.0),
  v('fiat-ducato', 'Fiat', 'Ducato Maxi L4H2', 'van', 180, 115_000, 1.02),
  v('citroen-jumper', 'Citroën', 'Jumper L3H2', 'van', 140, 110_000, 1.0),
  v('peugeot-boxer', 'Peugeot', 'Boxer L4H2', 'van', 165, 118_000, 1.02),
  v('opel-movano', 'Opel', 'Movano L3H2', 'van', 140, 112_000, 1.0),
  // Busy do 3,5 t: plandeka na 10 palet
  v('iveco-daily-tarp-16', 'Iveco', 'Daily 35S16 plandeka 10 EP', 'van_tarp', 156, 165_000, 0.98),
  v('iveco-daily-tarp', 'Iveco', 'Daily 35S18 plandeka 10 EP', 'van_tarp', 180, 175_000, 1.0),
  v('iveco-daily-tarp-21', 'Iveco', 'Daily 35S21 plandeka 10 EP', 'van_tarp', 207, 185_000, 1.04),
  v('renault-master-tarp', 'Renault', 'Master plandeka 10 EP', 'van_tarp', 170, 175_000, 1.02),
  v('mb-sprinter-tarp-316', 'Mercedes-Benz', 'Sprinter 316 plandeka 10 EP', 'van_tarp', 163, 190_000, 0.96),
  v('mb-sprinter-tarp', 'Mercedes-Benz', 'Sprinter 317 plandeka 10 EP', 'van_tarp', 170, 200_000, 0.97),
  v('mb-sprinter-tarp-319', 'Mercedes-Benz', 'Sprinter 319 plandeka 10 EP', 'van_tarp', 190, 215_000, 1.03),
  v('vw-crafter-tarp', 'Volkswagen', 'Crafter 35 plandeka 10 EP', 'van_tarp', 177, 185_000, 0.99),
  v('ford-transit-tarp', 'Ford', 'Transit 350 plandeka 10 EP', 'van_tarp', 165, 160_000, 1.01),
  // Solówki 18 t: firanka
  v('man-tgm-tarp-250', 'MAN', 'TGM 18.250 firanka', 'rigid_tarp', 250, 365_000, 0.97),
  v('man-tgm-tarp', 'MAN', 'TGM 18.290 firanka', 'rigid_tarp', 290, 380_000, 1.0),
  v('man-tgm-tarp-320', 'MAN', 'TGM 18.320 firanka', 'rigid_tarp', 320, 395_000, 1.03),
  v('daf-xd-tarp-330', 'DAF', 'XD 330 firanka', 'rigid_tarp', 330, 375_000, 0.96),
  v('daf-xd-tarp', 'DAF', 'XD 370 firanka', 'rigid_tarp', 370, 390_000, 0.98),
  v('daf-xd-tarp-410', 'DAF', 'XD 410 firanka', 'rigid_tarp', 410, 405_000, 1.01),
  v('mb-atego-tarp-1627', 'Mercedes-Benz', 'Atego 1627 firanka', 'rigid_tarp', 272, 370_000, 0.98),
  v('mb-atego-tarp', 'Mercedes-Benz', 'Atego 1630 firanka', 'rigid_tarp', 299, 385_000, 1.0),
  v('mb-actros-tarp', 'Mercedes-Benz', 'Actros 1835 firanka', 'rigid_tarp', 354, 420_000, 1.02),
  v('volvo-fl-tarp-250', 'Volvo', 'FL 250 firanka', 'rigid_tarp', 250, 385_000, 0.97),
  v('volvo-fl-tarp', 'Volvo', 'FL 280 firanka', 'rigid_tarp', 280, 400_000, 0.99),
  v('volvo-fe-tarp', 'Volvo', 'FE 320 firanka', 'rigid_tarp', 320, 420_000, 1.02),
  v('renault-d-tarp', 'Renault Trucks', 'D Wide 18 t 280 firanka', 'rigid_tarp', 280, 370_000, 1.03),
  v('renault-d-tarp-320', 'Renault Trucks', 'D Wide 18 t 320 firanka', 'rigid_tarp', 320, 385_000, 1.05),
  v('iveco-eurocargo-tarp', 'Iveco', 'Eurocargo ML180E28 firanka', 'rigid_tarp', 280, 360_000, 1.02),
  v('iveco-eurocargo-tarp-32', 'Iveco', 'Eurocargo ML180E32 firanka', 'rigid_tarp', 320, 375_000, 1.04),
  v('scania-p-tarp', 'Scania', 'P 280 4x2 firanka', 'rigid_tarp', 280, 410_000, 0.96),
  v('scania-p-tarp-320', 'Scania', 'P 320 4x2 firanka', 'rigid_tarp', 320, 425_000, 0.98),
  // Solówki 18 t: chłodnia
  v('man-tgm-reefer', 'MAN', 'TGM 18.290 chłodnia', 'rigid_reefer', 290, 470_000, 1.0),
  v('man-tgm-reefer-320', 'MAN', 'TGM 18.320 chłodnia', 'rigid_reefer', 320, 485_000, 1.03),
  v('daf-xd-reefer', 'DAF', 'XD 370 chłodnia', 'rigid_reefer', 370, 480_000, 0.98),
  v('daf-xd-reefer-410', 'DAF', 'XD 410 chłodnia', 'rigid_reefer', 410, 495_000, 1.01),
  v('mb-atego-reefer', 'Mercedes-Benz', 'Atego 1630 chłodnia', 'rigid_reefer', 299, 475_000, 1.0),
  v('mb-actros-reefer', 'Mercedes-Benz', 'Actros 1840 chłodnia', 'rigid_reefer', 394, 515_000, 1.03),
  v('volvo-fe-reefer', 'Volvo', 'FE 320 chłodnia', 'rigid_reefer', 320, 500_000, 1.0),
  v('volvo-fl-reefer', 'Volvo', 'FL 280 chłodnia', 'rigid_reefer', 280, 480_000, 0.98),
  v('scania-p-reefer', 'Scania', 'P 320 4x2 chłodnia', 'rigid_reefer', 320, 510_000, 0.97),
  v('renault-d-reefer', 'Renault Trucks', 'D Wide 18 t 320 chłodnia', 'rigid_reefer', 320, 465_000, 1.04),
  v('iveco-eurocargo-reefer', 'Iveco', 'Eurocargo ML180E32 chłodnia', 'rigid_reefer', 320, 455_000, 1.04),
  // Wywrotki 8x4
  v('volvo-fmx-tipper', 'Volvo', 'FMX 460 8x4 wywrotka', 'rigid_tipper', 460, 596_000, 1.0, false),
  v('volvo-fmx-tipper-500', 'Volvo', 'FMX 500 8x4 wywrotka', 'rigid_tipper', 500, 620_000, 1.03),
  v('scania-p-tipper', 'Scania', 'P 420 8x4 wywrotka', 'rigid_tipper', 420, 605_000, 0.97, false),
  v('scania-g-tipper', 'Scania', 'G 460 8x4 wywrotka', 'rigid_tipper', 460, 630_000, 0.99),
  v('scania-xt-tipper', 'Scania', 'R 500 XT 8x4 wywrotka', 'rigid_tipper', 500, 665_000, 1.02),
  v('man-tgs-tipper', 'MAN', 'TGS 41.440 8x4 wywrotka', 'rigid_tipper', 440, 560_000, 1.01),
  v('man-tgs-tipper-480', 'MAN', 'TGS 41.480 8x4 wywrotka', 'rigid_tipper', 480, 580_000, 1.03),
  v('mb-arocs-tipper', 'Mercedes-Benz', 'Arocs 4142 8x4 wywrotka', 'rigid_tipper', 421, 575_000, 1.0),
  v('mb-arocs-tipper-4145', 'Mercedes-Benz', 'Arocs 4145 8x4 wywrotka', 'rigid_tipper', 449, 590_000, 1.02),
  v('daf-xdc-tipper', 'DAF', 'XDC 450 8x4 wywrotka', 'rigid_tipper', 450, 570_000, 0.99),
  v('renault-c-tipper', 'Renault Trucks', 'C 460 8x4 wywrotka', 'rigid_tipper', 460, 555_000, 1.03),
  v('iveco-xway-tipper', 'Iveco', 'X-Way 460 8x4 wywrotka', 'rigid_tipper', 460, 540_000, 1.04),
  // Skrzynia z HDS
  v('scania-p-hds', 'Scania', 'P 410 6x4 + HDS Hiab', 'rigid_hds', 410, 650_000, 0.97),
  v('scania-g-hds', 'Scania', 'G 450 6x4 + HDS Hiab X-HiDuo', 'rigid_hds', 450, 690_000, 0.99),
  v('man-tgs-hds', 'MAN', 'TGS 26.440 6x4 + HDS Palfinger', 'rigid_hds', 440, 630_000, 1.0),
  v('man-tgs-hds-480', 'MAN', 'TGS 26.480 6x4 + HDS Palfinger', 'rigid_hds', 480, 650_000, 1.02),
  v('volvo-fm-hds', 'Volvo', 'FM 460 6x4 + HDS Hiab', 'rigid_hds', 460, 640_000, 0.99),
  v('volvo-fmx-hds', 'Volvo', 'FMX 500 6x4 + HDS Hiab', 'rigid_hds', 500, 680_000, 1.03),
  v('mb-arocs-hds', 'Mercedes-Benz', 'Arocs 2645 6x4 + HDS Palfinger', 'rigid_hds', 449, 645_000, 1.01),
  v('daf-xdc-hds', 'DAF', 'XDC 450 6x4 + HDS Fassi', 'rigid_hds', 450, 620_000, 0.99),
  v('iveco-xway-hds', 'Iveco', 'X-Way 460 6x4 + HDS Fassi', 'rigid_hds', 460, 600_000, 1.04),
  // Ciągniki siodłowe
  v('volvo-fm-tractor', 'Volvo', 'FM 460 4x2', 'tractor', 460, 500_000, 0.99),
  v('volvo-fh-460', 'Volvo', 'FH 460 4x2', 'tractor', 460, 520_000, 0.98),
  v('volvo-fh', 'Volvo', 'FH 500 4x2', 'tractor', 500, 535_000, 1.0),
  v('volvo-fh-aero', 'Volvo', 'FH Aero 500 4x2', 'tractor', 500, 575_000, 0.96),
  v('volvo-fh-540', 'Volvo', 'FH 540 4x2', 'tractor', 540, 550_000, 1.03, false),
  v('volvo-fh16', 'Volvo', 'FH16 750 4x2', 'tractor', 750, 720_000, 1.15),
  v('scania-r-410', 'Scania', 'R 410 4x2', 'tractor', 410, 515_000, 0.95),
  v('scania-r', 'Scania', 'R 450 4x2', 'tractor', 450, 545_000, 0.97, false),
  v('scania-s-500', 'Scania', 'S 500 4x2', 'tractor', 500, 547_000, 0.99, false),
  v('scania-s-540', 'Scania', 'S 540 4x2', 'tractor', 540, 590_000, 1.01),
  v('scania-s-660', 'Scania', 'S 660 V8 4x2', 'tractor', 660, 655_000, 1.1, false),
  v('daf-xf-450', 'DAF', 'XF 450 FT', 'tractor', 450, 495_000, 0.97),
  v('daf-xg', 'DAF', 'XG 480 FT', 'tractor', 480, 520_000, 0.98),
  v('daf-xg-530', 'DAF', 'XG 530 FT', 'tractor', 530, 545_000, 1.01),
  v('daf-xgp-530', 'DAF', 'XG+ 530 FT', 'tractor', 530, 570_000, 1.0),
  v('mb-actros-1845', 'Mercedes-Benz', 'Actros L 1845', 'tractor', 449, 515_000, 0.97),
  v('mb-actros', 'Mercedes-Benz', 'Actros L 1848', 'tractor', 476, 535_000, 0.99),
  v('mb-actros-1853', 'Mercedes-Benz', 'Actros L 1853', 'tractor', 530, 565_000, 1.02),
  v('mb-actros-f', 'Mercedes-Benz', 'Actros F 1845', 'tractor', 449, 490_000, 0.99),
  v('man-tgx-440', 'MAN', 'TGX 18.440', 'tractor', 440, 495_000, 0.98),
  v('man-tgx', 'MAN', 'TGX 18.470', 'tractor', 470, 515_000, 1.0),
  v('man-tgx-520', 'MAN', 'TGX 18.520', 'tractor', 520, 540_000, 1.02),
  v('man-tgx-640', 'MAN', 'TGX 18.640 Individual Lion S', 'tractor', 640, 620_000, 1.1),
  v('renault-t-440', 'Renault Trucks', 'T 440', 'tractor', 440, 470_000, 1.0),
  v('renault-t', 'Renault Trucks', 'T 480', 'tractor', 480, 490_000, 1.02),
  v('renault-t-high', 'Renault Trucks', 'T High 520', 'tractor', 520, 530_000, 1.04),
  v('iveco-sway-460', 'Iveco', 'S-Way 460', 'tractor', 460, 460_000, 1.02),
  v('iveco-sway', 'Iveco', 'S-Way 490', 'tractor', 490, 475_000, 1.04),
  v('iveco-sway-530', 'Iveco', 'S-Way 530', 'tractor', 530, 495_000, 1.06),
]

export const CATALOG_TRAILERS: CatalogTrailer[] = [
  // Firanki
  t('schmitz-varios', 'Schmitz Cargobull', 'S.CS Varios firanka', 'semi_tarp', 132_000, false),
  t('schmitz-mega', 'Schmitz Cargobull', 'S.CS Mega firanka', 'semi_tarp', 140_000),
  t('schmitz-universal', 'Schmitz Cargobull', 'S.CS Universal firanka', 'semi_tarp', 125_000),
  t('krone-profi', 'Krone', 'Profi Liner', 'semi_tarp', 135_000),
  t('krone-mega', 'Krone', 'Mega Liner', 'semi_tarp', 142_000),
  t('krone-paper', 'Krone', 'Paper Liner', 'semi_tarp', 148_000),
  t('wielton-curtain', 'Wielton', 'Curtain Master', 'semi_tarp', 120_000),
  t('wielton-curtain-mega', 'Wielton', 'Curtain Master Mega', 'semi_tarp', 128_000),
  t('koegel-cargo', 'Kögel', 'Cargo', 'semi_tarp', 128_000),
  t('koegel-mega', 'Kögel', 'Mega', 'semi_tarp', 135_000),
  t('schwarzmueller-tarp', 'Schwarzmüller', 'S-Serie firanka', 'semi_tarp', 130_000),
  // Chłodnie
  t('schmitz-sko', 'Schmitz Cargobull', 'S.KO Cool', 'semi_reefer', 265_000, false),
  t('schmitz-sko-double', 'Schmitz Cargobull', 'S.KO Cool Doppelstock', 'semi_reefer', 285_000, false),
  t('krone-cool', 'Krone', 'Cool Liner', 'semi_reefer', 295_000, false),
  t('krone-cool-double', 'Krone', 'Cool Liner Doppelstock', 'semi_reefer', 310_000),
  t('lamberet-sr2', 'Lamberet', 'SR2 Green Liner', 'semi_reefer', 260_000),
  t('chereau-inogam', 'Chereau', 'Inogam', 'semi_reefer', 270_000),
  t('wielton-thermo', 'Wielton', 'Thermo Master', 'semi_reefer', 245_000),
  // Wywrotki
  t('schmitz-ski', 'Schmitz Cargobull', 'S.KI 24 wywrotka', 'semi_tipper', 190_000),
  t('schmitz-ski-light', 'Schmitz Cargobull', 'S.KI Light wywrotka', 'semi_tipper', 180_000),
  t('wielton-nw', 'Wielton', 'NW3 wywrotka', 'semi_tipper', 165_000),
  t('wielton-ns', 'Wielton', 'NS3 Strong Master wywrotka', 'semi_tipper', 175_000),
  t('meiller-mhps', 'Meiller', 'MHPS 44/3 wywrotka', 'semi_tipper', 195_000),
  t('koegel-mulde', 'Kögel', 'Mulde wywrotka', 'semi_tipper', 182_000),
  // Cysterny
  t('kassbohrer-tank', 'Kässbohrer', 'K.SSL cysterna', 'semi_tank', 260_000),
  t('kassbohrer-tank-alu', 'Kässbohrer', 'K.SSL Alu cysterna', 'semi_tank', 285_000),
  t('feldbinder-tank', 'Feldbinder', 'TSA 30.3 cysterna', 'semi_tank', 280_000),
  t('magyar-tank', 'Magyar', 'cysterna spożywcza', 'semi_tank', 270_000),
  t('schwarzmueller-tank', 'Schwarzmüller', 'cysterna paliwowa', 'semi_tank', 265_000),
  // Silosy
  t('feldbinder-silo', 'Feldbinder', 'EUT 35.3 silos', 'semi_silo', 270_000),
  t('feldbinder-silo-40', 'Feldbinder', 'EUT 40.3 silos', 'semi_silo', 285_000),
  t('spitzer-silo', 'Spitzer', 'SF 2735 silos', 'semi_silo', 265_000),
  t('spitzer-silo-alu', 'Spitzer', 'SF 2440 AL silos', 'semi_silo', 255_000),
  t('kassbohrer-silo', 'Kässbohrer', 'K.SSK silos', 'semi_silo', 275_000),
  // Lawety niskopodwoziowe
  t('faymonville-lowbed', 'Faymonville', 'MultiMAX laweta', 'semi_lowbed', 210_000, false),
  t('faymonville-megamax', 'Faymonville', 'MegaMAX laweta', 'semi_lowbed', 240_000),
  t('goldhofer-lowbed', 'Goldhofer', 'STZ-VP 3 laweta', 'semi_lowbed', 260_000),
  t('nooteboom-osds', 'Nooteboom', 'OSDS laweta', 'semi_lowbed', 245_000),
  t('doll-lowbed', 'Doll', 'Vario laweta', 'semi_lowbed', 235_000),
  t('wielton-lowbed', 'Wielton', 'NNP laweta', 'semi_lowbed', 195_000),
]

const vehicleById = new Map(CATALOG_VEHICLES.map((c) => [c.id, c]))
const trailerById = new Map(CATALOG_TRAILERS.map((c) => [c.id, c]))

export function catalogVehicle(id: string): CatalogVehicle {
  const c = vehicleById.get(id)
  if (!c) throw new Error(`Nieznany model pojazdu: ${id}`)
  return c
}

export function catalogTrailer(id: string): CatalogTrailer {
  const c = trailerById.get(id)
  if (!c) throw new Error(`Nieznany model naczepy: ${id}`)
  return c
}

/** Np. „Volvo FH 500 4x2”. */
export const makeModel = (c: { make: string; model: string }) => `${c.make} ${c.model}`

export const BRAND_DISCLAIMER = 'Nazwy i znaki towarowe należą do ich właścicieli. Gra nie jest powiązana z producentami.'
