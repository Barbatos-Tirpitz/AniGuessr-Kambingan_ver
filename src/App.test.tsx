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
import { AnimeSearch } from './components/molecules/AnimeSearch'
import { importCatalogView, loadCatalogView, rankCatalog, removeCatalogView, type Catalog, type CatalogResult } from './data/catalog'
import { CatalogViewer } from './components/organisms/CatalogViewer'

const locksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks')
vi.mock('./data/pack', () => ({ loadActive: vi.fn(), installPack: vi.fn(), removePacks: vi.fn() }))
vi.mock('./data/catalog', async importOriginal => {
  const actual = await importOriginal<typeof import('./data/catalog')>()
  return { ...actual, loadCatalogView: vi.fn(), importCatalogView: vi.fn(), removeCatalogView: vi.fn() }
})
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
  fireEvent.click(screen.getAllByRole('button', { name: 'Set up a round' })[0])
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
  fireEvent.click(screen.getByRole('button', { name: 'Flight record' }))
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
  fireEvent.click(screen.getAllByRole('button', { name: 'Set up a round' })[0])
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

it('keeps the active search option announced for keyboard navigation', () => {
  render(<AnimeSearch titles={[
    { id: 'a', title: 'Alpha', aliases: [] },
    { id: 'b', title: 'Beta', aliases: [] },
  ] as never} onSubmit={vi.fn()} disabled={false} />)
  const input = screen.getByRole('combobox')
  fireEvent.change(input, { target: { value: 'a' } })
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(input.getAttribute('aria-activedescendant')).toMatch(/-1$/)
  expect(screen.getByRole('option', { name: 'Beta' }).getAttribute('data-active')).toBe('true')
})

it('records a timeout once when confirmation crosses the deadline', async () => {
  vi.useFakeTimers()
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (name: string, callback: () => void) => { void name; return Promise.resolve().then(callback) } } })
  vi.mocked(loadActive).mockResolvedValue(demoPack())
  vi.mocked(prepareClue).mockResolvedValue({ type: 'synopsis', text: 'Ready clue' })
  vi.spyOn(window, 'confirm').mockImplementation(() => { vi.setSystemTime(Date.now() + 60001); return true })
  await act(async () => { render(<App />) })
  fireEvent.click(screen.getAllByRole('button', { name: 'Set up a round' })[0])
  fireEvent.click(screen.getByLabelText('60-second timer'))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start round' })) })
  fireEvent.click(screen.getByRole('button', { name: 'Round settings' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Next round' })) })
  fireEvent.click(screen.getByRole('button', { name: 'Flight record' }))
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
  fireEvent.click(screen.getByRole('button', { name: 'Flight record' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset stats' })) })
  expect(screen.getByText(/Could not save stats: quota/)).toBeTruthy()
  vi.mocked(Storage.prototype.setItem).mockRestore()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Reset stats' })) })
  expect(JSON.parse(localStorage.getItem('aniguessr-stats-v1')!)).toEqual({ wins: 0, losses: 0, points: 0 })
})

it('imports and deletes catalog metadata independently of playable packs', async () => {
  vi.mocked(loadActive).mockResolvedValue(null)
  const catalog: Catalog = { lastUpdate: '2026-07-04', repository: 'source', titles: [
    { title: '<Catalog title>', score: 9, season: 'FALL', year: 2020 },
  ] }
  const result = { view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' }
  vi.mocked(loadCatalogView).mockResolvedValueOnce({ view: null, revision: null }).mockResolvedValue({ view: null, revision: 'one', unchanged: true })
  vi.mocked(importCatalogView).mockResolvedValue(result)
  vi.mocked(removeCatalogView).mockResolvedValue({ view: null, revision: 'two' })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await act(async () => { render(<App />) })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Anime catalog' })) })
  expect(screen.getByText(/No local catalog imported/)).toBeTruthy()
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['{}'], 'catalog.json')] } }) })
  expect(screen.getAllByText(/<Catalog title>/)).toHaveLength(2)
  expect(screen.getByLabelText('Season')).toBeTruthy()
  vi.mocked(importCatalogView).mockRejectedValueOnce(new Error('Invalid catalog'))
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['bad'], 'bad.json')] } }) })
  expect(screen.getByRole('alert').textContent).toContain('Invalid catalog')
  expect(screen.getAllByText(/<Catalog title>/)).toHaveLength(2)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete local catalog' })) })
  expect(screen.queryByText(/<Catalog title>/)).toBeNull()
  expect(screen.getByText(/Local catalog deleted/)).toBeTruthy()
})

it('restores a pending initial catalog after an import failure and keeps the error', async () => {
  const catalog: Catalog = { lastUpdate: 'today', repository: 'source', titles: [
    { title: 'Unscored', score: null, season: 'SPRING', year: 2021 },
  ] }
  const result = { view: { catalog, rankings: rankCatalog(catalog) }, revision: 'existing' }
  let finish!: (value: CatalogResult) => void
  vi.mocked(loadCatalogView).mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(result)
  vi.mocked(importCatalogView).mockRejectedValue(new Error('Invalid catalog'))
  await act(async () => { render(<CatalogViewer />) })
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['bad'], 'bad.json')] } }) })
  expect(screen.getByText(/Catalog available/)).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toContain('Invalid catalog')
  expect(screen.getByText('No scored titles in this season.')).toBeTruthy()
  expect((screen.getByLabelText('Season') as HTMLSelectElement).value).toBe('2021 SPRING')
  await act(async () => { finish({ view: null, revision: null }) })
  expect(screen.getByText(/Catalog available/)).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toContain('Invalid catalog')
})

it('checks revision only when returning to visibility, not on focus or hiding', async () => {
  const catalog: Catalog = { lastUpdate: 'today', repository: 'source', titles: [] }
  vi.mocked(loadCatalogView).mockResolvedValueOnce({ view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' })
    .mockResolvedValue({ view: null, revision: 'one', unchanged: true })
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  await act(async () => { render(<CatalogViewer />) })
  fireEvent.focus(window)
  visibility.mockReturnValue('hidden')
  fireEvent(document, new Event('visibilitychange'))
  expect(vi.mocked(loadCatalogView)).toHaveBeenCalledTimes(1)
  visibility.mockReturnValue('visible')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(vi.mocked(loadCatalogView)).toHaveBeenLastCalledWith('one')
  expect(screen.getByText(/File last updated: today/)).toBeTruthy()
})

it('orders catalog seasons by newest year and chronological season', async () => {
  const catalog: Catalog = { lastUpdate: 'today', repository: 'source', titles: [
    { title: 'Winter', score: 9, season: 'WINTER', year: 2022 },
    { title: 'Spring', score: 9, season: 'SPRING', year: 2022 },
    { title: 'Summer', score: 9, season: 'SUMMER', year: 2022 },
    { title: 'Fall', score: 9, season: 'FALL', year: 2022 },
    { title: 'Earlier', score: 9, season: 'FALL', year: 2021 },
  ] }
  vi.mocked(loadCatalogView).mockResolvedValue({ view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' })
  await act(async () => { render(<CatalogViewer />) })
  const select = screen.getByLabelText('Season') as HTMLSelectElement
  expect(select.value).toBe('2022 FALL')
  expect(Array.from(select.options, option => option.value)).toEqual([
    '2022 FALL', '2022 SUMMER', '2022 SPRING', '2022 WINTER', '2021 FALL',
  ])
})

it('drains visibility refreshes requested during an operation and its pending refresh', async () => {
  const catalog: Catalog = { lastUpdate: 'old', repository: 'source', titles: [] }
  const updated: Catalog = { ...catalog, lastUpdate: 'new' }
  const oldResult = { view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' }
  const newResult = { view: { catalog: updated, rankings: rankCatalog(updated) }, revision: 'two' }
  let finishImport!: (value: CatalogResult) => void
  let finishRefresh!: (value: CatalogResult) => void
  vi.mocked(loadCatalogView).mockResolvedValueOnce(oldResult)
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
    .mockResolvedValueOnce(newResult)
  vi.mocked(importCatalogView).mockImplementationOnce(() => new Promise(resolve => { finishImport = resolve }))
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => { render(<CatalogViewer />) })
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['{}'], 'catalog.json')] } }) })
  fireEvent(document, new Event('visibilitychange'))
  await act(async () => { finishImport(oldResult) })
  expect(vi.mocked(loadCatalogView)).toHaveBeenCalledTimes(2)
  fireEvent(document, new Event('visibilitychange'))
  await act(async () => { finishRefresh({ view: null, revision: 'one', unchanged: true }) })
  expect(vi.mocked(loadCatalogView)).toHaveBeenCalledTimes(3)
  expect(vi.mocked(loadCatalogView)).toHaveBeenLastCalledWith('one')
  expect(screen.getByText(/File last updated: new/)).toBeTruthy()
  expect((screen.getByLabelText('Import catalog JSON') as HTMLInputElement).disabled).toBe(false)
})

it('does not drain another pending refresh after the catalog viewer unmounts', async () => {
  let finishRefresh!: (value: CatalogResult) => void
  vi.mocked(loadCatalogView).mockResolvedValueOnce({ view: null, revision: null })
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve }))
  let finishImport!: (value: CatalogResult) => void
  vi.mocked(importCatalogView).mockImplementationOnce(() => new Promise(resolve => { finishImport = resolve }))
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  let unmount!: () => void
  await act(async () => { ({ unmount } = render(<CatalogViewer />)) })
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['{}'], 'catalog.json')] } }) })
  fireEvent(document, new Event('visibilitychange'))
  await act(async () => { finishImport({ view: null, revision: 'one' }) })
  fireEvent(document, new Event('visibilitychange'))
  unmount()
  await act(async () => { finishRefresh({ view: null, revision: 'one', unchanged: true }) })
  expect(vi.mocked(loadCatalogView)).toHaveBeenCalledTimes(2)
})

it('clears only a recovered storage-check error after an unchanged revision', async () => {
  const catalog: Catalog = { lastUpdate: 'today', repository: 'source', titles: [] }
  vi.mocked(loadCatalogView).mockResolvedValueOnce({ view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' })
    .mockRejectedValueOnce(new Error('Storage blocked'))
    .mockRejectedValueOnce(new Error('Still blocked'))
    .mockResolvedValueOnce({ view: null, revision: 'one', unchanged: true })
  vi.mocked(importCatalogView).mockRejectedValueOnce(new Error('Invalid catalog'))
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => { render(<CatalogViewer />) })
  await act(async () => { fireEvent.change(screen.getByLabelText('Import catalog JSON'), { target: { files: [new File(['bad'], 'bad.json')] } }) })
  expect(screen.getByRole('status').textContent).toContain('Cannot check local catalog')
  expect(screen.getByRole('alert').textContent).toContain('Invalid catalog')
  expect(screen.getByRole('alert').textContent).toContain('Storage blocked')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(screen.getByRole('alert').textContent).toContain('Still blocked')
  expect(screen.getByRole('alert').textContent).not.toContain('Storage blocked')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(vi.mocked(loadCatalogView)).toHaveBeenLastCalledWith('one')
  expect(screen.getByRole('status').textContent).toContain('Catalog available')
  expect(screen.getByRole('alert').textContent).toContain('Invalid catalog')
  expect(screen.getByRole('alert').textContent).not.toContain('Cannot read catalog storage')
  expect(screen.getByText(/File last updated: today/)).toBeTruthy()
})

it('removes a storage-check alert when an unchanged revision succeeds', async () => {
  const catalog: Catalog = { lastUpdate: 'today', repository: 'source', titles: [] }
  vi.mocked(loadCatalogView).mockResolvedValueOnce({ view: { catalog, rankings: rankCatalog(catalog) }, revision: 'one' })
    .mockRejectedValueOnce(new Error('Storage blocked'))
    .mockResolvedValueOnce({ view: null, revision: 'one', unchanged: true })
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  await act(async () => { render(<CatalogViewer />) })
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(screen.getByRole('status').textContent).toContain('Cannot check local catalog')
  expect(screen.getByRole('alert').textContent).toContain('Storage blocked')
  await act(async () => { fireEvent(document, new Event('visibilitychange')) })
  expect(screen.getByRole('status').textContent).toContain('Catalog available')
  expect(screen.queryByRole('alert')).toBeNull()
})
