import { useState } from 'react'

export function Tutorial() {
  const [open, setOpen] = useState(true)
  return <section aria-labelledby="tutorial-heading">
    <h2 id="tutorial-heading">Flight guide</h2>
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Skip guide' : 'Open guide'}</button>
    {open && <div>
      <div className="tutorial-art" aria-hidden="true"><span>✦</span><span>◯</span><span>✧</span></div>
      <p>Choose a pack and settings, then identify the title from its clue. Search by title or alias and select a suggestion.</p>
      <p>Start with 100 points. Each unique wrong guess costs 10; each extra clue that loads costs 20. A win multiplies the remaining score by 1.5 with no extra clues, 1.25 with one, or 1 with two or more. A loss scores zero.</p>
      <p>The optional timer starts when the first clue is ready. Audio needs an explicit press to play. Settings apply to the next round.</p>
    </div>}
  </section>
}
