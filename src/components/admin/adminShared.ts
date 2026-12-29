export function getAdminHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }
}

export type AdminTabKey =
  | 'scraper'
  | 'trainings'
  | 'athletes'
  | 'review'
  | 'users'
  | 'neural'
  | 'messages'
  | 'fantasy'

export const ADMIN_TAB_KEYS: AdminTabKey[] = [
  'scraper',
  'trainings',
  'athletes',
  'review',
  'users',
  'neural',
  'messages',
  'fantasy',
]

export function isAdminTabKey(val: unknown): val is AdminTabKey {
  return typeof val === 'string' && ADMIN_TAB_KEYS.includes(val as AdminTabKey)
}
