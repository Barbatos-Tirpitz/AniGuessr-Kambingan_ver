// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings, defaultStats, readPlayer, resetPlayerStats, updatePlayer, writePlayer } from './player'

const locksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks')
beforeEach(() => localStorage.clear())
afterEach(() => {
  if (locksDescriptor) Object.defineProperty(navigator, 'locks', locksDescriptor)
  else Reflect.deleteProperty(navigator, 'locks')
  vi.restoreAllMocks()
})
describe('local player data', () => {
  it('keeps settings and stats separate', () => {
    writePlayer('settings', { ...defaultSettings, timer: true })
    writePlayer('stats', { wins: 2, losses: 1, points: 200 })
    writePlayer('stats', defaultStats)
    expect(readPlayer('stats')).toEqual(defaultStats)
    expect(readPlayer('settings')?.timer).toBe(true)
    expect(readPlayer('achievements')).toBeNull()
  })
  it('reports corrupt and unavailable storage rather than treating it as success', () => {
    localStorage.setItem('aniguessr-settings-v1', '{"top":0}')
    expect(() => readPlayer('settings')).toThrow('Invalid saved settings')
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(() => writePlayer('stats', defaultStats)).toThrow('quota')
    spy.mockRestore()
  })
  it('serializes concurrent results and achievement merges without touching settings', async () => {
    let queue = Promise.resolve()
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (name: string, callback: () => void) => {
        void name
        const result = queue.then(callback)
        queue = result.then(() => {})
        return result
      },
    } })
    writePlayer('settings', { ...defaultSettings, timer: true })
    writePlayer('stats', { wins: 3, losses: 1, points: 400 })
    await Promise.all([
      updatePlayer('stats', stats => ({ ...stats, wins: stats.wins + 1, points: stats.points + 150 })),
      updatePlayer('stats', stats => ({ ...stats, losses: stats.losses + 1 })),
      updatePlayer('achievements', value => ({ ...value, firstWin: true })),
      updatePlayer('achievements', value => ({ ...value, threeWins: true })),
    ])
    expect(readPlayer('stats')).toEqual({ wins: 4, losses: 2, points: 550 })
    expect(readPlayer('achievements')).toEqual({ firstWin: true, threeWins: true })
    expect(readPlayer('settings')?.timer).toBe(true)
    await updatePlayer('stats', () => ({ ...defaultStats }))
    expect(readPlayer('achievements')).toEqual({ firstWin: true, threeWins: true })
  })
  it('rejects unsupported locks and storage failures instead of racing', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
    await expect(updatePlayer('stats', stats => stats)).rejects.toThrow('Web Locks unavailable')
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (name: string, callback: () => void) => { void name; return Promise.resolve().then(callback) } } })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    await expect(updatePlayer('stats', stats => stats)).rejects.toThrow('quota')
  })
  it('resets corrupt stats under the player lock without reading them', async () => {
    localStorage.setItem('aniguessr-stats-v1', '{')
    let locked = false
    Object.defineProperty(navigator, 'locks', { configurable: true, value: {
      request: (name: string, callback: () => void) => {
        expect(name).toBe('aniguessr-player-stats')
        locked = true
        return Promise.resolve().then(callback)
      },
    } })
    await expect(resetPlayerStats()).resolves.toEqual(defaultStats)
    expect(locked).toBe(true)
    expect(readPlayer('stats')).toEqual(defaultStats)
  })
})
