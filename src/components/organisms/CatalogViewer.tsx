import { useCallback, useEffect, useRef, useState } from 'react'
import { importCatalogView, loadCatalogView, removeCatalogView, type CatalogResult, type CatalogView } from '../../data/catalog'

export function CatalogViewer() {
  const [view, setView] = useState<CatalogView | null>(null)
  const [status, setStatus] = useState('Checking local catalog…')
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState('')
  const [busy, setBusy] = useState(false)
  const [season, setSeason] = useState('')
  const revision = useRef(0)
  const storedRevision = useRef<string | null>(null)
  const working = useRef(false)
  const pendingRefresh = useRef(false)
  const known = useRef(false)
  const mounted = useRef(false)

  const refresh = useCallback(async (duringWork = false) => {
    if (working.current && !duringWork) { pendingRefresh.current = true; return }
    const token = ++revision.current
    try {
      const result = await loadCatalogView(storedRevision.current ?? undefined)
      if (!mounted.current || token !== revision.current) return
      setStorageError('')
      if (result.unchanged) return
      storedRevision.current = result.revision
      setView(result.view)
      setStatus(result.view ? 'Catalog available in browser-local storage.' : known.current ? 'Catalog is missing; browser storage may have been evicted or deleted. Import again.' : 'No local catalog imported.')
      known.current = !!result.view
    } catch (reason) {
      if (mounted.current && token === revision.current) {
        const message = `Cannot read catalog storage: ${reason instanceof Error ? reason.message : 'storage unavailable'}. Allow storage and retry.`
        setStorageError(message)
      }
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    void refresh()
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVisibilityChange)
    const currentRevision = revision
    return () => { mounted.current = false; currentRevision.current++; document.removeEventListener('visibilitychange', onVisibilityChange) }
  }, [refresh])
  const catalog = view?.catalog
  const rankings = view?.rankings
  const seasonOrder: Record<string, number> = { FALL: 3, SUMMER: 2, SPRING: 1, WINTER: 0 }
  const seasonKeys = rankings ? Object.keys(rankings.bySeason).sort((a, b) => {
    const [yearA, seasonA] = a.split(' ')
    const [yearB, seasonB] = b.split(' ')
    return Number(yearB) - Number(yearA) || (seasonOrder[seasonB] ?? -1) - (seasonOrder[seasonA] ?? -1) || a.localeCompare(b)
  }) : []
  const selected = seasonKeys.includes(season) ? season : seasonKeys[0] ?? ''
  async function run(work: () => Promise<CatalogResult>, success: string) {
    if (working.current) return
    working.current = true; revision.current++; setBusy(true); setError(''); setStorageError('')
    try {
      const result = await work()
      if (!mounted.current) return
      storedRevision.current = result.revision
      setView(result.view); known.current = !!result.view; setStatus(success)
    } catch (reason) {
      if (mounted.current) {
        setError(`${reason instanceof Error ? reason.message : 'Catalog storage error'}. Check the stored catalog, file and available storage, then retry.`)
        await refresh(true)
      }
    } finally {
      while (mounted.current && pendingRefresh.current) {
        pendingRefresh.current = false
        await refresh(true)
      }
      working.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return <section aria-label="Local anime metadata catalog">
    <p>Import your own official <a href="https://github.com/manami-project/anime-offline-database/releases/tag/2026-27">manami-project anime-offline-database</a> minified JSON file. Its origin and rights are not verified by this app.</p>
    <p>Metadata only: a separately licensed playable pack is required to play. Rankings use the upstream aggregate arithmetic-geometric mean score, not an official provider ranking; unscored titles are omitted. The upstream project states ODbL 1.0 / DbCL 1.0; check its license and source rights before use.</p>
    <div className="actions">
      <label className="file">Import catalog JSON <input type="file" accept="application/json,.json" disabled={busy} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void run(() => importCatalogView(file), 'Catalog imported into browser-local storage.')
      }} /></label>
      <button type="button" disabled={busy} onClick={() => {
        if (window.confirm('Delete the local metadata catalog? Playable packs will be kept.')) void run(removeCatalogView, 'Local catalog deleted.')
      }}>Delete local catalog</button>
    </div>
    <p className="status" role="status">{busy ? 'Working with local catalog…' : storageError ? 'Cannot check local catalog.' : status} Browser storage may be unavailable, full or evicted.</p>
    {(error || storageError) && <p role="alert">{[error, storageError].filter(Boolean).join(' ')}</p>}
    {catalog && rankings && <>
      <p>File last updated: {catalog.lastUpdate} · File repository: {catalog.repository} · {catalog.titles.length} records</p>
      <h3>Global top 100</h3>
      {rankings.global.length ? <ol>{rankings.global.map((entry, index) => <li key={index}>{entry.title} — {entry.score!.toFixed(3)}</li>)}</ol> : <p>No scored titles.</p>}
      <h3>Season top 10</h3>
      {selected ? <>
        <label>Season <select value={selected} onChange={event => setSeason(event.target.value)}>{seasonKeys.map(key => <option key={key} value={key}>{key}</option>)}</select></label>
        {rankings.bySeason[selected].length ? <ol>{rankings.bySeason[selected].map((entry, index) => <li key={index}>{entry.title} — {entry.score!.toFixed(3)}</li>)}</ol> : <p>No scored titles in this season.</p>}
      </> : <p>No scored titles with a valid season and year.</p>}
    </>}
  </section>
}
