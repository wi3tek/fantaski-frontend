export type SleeveFlagKind =
  | 'bands'
  | 'japan'
  | 'nordic'
  | 'swiss'
  | 'czech'
  | 'usa'

export interface SleeveFlagSpec {
  kind: SleeveFlagKind
  /** Paski poziome od góry rękawa (2 lub 3 kolory) lub tło główne dla japan/nordic/swiss */
  colors: string[]
  /** Kolor dodatkowy (np. krzyż wewnętrzny dla nordic, trójkąt dla czech, koło dla japan) */
  accent?: string
  /** Zewnętrzna obwódka krzyża (np. biel w fladze Norwegii) */
  crossBorder?: string
}

export interface UnderSuitColors {
  suitTop: string
  suitBottom: string
  isLight?: boolean
}

const COUNTRY_SLEEVE_FLAGS: Record<string, SleeveFlagSpec> = {
  POL: { kind: 'bands', colors: ['#ffffff', '#dc2626'] },
  AUT: { kind: 'bands', colors: ['#dc2626', '#ffffff', '#dc2626'] },
  GER: { kind: 'bands', colors: ['#111827', '#dc2626', '#eab308'] },
  JPN: { kind: 'japan', colors: ['#ffffff'], accent: '#dc2626' },
  NOR: { kind: 'nordic', colors: ['#dc2626'], crossBorder: '#ffffff', accent: '#1e3a8a' },
  FIN: { kind: 'nordic', colors: ['#ffffff'], accent: '#1d4ed8' },
  SWE: { kind: 'nordic', colors: ['#1d4ed8'], accent: '#facc15' },
  SUI: { kind: 'swiss', colors: ['#dc2626'], accent: '#ffffff' },
  SLO: { kind: 'bands', colors: ['#ffffff', '#2563eb', '#dc2626'] },
  SVK: { kind: 'bands', colors: ['#ffffff', '#1d4ed8', '#dc2626'] },
  CZE: { kind: 'czech', colors: ['#ffffff', '#dc2626'], accent: '#1d4ed8' },
  FRA: { kind: 'bands', colors: ['#1d4ed8', '#ffffff', '#dc2626'] },
  ITA: { kind: 'bands', colors: ['#16a34a', '#ffffff', '#dc2626'] },
  BUL: { kind: 'bands', colors: ['#ffffff', '#16a34a', '#dc2626'] },
  EST: { kind: 'bands', colors: ['#1d4ed8', '#111827', '#ffffff'] },
  UKR: { kind: 'bands', colors: ['#2563eb', '#facc15'] },
  KAZ: { kind: 'bands', colors: ['#06b6d4', '#facc15', '#06b6d4'] },
  ROU: { kind: 'bands', colors: ['#1e3a8a', '#facc15', '#dc2626'] },
  CAN: { kind: 'bands', colors: ['#dc2626', '#ffffff', '#dc2626'] },
  USA: { kind: 'usa', colors: ['#1e3a8a', '#dc2626', '#ffffff'] },
  TUR: { kind: 'japan', colors: ['#dc2626'], accent: '#ffffff' },
  KOR: { kind: 'japan', colors: ['#ffffff'], accent: '#2563eb' },
  CHN: { kind: 'bands', colors: ['#dc2626', '#facc15', '#dc2626'] },
}

const DEFAULT_SLEEVE_FLAG: SleeveFlagSpec = {
  kind: 'bands',
  colors: ['#38bdf8', '#e2e8f0'],
}

/**
 * Jednokolorowe kombinezony pod białym plastronem, zróżnicowane odcieniami między reprezentacjami.
 */
const COUNTRY_UNDER_SUITS: Record<string, UnderSuitColors> = {
  POL: { suitTop: '#e2e8f0', suitBottom: '#cbd5e1', isLight: true }, // Biały / chłodny srebrzysty
  GER: { suitTop: '#18181b', suitBottom: '#030712' },                 // Głęboka czerń
  AUT: { suitTop: '#991b1b', suitBottom: '#450a0a' },                 // Austriacki bordo/karmazyn
  SUI: { suitTop: '#dc2626', suitBottom: '#7f1d1d' },                 // Żywsza szwajcarska czerwień
  NOR: { suitTop: '#1e3a8a', suitBottom: '#0f172a' },                 // Królewski granat
  FIN: { suitTop: '#0284c7', suitBottom: '#075985' },                 // Lodowy błękit
  SLO: { suitTop: '#16a34a', suitBottom: '#064e3b' },                 // Szmaragdowa zieleń
  ITA: { suitTop: '#0f766e', suitBottom: '#134e4a' },                 // Ciemny sosnowy / morska zieleń
  JPN: { suitTop: '#475569', suitBottom: '#1e293b' },                 // Stalowy grafit
  FRA: { suitTop: '#2563eb', suitBottom: '#1e40af' },                 // Francuski niebieski
  USA: { suitTop: '#312e81', suitBottom: '#1e1b4b' },                 // Ciemne indygo
  CAN: { suitTop: '#881337', suitBottom: '#4c0519' },                 // Wiśniowy bordo
  CZE: { suitTop: '#0369a1', suitBottom: '#0c4a6e' },                 // Czeski błękit morski
  SVK: { suitTop: '#3b82f6', suitBottom: '#1d4ed8' },                 // Słowacki jasny kobalt
  BUL: { suitTop: '#4d7c0f', suitBottom: '#365314' },                 // Oliwkowa zieleń
  KAZ: { suitTop: '#0891b2', suitBottom: '#164e63' },                 // Kazachski turkus
  UKR: { suitTop: '#1d4ed8', suitBottom: '#1e3a8a' },                 // Ukraiński kobalt
  EST: { suitTop: '#334155', suitBottom: '#0f172a' },                 // Estoński ciemny łupkowy
  SWE: { suitTop: '#1e40af', suitBottom: '#172554' },                 // Szwedzki błękit królewski
  ROU: { suitTop: '#a16207', suitBottom: '#713f12' },                 // Złocista ochra
  TUR: { suitTop: '#b91c1c', suitBottom: '#7f1d1d' },                 // Czerwień
  KOR: { suitTop: '#dbeafe', suitBottom: '#93c5fd', isLight: true },  // Jasny błękitno-biały
  CHN: { suitTop: '#be123c', suitBottom: '#881337' },                 // Ciemna czerwień
}

const DEFAULT_UNDER_SUIT: UnderSuitColors = {
  suitTop: '#334155',
  suitBottom: '#0f172a',
}

export function getSleeveFlagSpec(countryCode?: string | null): SleeveFlagSpec {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_SLEEVE_FLAGS[code] || DEFAULT_SLEEVE_FLAG
}

export function getUnderSuitColors(countryCode?: string | null): UnderSuitColors {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_UNDER_SUITS[code] || DEFAULT_UNDER_SUIT
}
