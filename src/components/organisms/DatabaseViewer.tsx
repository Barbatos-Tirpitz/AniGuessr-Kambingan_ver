import { useState } from 'react'
import type { Pack, TitleV2 } from '../../domain/types'

export function DatabaseViewer({ pack }: { pack: Pack }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [year, setYear] = useState('')
  const [season, setSeason] = useState('')
  const [source, setSource] = useState('')
  const songs = pack.version === 2 ? pack.songs ?? [] : []
  const includes = (value: string, filter: string) => value.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())
  const titles = pack.titles.filter(item => {
    const title = item
    const metadata: TitleV2 | undefined = pack.version === 2 ? item : undefined
    const related = songs.filter(song => song.animeId === title.id)
    return [title.title, ...title.aliases, ...related.flatMap(song => [song.title, ...song.artists])].some(value => includes(value, query)) &&
      (!category || (!Array.isArray(metadata?.categories) ? includes('Unknown', category) : metadata.categories.some(value => includes(value, category)))) &&
      (!year || includes(metadata?.premiereYear?.toString() ?? 'Unknown', year)) &&
      (!season || includes(metadata?.premiereSeason ?? 'Unknown', season)) &&
      (!source || includes(metadata?.sourceMaterial ?? 'Unknown', source))
  })
  return <section aria-labelledby="database-heading">
    <h2 id="database-heading">Pack database</h2>
    <div className="settings">
      <label>Title, alias, song or artist <input value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label>Category <input value={category} onChange={event => setCategory(event.target.value)} /></label>
      <label>Year <input value={year} onChange={event => setYear(event.target.value)} /></label>
      <label>Season <input value={season} onChange={event => setSeason(event.target.value)} /></label>
      <label>Source <input value={source} onChange={event => setSource(event.target.value)} /></label>
    </div>
    <p role="status">{titles.length} matching titles.</p>
    {titles.length === 0 && <p>No titles match these filters.</p>}
    <ul>{titles.map(item => {
      const title = item
      const metadata: TitleV2 | undefined = pack.version === 2 ? item : undefined
      const related = songs.filter(song => song.animeId === title.id)
      return <li key={title.id}><strong>{title.title}</strong>
        <p>Aliases: {title.aliases.length ? title.aliases.join(', ') : 'None'}<br />
          Categories: {!Array.isArray(metadata?.categories) ? 'Unknown' : metadata.categories.length ? metadata.categories.join(', ') : 'None'} · Year: {metadata?.premiereYear ?? 'Unknown'} · Season: {metadata?.premiereSeason ?? 'Unknown'} · Source: {metadata?.sourceMaterial ?? 'Unknown'}</p>
        <p>Songs: {pack.version === 1 || pack.songs === undefined ? 'Unknown' : related.length ? related.map(song => `${song.title} — ${song.artists.join(', ')}`).join('; ') : 'None'}</p>
      </li>
    })}</ul>
  </section>
}
