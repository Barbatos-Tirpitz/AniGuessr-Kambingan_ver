import type { Catalog, CatalogResult, CatalogWork } from './catalog.worker'
export { executeCatalogWork, MAX_CATALOG_BYTES, normalizeCatalog, rankCatalog } from './catalog.worker'
export type { Catalog, CatalogResult, CatalogTitle, CatalogView, CatalogWork } from './catalog.worker'

let queue: Promise<void> = Promise.resolve()
function enqueue<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work)
  queue = result.then(() => {}, () => {})
  return result
}

function runWorker(work: CatalogWork): Promise<CatalogResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try { worker = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' }) }
    catch (error) { reject(error); return }
    worker.onmessage = (event: MessageEvent<{ result?: CatalogResult; error?: string }>) => {
      worker.terminate()
      if (event.data.error) reject(new Error(event.data.error))
      else if (event.data.result) resolve(event.data.result)
      else reject(new Error('Invalid catalog worker response'))
    }
    worker.onerror = event => { worker.terminate(); reject(new Error(`Catalog worker failed: ${event.message || 'unknown error'}`)) }
    worker.onmessageerror = () => { worker.terminate(); reject(new Error('Cannot read catalog worker response')) }
    try { worker.postMessage(work) } catch (error) { worker.terminate(); reject(error) }
  })
}
export function loadCatalogView(revision?: string): Promise<CatalogResult> {
  return enqueue(() => runWorker({ type: 'load', revision }))
}
export function importCatalogView(file: File): Promise<CatalogResult> {
  return enqueue(() => runWorker({ type: 'import', file }))
}
export async function loadCatalog(): Promise<Catalog | null> {
  return (await loadCatalogView()).view?.catalog ?? null
}
export async function importCatalog(file: File): Promise<Catalog> {
  return (await importCatalogView(file)).view!.catalog
}
export async function removeCatalog(): Promise<void> {
  await removeCatalogView()
}
export function removeCatalogView(): Promise<CatalogResult> {
  return enqueue(() => runWorker({ type: 'remove' }))
}
