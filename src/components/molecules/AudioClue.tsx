export function AudioClue({ url }: { url: string }) {
  return <div><p>Audio clue (play when ready)</p><audio controls preload="none" src={url} aria-label="Audio clue" /></div>
}
