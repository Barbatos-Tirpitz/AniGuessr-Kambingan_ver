import { useEffect, useState } from 'react'
import type { Round } from '../../domain/game'
import type { InstalledPack } from '../../domain/types'
import { AnimeSearch } from '../molecules/AnimeSearch'
import { AudioClue } from '../molecules/AudioClue'

export function GameBoard({ pack, round, onGuess, onSkip }: { pack: InstalledPack; round: Round; onGuess: (id: string) => void; onSkip: () => void }) {
  const answer = pack.manifest.titles.find(title => title.id === round.answer)!
  const type = round.shown[round.shown.length - 1]
  const blob = pack.media[answer.clues[type]!]
  const [resource, setResource] = useState<{ blob: Blob; url: string; synopsis: string } | null>(null)
  useEffect(() => {
    if (!blob) return
    const objectUrl = URL.createObjectURL(blob)
    let active = true
    setResource({ blob, url: objectUrl, synopsis: '' })
    if (type === 'synopsis') void blob.text().then(value => { if (active) setResource({ blob, url: objectUrl, synopsis: value }) })
    return () => { active = false; URL.revokeObjectURL(objectUrl) }
  }, [blob, type])
  const ready = resource?.blob === blob ? resource : null
  return <section aria-labelledby="round-heading">
    <h2 id="round-heading">Round: {type}</h2>
    {!blob ? <p role="alert">Clue missing. Download the pack again.</p> : !ready ? <p>Loading clue…</p> : type === 'synopsis' ? <p>{ready.synopsis}</p> :
      type === 'audio' ? <AudioClue url={ready.url} /> : <img className="clue" src={ready.url} alt={`${type} clue`} />}
    <p role="status">{round.result === 'playing' ? round.remaining === null ? 'Unlimited guesses' : `${round.remaining} guesses remaining` : `${round.result === 'won' ? 'Correct!' : 'Out of guesses.'} Answer: ${answer.title}`}</p>
    {round.mode === 'combined' && <button type="button" onClick={onSkip} disabled={round.result !== 'playing' || round.shown.length === 4}>Skip clue ({4 - round.shown.length} left)</button>}
    <AnimeSearch titles={pack.manifest.titles} onSubmit={onGuess} disabled={round.result !== 'playing'} />
  </section>
}
