/**
 * Centralny helper sezonu FIS.
 * - Lipiec–grudzień (getMonth() >= 6) -> rok + 1 (np. 2026-12-28 -> "2027")
 * - Styczeń–czerwiec (getMonth() < 6) -> rok (np. 2027-02-15 -> "2027", 2027-07-01 -> "2028")
 */
export function getCurrentFisSeason(date: Date = new Date()): string {
  const year = date.getFullYear()
  const month = date.getMonth()
  return String(year + (month >= 6 ? 1 : 0))
}

/**
 * Zwraca etykietę zakresu sezonu FIS, np. "2027" -> "2026/2027".
 */
export function getFisSeasonRangeLabel(season: string | number): string {
  const year = Number(season)
  if (!Number.isFinite(year) || year < 1950) return String(season)
  return `${year - 1}/${year}`
}

/**
 * Buduje listę kodów sezonów malejąco od bieżącego sezonu FIS (lub następnego przy includeNext=true).
 */
export function buildFisSeasonOptions(
  count = 4,
  includeNext = false,
  date: Date = new Date(),
): string[] {
  const current = Number(getCurrentFisSeason(date))
  const start = current + (includeNext ? 1 : 0)
  const total = Math.max(0, Math.floor(count))
  const options: string[] = []
  for (let i = 0; i < total; i++) {
    options.push(String(start - i))
  }
  return options
}
