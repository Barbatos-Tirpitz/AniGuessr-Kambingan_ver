const DB = 'aniguessr-catalog'
const STORE = 'catalog'
const KEY = 'active'
const REVISION = 'revision'
export const MAX_CATALOG_BYTES = 100 * 1024 * 1024
const seasons = ['WINTER', 'SPRING', 'SUMMER', 'FALL'] as const
type Season = typeof seasons[number]
export interface CatalogTitle { title: string; score: number | null; season: Season | null; year: number | null }
export interface Catalog { lastUpdate: string; repository: string; titles: CatalogTitle[] }
export interface CatalogView { catalog: Catalog; rankings: ReturnType<typeof rankCatalog> }
export type CatalogWork =
  | { type: 'load'; revision?: string }
  | { type: 'import'; file: File }
  | { type: 'remove' }
export interface CatalogResult { view: CatalogView | null; revision: string | null; unchanged?: boolean }
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0
const newRevision = () => `${Date.now()}-${Math.random()}`
export function normalizeCatalog(raw: unknown): Catalog {
  if (!object(raw) || !text(raw.lastUpdate) || !text(raw.repository) || !Array.isArray(raw.data)) throw new Error('Invalid catalog root: expected lastUpdate, repository and data array')
  let min = -Infinity, max = Infinity
  if ('scoreRange' in raw) {
    if (!object(raw.scoreRange) || typeof raw.scoreRange.minInclusive !== 'number' || !Number.isFinite(raw.scoreRange.minInclusive) ||
        typeof raw.scoreRange.maxInclusive !== 'number' || !Number.isFinite(raw.scoreRange.maxInclusive) || raw.scoreRange.minInclusive > raw.scoreRange.maxInclusive) throw new Error('Invalid catalog score range')
    min = raw.scoreRange.minInclusive; max = raw.scoreRange.maxInclusive
  }
  const titles = raw.data.map((entry: unknown, index: number): CatalogTitle => {
    if (!object(entry) || !text(entry.title)) throw new Error(`Invalid title at record ${index + 1}`)
    let score: number | null = null
    if ('score' in entry) {
      if (!object(entry.score)) throw new Error(`Invalid aggregate score at record ${index + 1}`)
      if ('arithmeticGeometricMean' in entry.score && (typeof entry.score.arithmeticGeometricMean !== 'number' ||
          !Number.isFinite(entry.score.arithmeticGeometricMean) || entry.score.arithmeticGeometricMean < min || entry.score.arithmeticGeometricMean > max)) {
        throw new Error(`Invalid aggregate score at record ${index + 1}`)
      }
      if ('arithmeticGeometricMean' in entry.score) score = entry.score.arithmeticGeometricMean as number
    }
    const animeSeason = object(entry.animeSeason) ? entry.animeSeason : {}
    const season = seasons.includes(animeSeason.season as Season) ? animeSeason.season as Season : null
    const year = typeof animeSeason.year === 'number' && Number.isInteger(animeSeason.year) && animeSeason.year >= 1 && animeSeason.year <= 9999 ? animeSeason.year : null
    return { title: entry.title, score, season, year }
  })
  return { lastUpdate: raw.lastUpdate, repository: raw.repository, titles }
}

export function rankCatalog(catalog: Catalog) {
  const ranked = catalog.titles.map((entry, index) => ({ entry, index })).filter(item => item.entry.score !== null)
  ranked.sort((a, b) => b.entry.score! - a.entry.score! ||
    (a.entry.title < b.entry.title ? -1 : a.entry.title > b.entry.title ? 1 : a.index - b.index))
  const bySeason: Record<string, CatalogTitle[]> = Object.create(null) as Record<string, CatalogTitle[]>
  for (const entry of catalog.titles) {
    if (entry.season && entry.year !== null) bySeason[`${entry.year} ${entry.season}`] ??= []
  }
  for (const { entry } of ranked) {
    if (!entry.season || entry.year === null) continue
    const key = `${entry.year} ${entry.season}`
    const list = bySeason[key] ??= []
    if (list.length < 10) list.push(entry)
  }
  return { global: ranked.slice(0, 100).map(item => item.entry), bySeason }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    let blocked = false
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onblocked = () => { blocked = true; reject(new Error('Catalog storage is blocked by another tab')) }
    request.onerror = () => reject(request.error || new Error('Cannot open catalog storage'))
    request.onsuccess = () => {
      const db = request.result
      if (blocked) { db.close(); return }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}
async function transaction<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore, set: (value: T) => void) => void): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      let value: T
      tx.oncomplete = () => resolve(value)
      tx.onabort = () => reject(tx.error || new Error('Catalog storage transaction aborted'))
      tx.onerror = () => { /* onabort reports the failure */ }
      try { work(tx.objectStore(STORE), result => { value = result }) } catch (error) { tx.abort(); reject(error) }
    })
  } finally { db.close() }
}
// Called only by the catalog worker. The revision and catalog are read or written
// in the same transaction so a refresh cannot observe mismatched versions.
export async function executeCatalogWork(work: CatalogWork): Promise<CatalogResult> {
  if (work.type === 'load') {
    const stored = await transaction<{ value?: unknown; revision: string | null; unchanged?: boolean }>('readwrite', (store, set) => {
      const request = store.get(REVISION)
      request.onsuccess = () => {
        const revision = typeof request.result === 'string' ? request.result : newRevision()
        if (typeof request.result !== 'string') store.put(revision, REVISION)
        if (revision !== null && revision === work.revision) {
          set({ revision, unchanged: true })
        } else {
          const value = store.get(KEY)
          value.onsuccess = () => set({ value: value.result, revision })
        }
      }
    })
    if (stored.unchanged) return { view: null, revision: stored.revision, unchanged: true }
    const value = stored.value
    if (value === undefined) return { view: null, revision: stored.revision }
    if (!object(value) || !text(value.lastUpdate) || !text(value.repository) || !Array.isArray(value.titles) ||
        !value.titles.every((entry: unknown) => object(entry) && text(entry.title) &&
          (entry.score === null || typeof entry.score === 'number' && Number.isFinite(entry.score)) &&
          (entry.season === null || seasons.includes(entry.season as Season)) &&
          (entry.year === null || typeof entry.year === 'number' && Number.isInteger(entry.year) && entry.year >= 1 && entry.year <= 9999))) throw new Error('Stored catalog is incomplete or corrupt; import again')
    const catalog = value as unknown as Catalog
    return { view: { catalog, rankings: rankCatalog(catalog) }, revision: stored.revision }
  }
  const revision = newRevision()
  if (work.type === 'import') {
    if (work.file.size > MAX_CATALOG_BYTES) throw new Error('Catalog file exceeds the 100 MiB limit')
    let raw: unknown
    try { raw = JSON.parse(await work.file.text()) as unknown } catch { throw new Error('Cannot read or parse catalog JSON') }
    const catalog = normalizeCatalog(raw)
    const rankings = rankCatalog(catalog)
    await transaction<void>('readwrite', store => { store.put(catalog, KEY); store.put(revision, REVISION) })
    return { view: { catalog, rankings }, revision }
  }
  await transaction<void>('readwrite', store => { store.delete(KEY); store.put(revision, REVISION) })
  return { view: null, revision }
}

// This module is also imported for its pure helpers; only install the handler
// in the dedicated worker, not in the window or the test runner.
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  const scope = self as unknown as {
    onmessage: ((event: MessageEvent<CatalogWork>) => void) | null
    postMessage: (message: unknown) => void
  }
  scope.onmessage = event => {
    void executeCatalogWork(event.data).then(
      result => {
        try { scope.postMessage({ result }) }
        catch (reason) { scope.postMessage({ error: reason instanceof Error ? reason.message : 'Cannot send catalog worker response' }) }
      },
      reason => scope.postMessage({ error: reason instanceof Error ? reason.message : 'Catalog worker error' }),
    )
  }
}
