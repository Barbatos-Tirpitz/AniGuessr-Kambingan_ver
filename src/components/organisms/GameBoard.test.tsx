// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { startRound } from '../../domain/game'
import type { InstalledPack, Title } from '../../domain/types'
import { GameBoard, prepareClue } from './GameBoard'

afterEach(cleanup)
const title: Title = { id: 'a', title: 'Secret', aliases: [], rights: { attribution: 'Demo', source: 'Demo', permission: 'Demo', scope: 'Demo', restrictions: 'None', expires: null }, clues: { synopsis: 'text' } }
const textBlob = (text: string) => Object.assign(new Blob([text], { type: 'text/plain' }), { text: async () => text })
const pack: InstalledPack = { manifest: { version: 1, id: 'demo', label: 'Demo', synthetic: true, titles: [title], snapshot: { id: 'snapshot', ranking: ['a'], rights: title.rights, source: 'Demo', retrieved: '2025-01-01', policy: 'Demo' }, assets: [] }, media: { text: textBlob('A fictional clue') } }

it('does not render a failed or still-loading clue', () => {
  const round = startRound([title], 'synopsis', 5)
  render(<GameBoard pack={pack} round={round} pool={[title]} clue={null} pending={false} error="Unable to load" retry={vi.fn()} onMediaError={vi.fn()} onGuess={vi.fn()} onReveal={vi.fn()} seconds={60} timed={true} warning={false} />)
  expect(screen.getByRole('alert').textContent).toContain('Unable to load')
  expect(screen.queryByText('A fictional clue')).toBeNull()
  expect((screen.getByRole('combobox') as HTMLInputElement).disabled).toBe(true)
})
it('requires non-empty readable synopsis text', async () => {
  const round = startRound([title], 'synopsis', 5)
  await expect(prepareClue(pack, round, 'synopsis')).resolves.toEqual({ type: 'synopsis', text: 'A fictional clue' })
  const empty = { ...pack, media: { text: textBlob('  ') } }
  await expect(prepareClue(empty, round, 'synopsis')).rejects.toThrow('empty')
})
