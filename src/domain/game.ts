import { clueTypes, type ClueType, type Mode, type Pack, type Title } from './types'

const roundKey = Symbol('round')
export interface ClueSelection { readonly clue: ClueType }
const selections = new WeakMap<ClueSelection, { key: object; clue: ClueType }>()

export function eligible(pack: Pack, top: number, mode: Mode): Title[] {
  const titles = new Map(pack.titles.map(title => [title.id, title]))
  const needed = mode === 'combined' ? clueTypes : [mode]
  return pack.snapshot.ranking.slice(0, top).flatMap(id => {
    const title = titles.get(id)
    return title && needed.every(type => title.clues[type]) ? [title] : []
  })
}

export interface Round {
  [roundKey]: object
  answer: string
  mode: Mode
  shown: ClueType[]
  guessed: string[]
  remaining: number | null
  result: 'playing' | 'won' | 'lost'
  score: number
  extraClues: number
  multiplier: 1 | 1.25 | 1.5
  terminalScore: number | null
}

function choose<T>(items: readonly T[], random: () => number): T {
  return items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))]
}
export function startRound(pool: Title[], mode: Mode, limit: number | null, random = Math.random, previousAnswer?: string): Round {
  if (!pool.length || (limit !== null && (!Number.isInteger(limit) || limit < 1))) throw new Error('Invalid round settings')
  const alternatives = pool.filter(title => title.id !== previousAnswer)
  return { [roundKey]: {}, answer: choose(alternatives.length ? alternatives : pool, random).id, mode, shown: [mode === 'combined' ? choose(clueTypes, random) : mode], guessed: [], remaining: limit, result: 'playing', score: 100, extraClues: 0, multiplier: 1.5, terminalScore: null }
}
export function nextRound(round: Round, pool: Title[], mode: Mode, limit: number | null, random = Math.random): Round {
  return startRound(pool, mode, limit, random, round.answer)
}
export function selectExtraClue(round: Round, random = Math.random): ClueSelection | null {
  if (round.result !== 'playing' || round.mode !== 'combined' || round.score < 20) return null
  const unused = clueTypes.filter(type => !round.shown.includes(type))
  if (!unused.length) return null
  const clue = choose(unused, random)
  const selection = Object.freeze({ clue })
  selections.set(selection, { key: round[roundKey], clue })
  return selection
}
export function commitExtraClue(round: Round, selection: ClueSelection): Round {
  const selected = selections.get(selection)
  const clue = selected?.clue
  if (round.result !== 'playing' || round.mode !== 'combined' || round.score < 20 ||
      !selected || selected.key !== round[roundKey] || !clue || round.shown.includes(clue)) return round
  const extraClues = round.extraClues + 1
  return { ...round, shown: [...round.shown, clue], score: round.score - 20, extraClues, multiplier: extraClues === 1 ? 1.25 : 1 }
}
// The old immediate reveal cannot establish that the media loaded successfully.
export function skip(_round: Round, _random = Math.random): Round {
  void _round
  void _random
  throw new Error('Use selectExtraClue and commitExtraClue after successful readiness')
}
export function lose(round: Round): Round {
  return round.result === 'playing' ? { ...round, result: 'lost', terminalScore: 0 } : round
}
export function guess(round: Round, id: string, validIds: readonly string[]): Round {
  if (round.result !== 'playing' || !validIds.includes(id) || round.guessed.includes(id)) return round
  if (id === round.answer) return { ...round, guessed: [...round.guessed, id], result: 'won', terminalScore: Math.round(round.score * round.multiplier) }
  const remaining = round.remaining === null ? null : round.remaining - 1
  const updated = { ...round, guessed: [...round.guessed, id], remaining, score: Math.max(0, round.score - 10) }
  return remaining === 0 ? lose(updated) : updated
}
export function searchTitles(titles: Title[], query: string): Title[] {
  const term = query.trim().toLocaleLowerCase()
  return term ? titles.filter(item => [item.title, ...item.aliases].some(name => name.toLocaleLowerCase().includes(term))) : []
}
