import { useEffect, useRef, useState } from 'react'
import { GameBoard, prepareClue, type ReadyClue } from './components/organisms/GameBoard'
import { GameSetup } from './components/organisms/GameSetup'
import { DatabaseViewer } from './components/organisms/DatabaseViewer'
import { CatalogViewer } from './components/organisms/CatalogViewer'
import { PlayerStats } from './components/organisms/PlayerStats'
import { Tutorial } from './components/organisms/Tutorial'
import { makeDemo } from './data/demo'
import { installPack, loadActive, removePacks } from './data/pack'
import { defaultAchievements, defaultSettings, defaultStats, readPlayer, resetPlayerStats, updatePlayer, writePlayer, type Achievements, type PlayerData, type Settings, type Stats } from './data/player'
import { commitExtraClue, eligible, guess, lose, nextRound, selectExtraClue, startRound, type ClueSelection, type Round } from './domain/game'
import type { InstalledPack, Title } from './domain/types'

function loadPlayer() {
  const errors: string[] = []
  const present = { settings: false, stats: false, achievements: false }
  function read<K extends 'settings' | 'stats' | 'achievements'>(key: K, fallback: { settings: Settings; stats: Stats; achievements: Achievements }[K]) {
    try {
      const value = readPlayer(key)
      present[key] = value !== null
      return value ?? fallback
    } catch (error) {
      errors.push(`${key}: ${error instanceof Error ? error.message : 'storage unavailable'}`)
      return fallback
    }
  }
  const settings = read('settings', defaultSettings), stats = read('stats', defaultStats), achievements = read('achievements', defaultAchievements)
  return { settings, stats, achievements, errors, present }
}

export default function App() {
  const [initial] = useState(loadPlayer)
  const [settings, setSettings] = useState(initial.settings)
  const [stats, setStats] = useState(initial.stats)
  const [achievements, setAchievements] = useState(initial.achievements)
  const [storageMessage, setStorageMessage] = useState(initial.errors.length ? `Player storage error: ${initial.errors.join('; ')}. Using memory only until saved.` : 'Player data is browser-local and may be evicted.')
  const knownStorage = useRef(initial.present)
  const statsRef = useRef(stats)
  const achievementsRef = useRef(achievements)
  const playerQueue = useRef({ stats: Promise.resolve(), achievements: Promise.resolve() })
  const playerRevision = useRef({ stats: 0, achievements: 0 })
  const playerFailed = useRef({ stats: false, achievements: false })
  const streakRef = useRef(0)
  const [streak, setStreak] = useState(0)
  const [recap, setRecap] = useState<{ answer: string; result: 'won' | 'lost'; points: number }[]>([])
  const [pack, setPack] = useState<InstalledPack | null>(null)
  const [round, setRound] = useState<Round | null>(null)
  const roundRef = useRef<Round | null>(null)
  const [roundKey, setRoundKey] = useState(0)
  const generation = useRef(0)
  const [roundPool, setRoundPool] = useState<Title[]>([])
  const [clue, setClue] = useState<ReadyClue | null>(null)
  const clueRef = useRef<ReadyClue | null>(null)
  const urls = useRef<string[]>([])
  const [clueError, setClueError] = useState('')
  const retrySelection = useRef<ClueSelection | null>(null)
  const retryShown = useRef(false)
  const deadline = useRef<number | null>(null)
  const [timed, setTimed] = useState(false)
  const [seconds, setSeconds] = useState(60)
  const [warning, setWarning] = useState(false)
  const [busy, setBusy] = useState(true)
  const lock = useRef(false)
  const [message, setMessage] = useState('Checking local storage…')
  const [activePanel, setActivePanel] = useState<'tutorial' | 'stats' | 'setup' | 'database' | 'catalog' | 'recap' | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const dialog = useRef<HTMLDivElement | null>(null)
  const wasPanelOpen = useRef(false)

  useEffect(() => {
    let active = true
    void loadActive().then(value => {
      if (active) { setPack(value); setMessage(value ? 'Installed pack verified.' : 'No pack installed. Download the synthetic demo to play.'); setBusy(false) }
    }).catch(() => { if (active) { setMessage('Local storage is unavailable or the pack is incomplete. Allow storage and download again.'); setBusy(false) } })
    return () => { active = false }
  }, [])
  useEffect(() => () => { generation.current++; urls.current.forEach(url => URL.revokeObjectURL(url)) }, [])

  function persist(kind: 'settings', value: Settings) {
    try { writePlayer(kind, value); knownStorage.current[kind] = true } catch (error) {
      setStorageMessage(`Could not save ${kind}: ${error instanceof Error ? error.message : 'storage unavailable'}. Changes remain in memory; browser storage may be evicted.`)
    }
  }
  function persistUpdate<K extends 'stats' | 'achievements'>(kind: K, update: (value: PlayerData[K]) => PlayerData[K], resetStats = false) {
    const revision = ++playerRevision.current[kind]
    playerQueue.current[kind] = playerQueue.current[kind].then(async () => {
      if (playerFailed.current[kind] && !resetStats) return
      if (resetStats) playerFailed.current.stats = false
      try {
        const saved = resetStats ? await resetPlayerStats() : await updatePlayer(kind, update)
        knownStorage.current[kind] = true
        if (revision === playerRevision.current[kind]) {
          if (kind === 'stats') { statsRef.current = saved as Stats; setStats(saved as Stats) }
          else { achievementsRef.current = saved as Achievements; setAchievements(saved as Achievements) }
        }
      } catch (error) {
        playerFailed.current[kind] = true
        const detail = `Could not save ${kind}: ${error instanceof Error ? error.message : 'storage unavailable'}. This session's ${kind} remain in memory and will be lost on reload; reload to retry saving future changes.`
        setStorageMessage(previous => previous.startsWith('Could not save ') ? `${previous} ${detail}` : detail)
      }
    })
  }
  useEffect(() => {
    function checkStorage() {
      for (const kind of ['settings', 'stats', 'achievements'] as const) {
        try {
          if (knownStorage.current[kind] && readPlayer(kind) === null) {
            setStorageMessage(`Saved ${kind} disappeared, possibly due to browser eviction. Current values remain in memory.`)
          }
        } catch (error) {
          setStorageMessage(`Cannot read saved ${kind}: ${error instanceof Error ? error.message : 'storage unavailable'}. Current values remain in memory.`)
        }
      }
    }
    window.addEventListener('focus', checkStorage)
    document.addEventListener('visibilitychange', checkStorage)
    return () => { window.removeEventListener('focus', checkStorage); document.removeEventListener('visibilitychange', checkStorage) }
  }, [])
  function updateSettings(next: Settings) { setSettings(next); persist('settings', next) }
  function updateRound(next: Round) {
    const previous = roundRef.current
    roundRef.current = next
    setRound(next)
    if (previous?.result === 'playing' && next.result !== 'playing') {
      deadline.current = null
      const newStreak = next.result === 'won' ? streakRef.current + 1 : 0
      streakRef.current = newStreak; setStreak(newStreak)
      setRecap(items => [...items, { answer: pack?.manifest.titles.find(title => title.id === next.answer)?.title ?? next.answer, result: next.result as 'won' | 'lost', points: next.terminalScore ?? 0 }])
      const addResult = (value: Stats) => ({ wins: value.wins + (next.result === 'won' ? 1 : 0), losses: value.losses + (next.result === 'lost' ? 1 : 0), points: value.points + (next.terminalScore ?? 0) })
      const addAchievements = (value: Achievements) => ({ firstWin: value.firstWin || next.result === 'won', threeWins: value.threeWins || newStreak >= 3 })
      statsRef.current = addResult(statsRef.current); setStats(statsRef.current); persistUpdate('stats', addResult)
      achievementsRef.current = addAchievements(achievementsRef.current); setAchievements(achievementsRef.current); persistUpdate('achievements', addAchievements)
    }
  }
  function expire(): boolean {
    if (deadline.current !== null && Date.now() >= deadline.current) {
      if (roundRef.current?.result === 'playing') updateRound(lose(roundRef.current))
      return true
    }
    return roundRef.current?.result !== 'playing'
  }
  useEffect(() => {
    function tick() {
      if (deadline.current === null) return
      const left = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))
      setSeconds(left)
      if (left <= 10 && left > 0) setWarning(true)
      expire()
    }
    const id = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', tick) }
  })

  async function run(work: () => Promise<void>) {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { await work() } catch (error) {
      setMessage(`${error instanceof Error ? error.message : 'Storage or network error'}. Retry, free storage, or remove packs. The previous active pack is retained if installation failed.`)
    } finally { lock.current = false; setBusy(false) }
  }
  function clearRound() {
    generation.current++; deadline.current = null; roundRef.current = null; setRound(null); clueRef.current = null; setClue(null); setClueError('')
    retrySelection.current = null; retryShown.current = false
    urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = []
  }
  function allowAbandon() {
    if (roundRef.current?.result !== 'playing' || expire()) return true
    const confirmed = window.confirm('Abandon this round? It will not be recorded.')
    expire()
    return confirmed
  }
  async function install(raw: unknown) {
    const installed = await installPack(raw, (done, total) => setMessage(`Downloading and verifying ${done}/${total} assets…`))
    clearRound(); setPack(installed); setMessage('Pack installed and verified. Offline play requires a cached shell.')
  }
  async function checked(): Promise<InstalledPack> {
    let current: InstalledPack | null
    try { current = await loadActive() } catch (error) {
      setPack(null); clearRound(); throw error
    }
    if (!current || !pack || JSON.stringify(current.manifest) !== JSON.stringify(pack.manifest)) {
      setPack(current); clearRound()
      throw new Error('Pack changed or is missing; start again or download it again')
    }
    setPack(current)
    return current
  }
  async function loadClue(current: InstalledPack, target: Round, selection: ClueSelection | null, token: number, timerEnabled: boolean) {
    try {
      const prepared = await prepareClue(current, target, selection?.clue ?? target.shown[0])
      if (generation.current !== token || roundRef.current?.result !== 'playing' || (selection && expire())) {
        if (prepared.url) URL.revokeObjectURL(prepared.url)
        return
      }
      if (selection) {
        const before = roundRef.current
        const committed = commitExtraClue(before, selection)
        if (committed === before) { if (prepared.url) URL.revokeObjectURL(prepared.url); return }
        updateRound(committed)
      } else if (timerEnabled) {
        deadline.current = Date.now() + 60000; setSeconds(60)
      }
      if (prepared.url) urls.current.push(prepared.url)
      clueRef.current = prepared; setClue(prepared); setClueError(''); retrySelection.current = null
    } catch (error) {
      if (generation.current === token && roundRef.current?.result === 'playing' && (!selection || !expire())) {
        retrySelection.current = selection
        setClueError(`${error instanceof Error ? error.message : 'Clue failed to load'}. No points were charged.`)
      }
    }
  }
  const pool = pack ? eligible(pack.manifest, settings.top, settings.mode) : []
  function start() {
    if (!allowAbandon()) return
    const previous = roundRef.current
    if (previous?.result === 'playing') clearRound()
    void run(async () => {
      const current = await checked()
      const available = eligible(current.manifest, settings.top, settings.mode)
      if (!available.length) throw new Error('No eligible titles')
      const next = previous ? nextRound(previous, available, settings.mode, settings.limit) : startRound(available, settings.mode, settings.limit)
      clearRound()
      roundRef.current = next; setRound(next); setRoundPool(available); setRoundKey(value => value + 1)
      setTimed(settings.timer); setWarning(false); setSeconds(60)
      await loadClue(current, next, null, generation.current, settings.timer)
    })
  }
  function reveal(retry: boolean) {
    void run(async () => {
      if (expire()) return
      const target = roundRef.current!
      const selection = retry ? retrySelection.current : selectExtraClue(target)
      if (!selection) return
      const token = generation.current
      const current = await checked()
      if (generation.current !== token || expire()) return
      await loadClue(current, target, selection, token, timed)
    })
  }
  function retry() {
    if (retryShown.current) {
      void run(async () => {
        if (expire()) return
        const target = roundRef.current!
        const token = generation.current
        const current = await checked()
        if (generation.current !== token || expire()) return
        try {
          const prepared = await prepareClue(current, target, target.shown[target.shown.length - 1])
          if (generation.current !== token || expire()) { if (prepared.url) URL.revokeObjectURL(prepared.url); return }
          if (prepared.url) urls.current.push(prepared.url)
          retryShown.current = false; clueRef.current = prepared; setClue(prepared); setClueError('')
        } catch (error) {
          if (generation.current === token && !expire()) setClueError(`${error instanceof Error ? error.message : 'Clue failed to load'}. Retry without another charge.`)
        }
      })
      return
    }
    if (clue) { reveal(true); return }
    void run(async () => {
      const target = roundRef.current
      if (!target || target.result !== 'playing') return
      const token = generation.current
      const current = await checked()
      if (generation.current === token) await loadClue(current, target, null, token, timed)
    })
  }
  function openPanel(panel: Exclude<typeof activePanel, null>, button: HTMLButtonElement) {
    opener.current = button
    setActivePanel(panel)
  }
  function closePanel() { setActivePanel(null) }
  useEffect(() => {
    if (!activePanel) {
      if (wasPanelOpen.current) {
        if (opener.current?.isConnected) opener.current.focus()
        else {
          const control = [...document.querySelectorAll<HTMLElement>('main button:not([disabled])')].find(item => !item.hidden && item.getAttribute('aria-hidden') !== 'true')
          const fallback = control ?? document.querySelector<HTMLElement>('main h1, main h2')
          fallback?.focus()
        }
        wasPanelOpen.current = false
      }
      return
    }
    wasPanelOpen.current = true
    const node = dialog.current
    node?.querySelector<HTMLElement>('button, input, select, [tabindex]:not([tabindex="-1"])')?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setActivePanel(null); return }
      if (event.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll<HTMLElement>('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter(item => !item.hasAttribute('disabled'))
      if (!items.length) return
      const index = items.indexOf(document.activeElement as HTMLElement)
      const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : (index === items.length - 1 ? 0 : index + 1)
      event.preventDefault()
      items[next].focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [activePanel])
  return <main>
    <header><h1 tabIndex={-1}>AniGuessr</h1><p>No account needed. The included demo is entirely fictional, not real anime.</p>
      <nav className="actions" aria-label="Game controls">
        <button type="button" onClick={event => openPanel('tutorial', event.currentTarget)}>How to play</button>
        <button type="button" onClick={event => openPanel('stats', event.currentTarget)}>Flight record</button>
        <button type="button" onClick={event => openPanel('catalog', event.currentTarget)}>Anime catalog</button>
        {pack && <button type="button" onClick={event => openPanel('database', event.currentTarget)}>Pack database</button>}
        {pack && <button type="button" onClick={event => openPanel('setup', event.currentTarget)}>{round ? 'Round settings' : 'Set up a round'}</button>}
        {recap.length > 0 && (!round || round.result !== 'playing') && <button type="button" onClick={event => openPanel('recap', event.currentTarget)}>Session recap</button>}
      </nav>
    </header>
    {pack && round && <GameBoard key={roundKey} pack={pack} round={round} pool={roundPool} clue={clue} pending={busy} error={clueError} retry={retry} onMediaError={() => {
      if (roundRef.current?.result !== 'playing' || clueRef.current !== clue) return
      generation.current++; retrySelection.current = null; retryShown.current = true; clueRef.current = null
      setClue(null); setClueError('The displayed clue failed. Retry without another charge.')
    }} timed={timed} seconds={seconds} warning={warning} onGuess={id => void run(async () => {
      if (expire() || !clue) return
      const token = generation.current
      const current = await checked()
      if (token !== generation.current || expire()) return
      const validIds = roundPool.filter(title => current.manifest.titles.some(item => item.id === title.id)).map(title => title.id)
      updateRound(guess(roundRef.current!, id, validIds))
    })} onReveal={() => reveal(false)} />}
    {!round && <section className="card empty-game" aria-labelledby="game-start-heading"><h2 id="game-start-heading">Ready for your mission?</h2><p>Choose your settings to start a round and reveal the first clue.</p>{pack ? <button type="button" onClick={event => openPanel('setup', event.currentTarget)}>Set up a round</button> : <button type="button" onClick={event => openPanel('database', event.currentTarget)}>Install a local pack</button>}</section>}
    <p className="status" role="status">{storageMessage}</p>
    {activePanel && <div className="overlay-backdrop" role="presentation" onClick={event => { if (event.target === event.currentTarget) closePanel() }}>
      <div className="context-panel" role="dialog" aria-modal="true" aria-labelledby="context-heading" ref={dialog}>
        <div className="panel-heading"><h2 id="context-heading">{activePanel === 'tutorial' ? 'Flight guide' : activePanel === 'stats' ? 'Flight record' : activePanel === 'setup' ? 'Set up a round' : activePanel === 'database' ? 'Local content and pack database' : activePanel === 'catalog' ? 'Local anime catalog' : 'Session recap'}</h2><button className="ui-button" type="button" aria-label="Close panel" onClick={closePanel}>×</button></div>
        {activePanel === 'tutorial' && <Tutorial />}
        {activePanel === 'stats' && <PlayerStats stats={stats} achievements={achievements} streak={streak} reset={() => {
          if (!window.confirm('Reset wins, losses and total points? Achievements, settings and packs will be kept.')) return
          statsRef.current = { ...defaultStats }; setStats(statsRef.current); persistUpdate('stats', () => ({ ...defaultStats }), true)
        }} />}
        {activePanel === 'setup' && pack && <GameSetup top={settings.top} setTop={top => updateSettings({ ...settings, top })} mode={settings.mode} setMode={mode => updateSettings({ ...settings, mode })} limit={settings.limit} setLimit={limit => updateSettings({ ...settings, limit })} timer={settings.timer} setTimer={timer => updateSettings({ ...settings, timer })} count={pool.length} disabled={busy} buttonLabel={round ? 'Next round' : 'Start round'} start={() => { start(); closePanel() }} reset={() => {
          if (window.confirm('Reset settings to defaults? Stats, achievements and packs will be kept.')) updateSettings({ ...defaultSettings })
        }} />}
        {activePanel === 'database' && <section aria-label="Local content">
      <p>{pack ? <>Active: <strong>{pack.manifest.label}</strong> {pack.manifest.synthetic ? '(synthetic)' : '(publisher-supplied; rights require independent review)'}</> : 'No active pack.'}</p>
      {pack && <details><summary>Snapshot and attribution</summary>
        <p>{pack.manifest.snapshot.source} · {pack.manifest.snapshot.retrieved} · {pack.manifest.snapshot.policy}</p>
        <ul>{[pack.manifest.snapshot.rights, ...pack.manifest.titles.map(title => title.rights), ...pack.manifest.assets.map(asset => asset.rights)].map((rights, index) =>
          <li key={index}>{rights.attribution} — {rights.source}; {rights.scope}; {rights.restrictions}{rights.expires ? `; expires ${rights.expires}` : ''}</li>)}</ul>
      </details>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => { if (allowAbandon()) { if (roundRef.current?.result === 'playing') clearRound(); void run(async () => { setMessage('Generating synthetic demo…'); await install(await makeDemo()) }) } }}>Download synthetic demo</button>
        <label className="file">Install manifest JSON <input type="file" accept="application/json,.json" disabled={busy} onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file && allowAbandon()) { if (roundRef.current?.result === 'playing') clearRound(); void run(async () => { await install(JSON.parse(await file.text()) as unknown) }) }
        }} /></label>
        <button type="button" disabled={busy} onClick={() => { const confirmed = window.confirm('Remove all local packs?'); expire(); if (confirmed && allowAbandon()) { if (roundRef.current?.result === 'playing') clearRound(); void run(async () => { await removePacks(); clearRound(); setPack(null); setMessage('Local packs removed.') }) } }}>Remove local packs</button>
      </div>
      <p className="status" role="status">{message}</p>
      <p>Downloads require network unless the chosen manifest embeds its assets. Removing packs clears all staged and installed data. Browser storage may be evicted.</p>
    </section>}
        {activePanel === 'database' && pack && <DatabaseViewer pack={pack.manifest} />}
        {activePanel === 'catalog' && <CatalogViewer />}
        {activePanel === 'recap' && <section aria-label="Session recap"><ol>{recap.map((item, index) => <li key={index}>{item.answer} — {item.result}, {item.points} points</li>)}</ol><p>Recap and streak last only for this session.</p></section>}
      </div>
    </div>}
  </main>
}
