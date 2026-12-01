import { useId, useState } from 'react'
import { searchTitles } from '../../domain/game'
import type { Title } from '../../domain/types'

export function AnimeSearch({ titles, onSubmit, disabled }: { titles: Title[]; onSubmit: (id: string) => void; disabled: boolean }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const listId = useId()
  const matches = searchTitles(titles, query).slice(0, 20)
  const names = new Set<string>(), duplicateNames = new Set<string>()
  for (const title of titles) {
    if (names.has(title.title)) duplicateNames.add(title.title)
    names.add(title.title)
  }
  function select(title: Title) { setQuery(title.title); setSelected(title.id); setOpen(false) }
  return <div className="search">
    <label htmlFor={`${listId}-input`}>Search titles or aliases</label>
    <input id={`${listId}-input`} role="combobox" aria-autocomplete="list" aria-expanded={open && matches.length > 0}
      aria-controls={listId} aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
      autoComplete="off" disabled={disabled} value={query} onFocus={() => setOpen(true)}
      onChange={event => { setQuery(event.target.value); setSelected(null); setActive(0); setOpen(true) }}
      onKeyDown={event => {
        if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); setOpen(true); setActive(value => Math.min(value + 1, matches.length - 1)) }
        if (event.key === 'ArrowUp' && matches.length) { event.preventDefault(); setOpen(true); setActive(value => Math.max(value - 1, 0)) }
        if (event.key === 'Enter' && open && matches[active]) { event.preventDefault(); select(matches[active]) }
        if (event.key === 'Escape') setOpen(false)
      }} />
    {open && matches.length > 0 && <ul id={listId} role="listbox" aria-label="Matching titles">
      {matches.map((title, index) => <li id={`${listId}-${index}`} key={title.id} role="option" aria-selected={index === active}
        data-active={index === active ? 'true' : undefined}
        onMouseEnter={() => setActive(index)}
        onMouseDown={event => event.preventDefault()} onClick={() => select(title)}>{title.title}{duplicateNames.has(title.title) ? ` (ID: ${title.id})` : ''}</li>)}
    </ul>}
    <p role="status">{selected ? `Title selected${duplicateNames.has(query) ? ` (ID: ${selected})` : ''}.` : query.trim() ? `${matches.length} matches${matches.length === 0 ? '. Try another title.' : '. Select one to guess.'}` : 'Type to find a title.'}</p>
    <button type="button" disabled={!selected || disabled} onClick={() => {
      if (selected) { onSubmit(selected); setSelected(null); setQuery(''); setOpen(false) }
    }}>Submit guess</button>
  </div>
}
