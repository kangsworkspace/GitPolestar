import type { TailApi } from '../shared/types'

declare global {
  interface Window {
    tail: TailApi
  }
}
export {}
