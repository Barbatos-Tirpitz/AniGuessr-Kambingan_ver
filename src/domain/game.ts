import { clueTypes, type ClueType, type Mode, type Pack, type Title } from './types'

export function eligible(pack: Pack, top: number, mode: Mode): Title[] {
  const titles = new Map(pack.titles.map(title => [title.id, title]))
  const needed = mode === 'combined' ? clueTypes : [mode]
  return pack.snapshot.ranking.slice(0, top).flatMap(id => {
    const title = titles.get(id)
    return title && needed.every(type => title.clues[type]) ? [title] : []
  })
}

export interface Round {
  answer: string
  mode: Mode
  shown: ClueType[]
  guessed: string[]
  remaining: number | null
  result: 'playing' | 'won' | 'lost'
}

function choose<T>(items: readonly T[], random: () => number): T {
  return items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))]
}
export function startRound(pool: Title[], mode: Mode, limit: number | null, random = Math.random): Round {
  if (!pool.length || (limit !== null && (!Number.isInteger(limit) || limit < 1))) throw new Error('Invalid round settings')
  return { answer: choose(pool, random).id, mode, shown: [mode === 'combined' ? choose(clueTypes, random) : mode], guessed: [], remaining: limit, result: 'playing' }
}
export function skip(round: Round, random = Math.random): Round {
  if (round.result !== 'playing' || round.mode !== 'combined') return round
  const unused = clueTypes.filter(type => !round.shown.includes(type))
  return unused.length ? { ...round, shown: [...round.shown, choose(unused, random)] } : round
}
export function guess(round: Round, id: string, validIds: readonly string[]): Round {
  if (round.result !== 'playing' || !validIds.includes(id) || round.guessed.includes(id)) return round
  if (id === round.answer) return { ...round, guessed: [...round.guessed, id], result: 'won' }
  const remaining = round.remaining === null ? null : round.remaining - 1
  return { ...round, guessed: [...round.guessed, id], remaining, result: remaining === 0 ? 'lost' : 'playing' }
}
export function searchTitles(titles: Title[], query: string): Title[] {
  const term = query.trim().toLocaleLowerCase()
  return term ? titles.filter(item => [item.title, ...item.aliases].some(name => name.toLocaleLowerCase().includes(term))) : []
}
