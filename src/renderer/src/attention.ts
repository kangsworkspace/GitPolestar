// 메뉴 막대 점 (M5): tell the main process when something stopped and waits for the user —
// conflicts in any open repository, or a failure band on screen (not 「중단」).
import { useEffect } from 'react'
import { useStore } from './store'
import { useConflict } from './conflict'
import { attentionOf } from '@shared/attention'

export function useAttention(): void {
  const tabs = useStore((s) => s.tabs)
  const repos = useConflict((s) => s.repos)
  const a = attentionOf(tabs, (root) => !!repos[root]?.c)
  useEffect(() => {
    window.tail.setAttention(a)
  }, [a])
}
