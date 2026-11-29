import { useEffect, useRef, useState } from 'react'
import { GameBoard } from './components/organisms/GameBoard'
import { GameSetup } from './components/organisms/GameSetup'
import { makeDemo } from './data/demo'
import { installPack, loadActive, removePacks } from './data/pack'
import { eligible, guess, skip, startRound, type Round } from './domain/game'
import type { InstalledPack, Mode } from './domain/types'

export default function App() {
  const [pack, setPack] = useState<InstalledPack | null>(null)
  const [round, setRound] = useState<Round | null>(null)
  const [roundKey, setRoundKey] = useState(0)
  const [top, setTop] = useState(100)
  const [mode, setMode] = useState<Mode>('combined')
  const [limit, setLimit] = useState<number | null>(5)
  const [busy, setBusy] = useState(true)
  const lock = useRef(false)
  const [message, setMessage] = useState('Checking local storage…')
  useEffect(() => {
    let active = true
    void loadActive().then(value => {
      if (active) { setPack(value); setMessage(value ? 'Installed pack verified.' : 'No pack installed. Download the synthetic demo to play.'); setBusy(false) }
    }).catch(() => { if (active) { setMessage('Local storage is unavailable or the pack is incomplete. Allow storage and download again.'); setBusy(false) } })
    return () => { active = false }
  }, [])
  async function run(work: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { await work() } catch (error) {
      setMessage(`${error instanceof Error ? error.message : 'Storage or network error'}. Retry, free storage, or remove packs. The previous active pack is retained if installation failed.`)
    } finally { lock.current = false; setBusy(false) }
  }
  async function install(raw: unknown) {
    const installed = await installPack(raw, (done, total) => setMessage(`Downloading and verifying ${done}/${total} assets…`))
    setPack(installed); setRound(null); setMessage('Pack installed and verified. Offline play requires a cached shell.')
  }
  async function checked(action: (current: InstalledPack) => void) {
    let current: InstalledPack | null
    try { current = await loadActive() } catch (error) {
      setPack(null); setRound(null)
      throw error
    }
    if (!current || !pack || JSON.stringify(current.manifest) !== JSON.stringify(pack.manifest)) {
      setPack(current); setRound(null)
      throw new Error('Pack changed or is missing; start again or download it again')
    }
    setPack(current); action(current)
  }
  const pool = pack ? eligible(pack.manifest, top, mode) : []
  return <main>
    <header><h1>AniGuessr</h1><p>No account needed. The included demo is entirely fictional, not real anime.</p></header>
    <section aria-labelledby="packs-heading">
      <h2 id="packs-heading">Local content</h2>
      <p>{pack ? <>Active: <strong>{pack.manifest.label}</strong> {pack.manifest.synthetic ? '(synthetic)' : '(publisher-supplied; rights require independent review)'}</> : 'No active pack.'}</p>
      {pack && <details><summary>Snapshot and attribution</summary>
        <p>{pack.manifest.snapshot.source} · {pack.manifest.snapshot.retrieved} · {pack.manifest.snapshot.policy}</p>
        <ul>{[pack.manifest.snapshot.rights, ...pack.manifest.titles.map(title => title.rights), ...pack.manifest.assets.map(asset => asset.rights)].map((rights, index) =>
          <li key={index}>{rights.attribution} — {rights.source}; {rights.scope}; {rights.restrictions}{rights.expires ? `; expires ${rights.expires}` : ''}</li>)}</ul>
      </details>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => void run(async () => { setMessage('Generating synthetic demo…'); await install(await makeDemo()) })}>Download synthetic demo</button>
        <label className="file">Install manifest JSON <input type="file" accept="application/json,.json" disabled={busy} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void run(async () => { await install(JSON.parse(await file.text()) as unknown) })
        }} /></label>
        <button type="button" disabled={busy} onClick={() => void run(async () => { await removePacks(); setPack(null); setRound(null); setMessage('Local packs removed.') })}>Remove local packs</button>
      </div>
      <p role="status">{message}</p>
      <p>Downloads require network unless the chosen manifest embeds its assets. Removing packs clears all staged and installed data. Browser storage may be evicted.</p>
    </section>
    {pack && <GameSetup top={top} setTop={setTop} mode={mode} setMode={setMode} limit={limit} setLimit={setLimit} count={pool.length} disabled={busy} start={() => void run(async () => {
      await checked(current => { const available = eligible(current.manifest, top, mode); if (!available.length) throw new Error('No eligible titles'); setRound(startRound(available, mode, limit)); setRoundKey(value => value + 1) })
    })} />}
    {pack && round && <GameBoard key={roundKey} pack={pack} round={round} onGuess={id => void run(async () => {
      await checked(current => setRound(value => value ? guess(value, id, current.manifest.titles.map(title => title.id)) : value))
    })} onSkip={() => void run(async () => { await checked(() => setRound(value => value ? skip(value) : value)) })} />}
  </main>
}
