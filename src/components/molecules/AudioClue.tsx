import { useEffect, useRef } from 'react'

export function AudioClue({ element, onError }: { element: HTMLAudioElement; onError: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = container.current
    node?.appendChild(element)
    return () => { element.pause(); element.remove() }
  }, [element])
  useEffect(() => {
    element.addEventListener('error', onError)
    return () => { element.removeEventListener('error', onError) }
  }, [element, onError])
  return <div><p>Audio clue (press play)</p><div ref={container} /></div>
}
