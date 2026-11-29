import { clueTypes, type Mode } from '../../domain/types'

export function GameSetup(props: {
  top: number; setTop: (value: number) => void; mode: Mode; setMode: (value: Mode) => void
  limit: number | null; setLimit: (value: number | null) => void; count: number; start: () => void; disabled: boolean
}) {
  return <section aria-labelledby="setup-heading">
    <h2 id="setup-heading">Set up a round</h2>
    <div className="settings">
      <label>Global top N <input type="number" min="1" step="1" value={props.top} onChange={event => props.setTop(Math.max(1, Math.floor(Number(event.target.value) || 1)))} /></label>
      <label>Clue mode <select value={props.mode} onChange={event => props.setMode(event.target.value as Mode)}>
        {clueTypes.map(type => <option key={type} value={type}>{type}</option>)}<option value="combined">combined</option>
      </select></label>
      <label>Guesses <select value={props.limit === null ? 'unlimited' : 'limited'} onChange={event => props.setLimit(event.target.value === 'unlimited' ? null : 5)}>
        <option value="limited">Limited</option><option value="unlimited">Unlimited</option>
      </select></label>
      {props.limit !== null && <label>Guess limit <input type="number" min="1" step="1" value={props.limit} onChange={event => props.setLimit(Math.max(1, Math.floor(Number(event.target.value) || 1)))} /></label>}
    </div>
    <p role="status">{props.count} eligible {props.count === 1 ? 'title' : 'titles'} in the first {props.top} snapshot entries.</p>
    {props.count === 0 && <p>No eligible clues for this pool and mode. Increase top N, choose another mode, or install a suitable pack. Combined requires all four clues.</p>}
    <button type="button" disabled={props.disabled || props.count === 0} onClick={props.start}>Start round</button>
  </section>
}
