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

export function getSleeveFlagSpec(countryCode?: string | null): SleeveFlagSpec {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_SLEEVE_FLAGS[code] || DEFAULT_SLEEVE_FLAG
}
