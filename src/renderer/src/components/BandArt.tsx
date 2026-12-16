import { Scene } from './Icon'
import { Motion } from './Motion'

export type BandScene = 'conflict' | 'busy' | 'success' | 'approach' | 'resolve' | 'fetch' | 'fetched' | 'push' | 'pull'

/**
 * The picture slot of a band. Every band asks for its art here and nowhere else — the brand
 * (별자리 since 2026-12-13; the cat before it) is swapped in this one file.
 * M4c: 충돌 예상 = two stars pulled together · 충돌 = they crash, sparks (was the still meteor scene) ·
 * 다 풀림 = a constellation line drawn between them · fetch / pull running = meteors falling.
 */
export function BandArt({ scene, play }: { scene: BandScene; play?: string | number }) {
  const art =
    scene === 'conflict' ? <Motion key={play} kind="clash" />
    : scene === 'approach' ? <Motion key={play} kind="approach" />
    : scene === 'resolve' ? <Motion key={play} kind="resolve" />
    : scene === 'fetch' ? <Motion kind="fetch" loop />
    : scene === 'fetched' ? <Motion key={play} kind="fetch" />
    : scene === 'push' || scene === 'pull' ? <Motion key={play} kind={scene} />
    : <Scene scene={scene} size="sm" />
  return (
    <span className="band-art" data-scene={scene}>
      {art}
    </span>
  )
}
