import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { executeCatalogWork, importCatalog, importCatalogView, loadCatalog, loadCatalogView, MAX_CATALOG_BYTES, normalizeCatalog, rankCatalog, removeCatalog, type CatalogWork } from './catalog'

const root = (data: unknown[]) => ({ lastUpdate: '2026-07-04', repository: 'https://github.com/manami-project/anime-offline-database', scoreRange: { minInclusive: 1, maxInclusive: 10 }, data })
const record = (title: string, score?: number, season: unknown = { season: 'FALL', year: 2020 }) => ({
  title, animeSeason: season, ...(score === undefined ? {} : { score: { arithmeticGeometricMean: score } }),
})
const file = (value: unknown) => ({ size: 100, text: async () => JSON.stringify(value) }) as File

beforeEach(() => {
  class TestWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror = null
    onmessageerror = null
    postMessage(work: CatalogWork) {
      void executeCatalogWork(work).then(
        result => this.onmessage?.({ data: { result } }),
        reason => this.onmessage?.({ data: { error: reason instanceof Error ? reason.message : 'worker error' } }),
      )
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', TestWorker)
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('normalizes used metadata and ranks scores with deterministic ties and seasonal limits', () => {
  const data = [record('Z', 8), record('A', 8), record('Unscored'), record('Other', 9, { season: 'UNDEFINED', year: 2020 }),
    ...Array.from({ length: 110 }, (_, index) => record(`Title ${index}`, 7))]
  const catalog = normalizeCatalog(root(data))
  const rankings = rankCatalog(catalog)
  expect(rankings.global).toHaveLength(100)
  expect(rankings.global.slice(0, 3).map(item => item.title)).toEqual(['Other', 'A', 'Z'])
  expect(rankings.bySeason['2020 FALL']).toHaveLength(10)
  expect(rankings.bySeason['2020 FALL'].slice(0, 2).map(item => item.title)).toEqual(['A', 'Z'])
  expect(catalog.titles[2].score).toBeNull()
  expect(catalog.titles[3].season).toBeNull()
})

it('excludes incomplete seasons but keeps their scores globally', () => {
  const rankings = rankCatalog(normalizeCatalog(root([record('Missing year', 9, { season: 'FALL' }), record('Invalid year', 8, { season: 'FALL', year: '2020' }), record('Missing season', 7, null)])))
  expect(rankings.global).toHaveLength(3)
  expect(Object.keys(rankings.bySeason)).toHaveLength(0)
})

it('rejects invalid roots, titles, score ranges and scores', () => {
  expect(() => normalizeCatalog({ data: [] })).toThrow(/root/)
  expect(() => normalizeCatalog(root([{ title: '' }]))).toThrow(/record 1/)
  expect(() => normalizeCatalog({ ...root([]), scoreRange: { minInclusive: 10, maxInclusive: 1 } })).toThrow(/score range/)
  expect(() => normalizeCatalog(root([record('Bad', 11)]))).toThrow(/score/)
  expect(() => normalizeCatalog(root([record('Bad', NaN)]))).toThrow(/score/)
  expect(() => normalizeCatalog(root([{ title: 'Bad', score: null }]))).toThrow(/score/)
  expect(() => normalizeCatalog(root([{ title: 'Bad', score: { arithmeticGeometricMean: null } }]))).toThrow(/score/)
  expect(() => normalizeCatalog(root([{ title: 'Bad', score: { arithmeticGeometricMean: undefined } }]))).toThrow(/score/)
})

it('accepts absent aggregates and includes unscored-only valid seasons', () => {
  const catalog = normalizeCatalog(root([
    { title: 'Empty', score: {}, animeSeason: { season: 'SPRING', year: 2021 } },
    record('Absent', undefined, { season: 'WINTER', year: 2022 }),
  ]))
  expect(catalog.titles.map(title => title.score)).toEqual([null, null])
  const rankings = rankCatalog(catalog)
  expect(rankings.global).toEqual([])
  expect(rankings.bySeason['2021 SPRING']).toEqual([])
  expect(rankings.bySeason['2022 WINTER']).toEqual([])
})

it('checks the stored revision without reading the catalog again and notices mutations', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  const imported = await importCatalogView(file(root([record('Original', 8)])))
  const get = vi.spyOn(IDBObjectStore.prototype, 'get')
  expect((await loadCatalogView(imported.revision!)).unchanged).toBe(true)
  expect(get.mock.calls.map(call => call[0])).toEqual(['revision'])
  await importCatalogView(file(root([record('Replacement', 9)])))
  expect((await loadCatalogView(imported.revision!)).view?.catalog.titles[0].title).toBe('Replacement')
})

it('surfaces worker startup failures without a synchronous fallback', async () => {
  vi.stubGlobal('Worker', class { constructor() { throw new Error('Worker unavailable') } })
  const read = vi.fn()
  await expect(importCatalog({ size: 1, text: read } as unknown as File)).rejects.toThrow('Worker unavailable')
  expect(read).not.toHaveBeenCalled()
})

it('surfaces worker execution failures and terminates the worker', async () => {
  const terminate = vi.fn()
  vi.stubGlobal('Worker', class {
    onerror: ((event: { message: string }) => void) | null = null
    postMessage() { this.onerror?.({ message: 'worker crashed' }) }
    terminate = terminate
  })
  await expect(loadCatalog()).rejects.toThrow('Catalog worker failed: worker crashed')
  expect(terminate).toHaveBeenCalledOnce()
})

it('persists and removes metadata, preserving the previous catalog on validation, size and transaction failure', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  expect(await loadCatalog()).toBeNull()
  await importCatalog(file(root([record('Original', 8)])))
  await expect(importCatalog(file(root([{ title: '' }])))).rejects.toThrow(/title/)
  await expect(importCatalog({ size: 2, text: async () => '{' } as File)).rejects.toThrow(/parse/)
  const read = vi.fn()
  await expect(importCatalog({ size: MAX_CATALOG_BYTES + 1, text: read } as unknown as File)).rejects.toThrow(/100 MiB/)
  expect(read).not.toHaveBeenCalled()
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('Quota exceeded', 'QuotaExceededError') })
  await expect(importCatalog(file(root([record('Replacement', 9)])))).rejects.toThrow(/Quota/)
  put.mockRestore()
  expect((await loadCatalog())?.titles[0].title).toBe('Original')
  const originalPut = IDBObjectStore.prototype.put
  const abort = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
    const request = originalPut.apply(this, args)
    if (args[1] === 'revision') this.transaction.abort()
    return request
  })
  await expect(importCatalog(file(root([record('Aborted', 9)])))).rejects.toThrow(/aborted/)
  abort.mockRestore()
  expect((await loadCatalog())?.titles[0].title).toBe('Original')
  await removeCatalog()
  expect(await loadCatalog()).toBeNull()
})

it('serializes an import followed by deletion while the file is being read', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  let finish!: (value: string) => void
  const pending = importCatalog({ size: 100, text: () => new Promise<string>(resolve => { finish = resolve }) } as File)
  await Promise.resolve()
  const deletion = removeCatalog()
  finish(JSON.stringify(root([record('Title', 8)])))
  await pending
  await deletion
  expect(await loadCatalog()).toBeNull()
})
