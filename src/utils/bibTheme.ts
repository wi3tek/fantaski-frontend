export interface JumperSuitPalette {
  torso: string
  sleeves: string
  trim: string
}

/**
 * Wyraziste, rozróżnialne palety kombinezonów reprezentacji narodowych (góra + rękawy raglanowe + lamówka),
 * tak aby Polska, Austria, Japonia i Norwegia nie zlewały się w jeden kolor.
 */
const COUNTRY_SUIT_PALETTES: Record<string, JumperSuitPalette> = {
  // POL: Biało-czerwoni (biały kombinezon + czerwone rękawy)
  POL: { torso: '#f1f5f9', sleeves: '#dc2626', trim: '#ef4444' },
  // AUT: Czerwony korpus + ciemnoszare/grafitowe rękawy
  AUT: { torso: '#b91c1c', sleeves: '#1e293b', trim: '#f8fafc' },
  // JPN: Ciemny antracyt/grafit + karmazynowo-złoty akcent
  JPN: { torso: '#18181b', sleeves: '#e11d48', trim: '#facc15' },
  // NOR: Królewski granat + czerwone mankiety/akcent
  NOR: { torso: '#1e3a8a', sleeves: '#2563eb', trim: '#ef4444' },
  // GER: Ciemna czerń + złote/żółte rękawy
  GER: { torso: '#18181b', sleeves: '#eab308', trim: '#ef4444' },
  // SLO: Szmaragdowa zieleń + ciemny granat/grafit rękawy
  SLO: { torso: '#16a34a', sleeves: '#0f172a', trim: '#86efac' },
  // SUI: Jasna szwajcarska czerwień + białe rękawy
  SUI: { torso: '#dc2626', sleeves: '#f1f5f9', trim: '#ffffff' },
  // FIN: Lodowy błękit + białe rękawy
  FIN: { torso: '#0284c7', sleeves: '#e0f2fe', trim: '#38bdf8' },
  // USA: Granat + białe rękawy z czerwonym akcentem
  USA: { torso: '#1e40af', sleeves: '#f1f5f9', trim: '#ef4444' },
  // CAN: Bordowo-czarny + czerwone rękawy
  CAN: { torso: '#334155', sleeves: '#be123c', trim: '#f8fafc' },
  // CZE: Kobalt + biało-czerwone akcenty
  CZE: { torso: '#1d4ed8', sleeves: '#dc2626', trim: '#ffffff' },
  // FRA: Francuski niebieski + białe rękawy
  FRA: { torso: '#2563eb', sleeves: '#f8fafc', trim: '#ef4444' },
  // ITA: Włoska zieleń + białe rękawy
  ITA: { torso: '#15803d', sleeves: '#f1f5f9', trim: '#ef4444' },
  // BUL: Ciemna zieleń + czerwone rękawy
  BUL: { torso: '#166534', sleeves: '#dc2626', trim: '#ffffff' },
  // KAZ: Turkus + złote rękawy
  KAZ: { torso: '#0891b2', sleeves: '#eab308', trim: '#38bdf8' },
  // UKR: Niebieski + żółte rękawy
  UKR: { torso: '#1d4ed8', sleeves: '#facc15', trim: '#38bdf8' },
  // EST: Kobalt + czarne rękawy
  EST: { torso: '#1d4ed8', sleeves: '#0f172a', trim: '#ffffff' },
  // ROU: Granat + żółte rękawy
  ROU: { torso: '#1e3a8a', sleeves: '#facc15', trim: '#ef4444' },
  // SVK: Błękit + czerwone rękawy
  SVK: { torso: '#1e40af', sleeves: '#dc2626', trim: '#ffffff' },
  // TUR: Czerwień + ciemny granat
  TUR: { torso: '#b91c1c', sleeves: '#0f172a', trim: '#ffffff' },
  // SWE: Niebieski + żółte rękawy
  SWE: { torso: '#1d4ed8', sleeves: '#facc15', trim: '#38bdf8' },
  // KOR: Biały + granatowe rękawy
  KOR: { torso: '#f8fafc', sleeves: '#1e3a8a', trim: '#ef4444' },
  // CHN: Czerwony + złote rękawy
  CHN: { torso: '#b91c1c', sleeves: '#facc15', trim: '#ffffff' },
}

const DEFAULT_SUIT_PALETTE: JumperSuitPalette = {
  torso: '#0369a1',
  sleeves: '#0f172a',
  trim: '#38bdf8',
}

export function getJumperSuitPalette(countryCode?: string | null): JumperSuitPalette {
  const code = String(countryCode || '').trim().toUpperCase()
  return COUNTRY_SUIT_PALETTES[code] || DEFAULT_SUIT_PALETTE
}
