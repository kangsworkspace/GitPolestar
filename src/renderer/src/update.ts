import { create } from 'zustand'
import type { UpdateState } from '@shared/update'

/** 자동 업데이트, as the main process tells it. Until then: off, nothing shown. */
export const useUpdate = create<{ state: UpdateState }>(() => ({ state: { phase: 'off' } }))

window.tail.onUpdate((state) => useUpdate.setState({ state }))
void window.tail.update().then((state) => useUpdate.setState({ state }))
