import { useEffect, useState } from 'react'

let cache = ''

/** The app's version; '' until the main process has said it. */
export function useVersion(): string {
  const [v, setV] = useState(cache)
  useEffect(() => {
    if (cache) return
    void window.tail.appVersion().then((x) => {
      cache = x
      setV(x)
    })
  }, [])
  return v
}
