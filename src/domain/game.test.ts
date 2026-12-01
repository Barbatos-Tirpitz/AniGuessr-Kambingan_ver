// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimeSearch } from '../components/molecules/AnimeSearch'
import { commitExtraClue, eligible, guess, lose, nextRound, searchTitles, selectExtraClue, skip, startRound } from './game'
import type { Pack, Title } from './types'

const titles = [
  { id: 'a', title: 'Alpha', aliases: ['First'], clues: { screenshot: 's', portrait: 'p', audio: 'a', synopsis: 't' } },
  { id: 'b', title: 'Beta', aliases: [], clues: { screenshot: 's' } },
  { id: 'c', title: 'Gamma', aliases: [], clues: { screenshot: 's', portrait: 'p', audio: 'a', synopsis: 't' } },
] as Title[]
const pack = { titles, snapshot: { ranking: ['b', 'a', 'c'] } } as Pack
afterEach(cleanup)
describe('round rules', () => {
  it('filters only after selecting the global top N', () => {
    expect(eligible(pack, 1, 'combined')).toEqual([])
    expect(eligible(pack, 2, 'combined').map(title => title.id)).toEqual(['a'])
    expect(eligible(pack, 1, 'screenshot').map(title => title.id)).toEqual(['b'])
  })
  it('commits only ready, selected clues without spending guesses', () => {
    let round = startRound([titles[0]], 'combined', 5, () => 0.75)
    expect(round.shown[0]).toBe('synopsis')
    const pending = selectExtraClue(round, () => 0)!
    expect(round.score).toBe(100)
    expect(round.shown).toEqual(['synopsis'])
    round = commitExtraClue(round, pending)
    expect(commitExtraClue(round, pending)).toBe(round)
    for (let i = 0; i < 2; i++) round = commitExtraClue(round, selectExtraClue(round, () => 0)!)
    expect(new Set(round.shown).size).toBe(4)
    expect(round.remaining).toBe(5)
    expect(round.score).toBe(40)
    expect(round.extraClues).toBe(3)
    expect(selectExtraClue(round)).toBeNull()
    expect(() => skip(round)).toThrow()
  })
  it('handles limited, unlimited, duplicate and completed guesses', () => {
    let round = startRound([titles[0]], 'audio', 2)
    round = guess(round, 'b', ['a', 'b', 'c'])
    expect(guess(round, 'b', ['a', 'b', 'c'])).toBe(round)
    round = guess(round, 'c', ['a', 'b', 'c'])
    expect(round.result).toBe('lost')
    expect(guess(round, 'a', ['a'])).toBe(round)
    expect(selectExtraClue(round)).toBeNull()
    const unlimited = guess(startRound([titles[0]], 'audio', null), 'b', ['a', 'b'])
    expect(unlimited.remaining).toBeNull()
    expect(guess(unlimited, 'a', ['a']).result).toBe('won')
    expect(() => startRound([], 'audio', 5)).toThrow()
  })
  it('scores wins after deductions and rounds the multiplier', () => {
    const initial = startRound([titles[0]], 'combined', null, () => 0)
    expect(guess(initial, 'a', ['a']).terminalScore).toBe(150)
    const revealed = commitExtraClue(initial, selectExtraClue(initial, () => 0)!)
    expect(revealed.multiplier).toBe(1.25)
    expect(guess(revealed, 'a', ['a']).terminalScore).toBe(100)
    const wrong = guess(revealed, 'b', ['a', 'b'])
    expect(guess(wrong, 'a', ['a']).terminalScore).toBe(88)
    const twice = commitExtraClue(revealed, selectExtraClue(revealed, () => 0)!)
    expect(twice.multiplier).toBe(1)
    expect(guess(twice, 'a', ['a']).terminalScore).toBe(60)
  })
  it('allows exactly 20, refuses less and floors unique wrong guesses at zero', () => {
    let round = startRound([titles[0]], 'combined', null, () => 0)
    const ids = Array.from({ length: 11 }, (_, i) => `wrong-${i}`)
    for (const id of ids.slice(0, 8)) round = guess(round, id, ids)
    expect(round.score).toBe(20)
    const ready = selectExtraClue(round, () => 0)!
    const paid = commitExtraClue(round, ready)
    expect(paid.score).toBe(0)
    expect(paid.extraClues).toBe(1)
    round = guess(round, ids[8], ids)
    expect(round.score).toBe(10)
    expect(commitExtraClue(round, ready)).toBe(round)
    expect(selectExtraClue(round)).toBeNull()
    expect(guess(round, ids[8], ids)).toBe(round)
    for (const id of ids.slice(9)) round = guess(round, id, ids)
    expect(round.score).toBe(0)
    expect(round.remaining).toBeNull()
  })
  it('does not charge failed, invalid, stale or terminal reveals', () => {
    const round = startRound([titles[0]], 'combined', null, () => 0)
    const pending = selectExtraClue(round, () => 0)!
    expect(round.score).toBe(100) // failed readiness: no commit
    expect(commitExtraClue(round, { clue: pending.clue })).toBe(round)
    const lost = lose(round)
    expect(lost.terminalScore).toBe(0)
    expect(commitExtraClue(lost, pending)).toBe(lost)
    const won = guess(round, 'a', ['a'])
    expect(commitExtraClue(won, pending)).toBe(won)
    expect(lose(lost)).toBe(lost)
    const stale = selectExtraClue(round, () => 0)!
    const next = nextRound(round, [titles[0]], 'combined', null, () => 0)
    expect(commitExtraClue(next, stale)).toBe(next)
    const duplicate = selectExtraClue(round, () => 0)!
    const other = selectExtraClue(round, () => 0)!
    const committed = commitExtraClue(round, duplicate)
    expect(commitExtraClue(committed, other)).toBe(committed)
  })
  it('handles timeout, attempts exhaustion and previous-title avoidance', () => {
    const round = startRound([titles[0]], 'combined', 1, () => 0)
    const timedOut = lose(round)
    expect(timedOut.result).toBe('lost')
    expect(timedOut.terminalScore).toBe(0)
    expect(guess(timedOut, 'a', ['a'])).toBe(timedOut)
    expect(guess(round, 'b', ['b']).terminalScore).toBe(0)
    expect(nextRound(timedOut, [titles[0]], 'audio', 1, () => 0).answer).toBe('a')
    expect(nextRound(timedOut, [titles[0], titles[1]], 'audio', 1, () => 0).answer).toBe('b')
    expect(nextRound(timedOut, [titles[1]], 'audio', 1, () => 0).answer).toBe('b')
    expect(() => nextRound(timedOut, [], 'audio', 1)).toThrow()
  })
})
it('searches duplicate display names and aliases without merging IDs', () => {
  const same = [{ ...titles[0], id: 'one' }, { ...titles[0], id: 'two' }]
  expect(searchTitles(same, 'alpha').map(title => title.id)).toEqual(['one', 'two'])
  expect(searchTitles(same, 'first').map(title => title.id)).toEqual(['one', 'two'])
  const submit = vi.fn()
  render(createElement(AnimeSearch, { titles: same, onSubmit: submit, disabled: false }))
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'first' } })
  fireEvent.click(screen.getByRole('option', { name: 'Alpha (ID: two)' }))
  expect(screen.getByText('Title selected (ID: two).')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Submit guess' }))
  expect(submit).toHaveBeenCalledWith('two')
})
it('requires a selected suggestion and clears it on editing', () => {
  const submit = vi.fn()
  render(createElement(AnimeSearch, { titles, onSubmit: submit, disabled: false }))
  const input = screen.getByRole('combobox')
  const button = screen.getByRole('button', { name: 'Submit guess' }) as HTMLButtonElement
  fireEvent.change(input, { target: { value: 'first' } })
  expect(searchTitles(titles, 'first')[0].id).toBe('a')
  expect(button.disabled).toBe(true)
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(button.disabled).toBe(false)
  fireEvent.change(input, { target: { value: 'Alpha ' } })
  expect(button.disabled).toBe(true)
  fireEvent.click(screen.getByRole('option'))
  fireEvent.click(button)
  expect(submit).toHaveBeenCalledWith('a')
})
