export interface BibAccentTheme {
  stripe1: string
  stripe2: string
}

const COUNTRY_BIB_ACCENTS: Record<string, BibAccentTheme> = {
  POL: { stripe1: '#ffffff', stripe2: '#ef4444' },
  AUT: { stripe1: '#ef4444', stripe2: '#ffffff' },
  NOR: { stripe1: '#ef4444', stripe2: '#ffffff' },
  GER: { stripe1: '#ef4444', stripe2: '#facc15' },
  JPN: { stripe1: '#ffffff', stripe2: '#dc2626' },
  SLO: { stripe1: '#ffffff', stripe2: '#22c55e' },
  SUI: { stripe1: '#ffffff', stripe2: '#ef4444' },
  FIN: { stripe1: '#ffffff', stripe2: '#38bdf8' },
  USA: { stripe1: '#ef4444', stripe2: '#ffffff' },
  BUL: { stripe1: '#ffffff', stripe2: '#ef4444' },
  FRA: { stripe1: '#ffffff', stripe2: '#ef4444' },
  ITA: { stripe1: '#ffffff', stripe2: '#22c55e' },
  EST: { stripe1: '#38bdf8', stripe2: '#ffffff' },
  KAZ: { stripe1: '#38bdf8', stripe2: '#facc15' },
  UKR: { stripe1: '#38bdf8', stripe2: '#facc15' },
  CZE: { stripe1: '#ffffff', stripe2: '#ef4444' },
  CAN: { stripe1: '#ffffff', stripe2: '#ef4444' },
  ROU: { stripe1: '#facc15', stripe2: '#ef4444' },
  TUR: { stripe1: '#ffffff', stripe2: '#ef4444' },
  SVK: { stripe1: '#ffffff', stripe2: '#ef4444' },
  SWE: { stripe1: '#facc15', stripe2: '#38bdf8' },
  KOR: { stripe1: '#ef4444', stripe2: '#3b82f6' },
  CHN: { stripe1: '#facc15', stripe2: '#ef4444' },
}

const DEFAULT_BIB_ACCENT: BibAccentTheme = {
  stripe1: '#38bdf8',
  stripe2: '#e2e8f0',
}

export function getBibAccentTheme(countryCode?: string | null): BibAccentTheme {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_BIB_ACCENTS[code] || DEFAULT_BIB_ACCENT
}
