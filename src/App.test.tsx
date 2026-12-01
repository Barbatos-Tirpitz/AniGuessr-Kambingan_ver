// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { InstalledPack } from './domain/types'
import type { ReadyClue } from './components/organisms/GameBoard'
import App from './App'
import { loadActive } from './data/pack'
import { prepareClue } from './components/organisms/GameBoard'
import { DatabaseViewer } from './components/organisms/DatabaseViewer'
import type { Pack } from './domain/types'

const locksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks')
vi.mock('./data/pack', () => ({ loadActive: vi.fn(), installPack: vi.fn(), removePacks: vi.fn() }))
vi.mock('./components/organisms/GameBoard', async importOriginal => {
  const actual = await importOriginal<typeof import('./components/organisms/GameBoard')>()
  return { ...actual, prepareClue: vi.fn() }
})

afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.resetAllMocks(); localStorage.clear()
  if (locksDescriptor) Object.defineProperty(navigator, 'locks', locksDescriptor)
  else Reflect.deleteProperty(navigator, 'locks')
})

function demoPack() {
  const rights = { attribution: 'Demo', source: 'Demo', scope: 'Demo', restrictions: 'None', expires: null }
  return {
    manifest: { label: 'Demo', synthetic: true, version: 1, titles: [{ id: 'a', title: 'Secret', aliases: [], rights, clues: { screenshot: 's', portrait: 'p', audio: 'a', synopsis: 't' } }], snapshot: { ranking: ['a'], rights, source: 'Demo', retrieved: '2025-01-01', policy: 'Demo' }, assets: [] },
    media: {},
  } as unknown as InstalledPack
}

it('starts the deadline only after readiness and discards a reveal completed after timeout', async () => {
  vi.useFakeTimers()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
  vi.mocked(loadActive).mockResolvedValue(demoPack())
  let initialReady!: (clue: ReadyClue) => void
  let revealReady!: (clue: ReadyClue) => void
  vi.mocked(prepareClue)
    .mockImplementationOnce(() => new Promise(resolve => { initialReady = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { revealReady = resolve }))
  await act(async () => { render(<App />) })
  fireEvent.click(screen.getByLabelText('60-second timer'))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start round' })) })
  await act(async () => { vi.advanceTimersByTime(70000) })
  expect(screen.queryByText(/Round lost/)).toBeNull()
  await act(async () => { initialReady({ type: 'synopsis', text: 'First clue' }) })
  expect(screen.getByText('First clue')).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Reveal extra clue/ })) })
  await act(async () => { vi.advanceTimersByTime(60000) })
  expect(screen.getByText(/Round lost/)).toBeTruthy()
  await act(async () => { revealReady({ type: 'synopsis', text: 'Late clue' }) })
  expect(screen.queryByText('Late clue')).toBeNull()
  expect(screen.getByText(/Score: 100/)).toBeTruthy()
  expect(screen.getByText(/Final score: 0/)).toBeTruthy()
  expect(screen.getByText(/Web Locks unavailable/)).toBeTruthy()
  expect(screen.getByText(/Wins: 0 · Losses: 1 · Total points: 0/)).toBeTruthy()
})

it('retries failed initial and extra clues without charging or exposing them', async () => {
  vi.mocked(loadActive).mockResolvedValue(demoPack())
  vi.mocked(prepareClue)
    .mockRejectedValueOnce(new Error('Initial failed'))
    .mockResolvedValueOnce({ type: 'synopsis', text: 'Ready clue' })
    .mockRejectedValueOnce(new Error('Extra failed'))
    .mockResolvedValueOnce({ type: 'synopsis', text: 'Extra ready' })
  await act(async () => { render(<App />) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start round' })) })
  expect(screen.getByRole('alert').textContent).toContain('Initial failed')
  expect((screen.getByRole('combobox', { name: 'Search titles or aliases' }) as HTMLInputElement).disabled).toBe(true)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry clue' })) })
  expect(screen.getByText('Ready clue')).toBeTruthy()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Reveal extra clue/ })) })
  expect(screen.getByRole('alert').textContent).toContain('Extra failed')
  expect(screen.getByText(/Score: 100/)).toBeTruthy()
  expect(screen.queryByText('Extra ready')).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry clue' })) })
  expect(screen.getByText('Extra ready')).toBeTruthy()
  expect(screen.getByText(/Score: 80/)).toBeTruthy()
})

it('searches songs under their parent and distinguishes missing metadata', () => {
  const pack = {
    version: 2, titles: [{ id: 'a', title: 'Voyage', aliases: ['Journey'] }, { id: 'b', title: 'Other', aliases: [], categories: [] }],
    songs: [{ id: 's', animeId: 'a', title: 'Night Signal', artists: ['The Stars'] }],
  } as unknown as Pack
  render(<DatabaseViewer pack={pack} />)
  fireEvent.change(screen.getByLabelText('Title, alias, song or artist'), { target: { value: 'the stars' } })
  expect(screen.getByText('Voyage')).toBeTruthy()
  expect(screen.queryByText('Other')).toBeNull()
  expect(screen.getByText(/Categories: Unknown/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'unknown' } })
  expect(screen.getByText('Voyage')).toBeTruthy()
})

it('ignores legacy extension fields in database metadata and filters', async () => {
  const { validateManifest } = await vi.importActual<typeof import('./data/pack')>('./data/pack')
  const rights = { attribution: 'Demo', source: 'Demo', permission: 'Demo', scope: 'Demo', restrictions: 'None', expires: null }
  const pack: Pack = { version: 1, id: 'legacy', label: 'Legacy', synthetic: true, snapshot: { id: 'snapshot', source: 'Demo', retrieved: '2025-01-01', policy: 'Demo', ranking: ['a'], rights }, assets: [], titles: [{ id: 'a', title: 'Legacy', aliases: [], rights, clues: {}, ...{ categories: 'legacy extension', premiereYear: 'bad', premiereSeason: 'bad', sourceMaterial: 'bad' } }], ...{ songs: 'legacy extension' } }
  render(<DatabaseViewer pack={validateManifest(pack)} />)
  expect(screen.getByText(/Categories: Unknown · Year: Unknown · Season: Unknown · Source: Unknown/)).toBeTruthy()
  expect(screen.getByText('Songs: Unknown')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'unknown' } })
  expect(screen.getByText('Legacy')).toBeTruthy()
})

it('records a timeout once when confirmation crosses the deadline', async () => {
  vi.useFakeTimers()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (name: string, callback: () => void) => { void name; return Promise.resolve().then(callback) } } })
  vi.mocked(loadActive).mockResolvedValue(demoPack())
  vi.mocked(prepareClue).mockResolvedValue({ type: 'synopsis', text: 'Ready clue' })
  vi.spyOn(window, 'confirm').mockImplementation(() => { vi.setSystemTime(Date.now() + 60001); return true })
  await act(async () => { render(<App />) })
  fireEvent.click(screen.getByLabelText('60-second timer'))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start round' })) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next round' })) })
  expect(screen.getByText(/Wins: 0 · Losses: 1 · Total points: 0/)).toBeTruthy()
  await act(async () => { vi.advanceTimersByTime(250) })
  expect(screen.getByText(/Wins: 0 · Losses: 1 · Total points: 0/)).toBeTruthy()
  expect(JSON.parse(localStorage.getItem('aniguessr-stats-v1')!)).toEqual({ wins: 0, losses: 1, points: 0 })
})

it('retries an explicit stats reset after corrupt storage and a failed save', async () => {
  localStorage.setItem('aniguessr-stats-v1', '{')
  vi.mocked(loadActive).mockResolvedValue(null)
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (name: string, callback: () => void) => { void name; return Promise.resolve().then(callback) } } })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  await act(async () => { render(<App />) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset stats' })) })
  expect(screen.getByText(/Could not save stats: quota/)).toBeTruthy()
  vi.mocked(Storage.prototype.setItem).mockRestore()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset stats' })) })
  expect(JSON.parse(localStorage.getItem('aniguessr-stats-v1')!)).toEqual({ wins: 0, losses: 0, points: 0 })
})
