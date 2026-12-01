import { clueTypes, type Mode } from '../domain/types'

export interface Settings { top: number; mode: Mode; limit: number | null; timer: boolean }
export interface Stats { wins: number; losses: number; points: number }
export interface Achievements { firstWin: boolean; threeWins: boolean }
export const defaultSettings: Settings = { top: 100, mode: 'combined', limit: 5, timer: false }
export const defaultStats: Stats = { wins: 0, losses: 0, points: 0 }
export const defaultAchievements: Achievements = { firstWin: false, threeWins: false }

const keys = { settings: 'aniguessr-settings-v1', stats: 'aniguessr-stats-v1', achievements: 'aniguessr-achievements-v1' } as const
export type PlayerData = { settings: Settings; stats: Stats; achievements: Achievements }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const count = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0
function valid<K extends keyof PlayerData>(kind: K, value: unknown): value is PlayerData[K] {
  if (!record(value)) return false
  if (kind === 'settings') return Number.isSafeInteger(value.top) && (value.top as number) > 0 &&
    (value.mode === 'combined' || clueTypes.some(type => type === value.mode)) &&
    (value.limit === null || (Number.isSafeInteger(value.limit) && (value.limit as number) > 0)) && typeof value.timer === 'boolean'
  if (kind === 'stats') return count(value.wins) && count(value.losses) && count(value.points)
  return typeof value.firstWin === 'boolean' && typeof value.threeWins === 'boolean'
}
export function readPlayer<K extends keyof PlayerData>(kind: K): PlayerData[K] | null {
  const raw = localStorage.getItem(keys[kind])
  if (raw === null) return null
  let value: unknown
  try { value = JSON.parse(raw) as unknown } catch { throw new Error(`Invalid saved ${kind}`) }
  if (!valid(kind, value)) throw new Error(`Invalid saved ${kind}`)
  return value
}
export function writePlayer<K extends keyof PlayerData>(kind: K, value: PlayerData[K]): void {
  if (!valid(kind, value)) throw new Error(`Invalid ${kind}`)
  localStorage.setItem(keys[kind], JSON.stringify(value))
}

// All read-modify-write operations, including resets, must use the same lock.
export async function updatePlayer<K extends 'stats' | 'achievements'>(kind: K, update: (value: PlayerData[K]) => PlayerData[K]): Promise<PlayerData[K]> {
  if (!navigator.locks) throw new Error('Web Locks unavailable; safe cross-tab saving is unsupported')
  return navigator.locks.request(`aniguessr-player-${kind}`, () => {
    const fallback = kind === 'stats' ? defaultStats : defaultAchievements
    const value = update(readPlayer(kind) ?? fallback as PlayerData[K])
    writePlayer(kind, value)
    return value
  })
}

export async function resetPlayerStats(): Promise<Stats> {
  if (!navigator.locks) throw new Error('Web Locks unavailable; safe cross-tab saving is unsupported')
  return navigator.locks.request('aniguessr-player-stats', () => {
    writePlayer('stats', defaultStats)
    return defaultStats
  })
}
