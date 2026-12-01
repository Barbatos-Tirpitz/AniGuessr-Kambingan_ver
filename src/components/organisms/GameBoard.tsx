import { useEffect, useRef } from 'react'
import type { Round } from '../../domain/game'
import type { ClueType, InstalledPack, Title } from '../../domain/types'
import { AnimeSearch } from '../molecules/AnimeSearch'
import { AudioClue } from '../molecules/AudioClue'

export interface ReadyClue { type: ClueType; url?: string; text?: string; element?: HTMLImageElement | HTMLAudioElement }

// Preflight media without putting the candidate into the visible DOM.
export async function prepareClue(pack: InstalledPack, round: Round, type: ClueType): Promise<ReadyClue> {
  const answer = pack.manifest.titles.find(title => title.id === round.answer)
  const ref = answer?.clues[type]
  const blob = ref && pack.media[ref]
  if (!blob) throw new Error('Clue missing; download the pack again')
  if (type === 'synopsis') {
    const text = await blob.text()
    if (!text.trim()) throw new Error('Synopsis is empty')
    return { type, text }
  }
  const url = URL.createObjectURL(blob)
  const element = type === 'audio' ? document.createElement('audio') : new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => finish(new Error('Clue loading timed out')), 15000)
      let finished = false
      function finish(error?: Error) {
        if (finished) return
        finished = true
        window.clearTimeout(timer)
        element.onload = null
        element.onerror = null
        if (element instanceof HTMLAudioElement) {
          element.oncanplay = null
          if (error) { element.removeAttribute('src'); element.load() }
        }
        if (error) reject(error)
        else resolve()
      }
      element.onerror = () => finish(new Error('Clue could not be loaded'))
      if (element instanceof HTMLAudioElement) {
        element.controls = true
        element.setAttribute('aria-label', 'Audio clue')
        element.preload = 'auto'
        element.oncanplay = () => finish()
        element.src = url
        element.load()
      } else {
        element.alt = `${type} clue`
        element.className = 'clue'
        element.onload = () => {
          if (!element.naturalWidth || !element.naturalHeight) { finish(new Error('Image is empty')); return }
          if (element.decode) void element.decode().then(() => finish(), () => finish(new Error('Image could not be decoded')))
          else finish()
        }
        element.src = url
      }
    })
    return { type, url, element }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

function ImageClue({ element, onError }: { element: HTMLImageElement; onError: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = container.current
    node?.appendChild(element)
    return () => { element.remove() }
  }, [element])
  useEffect(() => {
    element.addEventListener('error', onError)
    return () => { element.removeEventListener('error', onError) }
  }, [element, onError])
  return <div ref={container} />
}

export function GameBoard({ pack, round, pool, clue, pending, error, retry, onMediaError, onGuess, onReveal, seconds, timed, warning }: {
  pack: InstalledPack; round: Round; pool: Title[]; clue: ReadyClue | null; pending: boolean; error: string
  retry: () => void; onMediaError: () => void; onGuess: (id: string) => void; onReveal: () => void
  seconds: number; timed: boolean; warning: boolean
}) {
  const answer = pack.manifest.titles.find(title => title.id === round.answer)!
  const names = new Map(pack.manifest.titles.map(title => [title.id, title.title]))
  const playing = round.result === 'playing'
  return <section className="card game-board" aria-labelledby="round-heading">
    <h2 id="round-heading">Mission clue{clue ? `: ${clue.type}` : ''}</h2>
    {!clue && !error && <p role="status">Loading initial clue…</p>}
    {clue && pending && <p role="status">Checking content or loading clue…</p>}
    {error && <div role="alert">{error} <button type="button" disabled={pending || !playing} onClick={retry}>Retry clue</button></div>}
    {clue && (clue.type === 'synopsis' ? <p>{clue.text}</p> : clue.type === 'audio' ? <AudioClue element={clue.element as HTMLAudioElement} onError={onMediaError} /> : <ImageClue element={clue.element as HTMLImageElement} onError={onMediaError} />)}
    {timed && clue && playing && <p className={warning ? 'status warning' : 'status'}>Time remaining: {seconds} seconds</p>}
    <p className="status" role="status">{warning && playing ? '10 seconds remaining.' : ''}</p>
    <p>Score: {round.score} · Extra clues: {round.extraClues} · Win multiplier: {round.multiplier}×</p>
    <p role="status">{playing ? round.remaining === null ? 'Unlimited guesses' : `${round.remaining} guesses remaining` : `${round.result === 'won' ? 'Correct!' : 'Round lost.'} Answer: ${answer.title}`}</p>
    {!playing && <div>
      <p>Final score: {round.terminalScore}. Wrong guesses: {round.guessed.filter(id => id !== round.answer).length} (−10 each); extra clues: {round.extraClues} (−20 each); multiplier: {round.multiplier}×{round.result === 'lost' ? ' (loss scores zero)' : ''}.</p>
      <p>Guess history: {round.guessed.length ? round.guessed.map(id => names.get(id) ?? id).join(', ') : 'None'}</p>
    </div>}
    {playing && round.mode === 'combined' && <button type="button" onClick={onReveal} disabled={pending || !clue || round.shown.length === 4 || round.score < 20}>Reveal extra clue (−20 points)</button>}
    {playing && <AnimeSearch titles={pool} onSubmit={onGuess} disabled={pending || !clue} />}
  </section>
}
