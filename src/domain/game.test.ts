// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AnimeSearch } from '../components/molecules/AnimeSearch'
import { eligible, guess, searchTitles, skip, startRound } from './game'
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
  it('uses four nonrepeating randomized clues without spending guesses', () => {
    let round = startRound([titles[0]], 'combined', 5, () => 0.75)
    expect(round.shown[0]).toBe('synopsis')
    for (let i = 0; i < 3; i++) round = skip(round, () => 0)
    expect(new Set(round.shown).size).toBe(4)
    expect(round.remaining).toBe(5)
    expect(skip(round)).toBe(round)
  })
  it('handles limited, unlimited, duplicate and completed guesses', () => {
    let round = startRound([titles[0]], 'audio', 2)
    round = guess(round, 'b', ['a', 'b', 'c'])
    expect(guess(round, 'b', ['a', 'b', 'c'])).toBe(round)
    round = guess(round, 'c', ['a', 'b', 'c'])
    expect(round.result).toBe('lost')
    expect(guess(round, 'a', ['a'])).toBe(round)
    expect(skip(round)).toBe(round)
    const unlimited = guess(startRound([titles[0]], 'audio', null), 'b', ['a', 'b'])
    expect(unlimited.remaining).toBeNull()
    expect(guess(unlimited, 'a', ['a']).result).toBe('won')
    expect(() => startRound([], 'audio', 5)).toThrow()
  })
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
