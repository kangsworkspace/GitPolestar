import { StrictMode } from 'react'
import { useShortcuts } from './components/Shortcuts'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { useStore } from './store'
import { useConflict } from './conflict'
import { useRebase } from './rebase'
import { usePr } from './pr'
import { usePredict } from './predict'
import './styles.css'
import { APP_NAME } from '@shared/brand'
import { setHome } from '@shared/home'
import { pickLang, setLang } from '@shared/i18n'
import { useDrop } from './drop'
import { useFind } from './components/Find'
import { useAccount } from './account'

document.title = APP_NAME

// The main process picks the language and puts it in the address (main/index.ts); a change comes as a 'lang' action.
const lang = pickLang(new URLSearchParams(location.search).get('lang') ?? undefined, navigator.languages)
setLang(lang)
document.documentElement.lang = lang
useStore.setState({ lang })
setHome(new URLSearchParams(location.search).get('home') ?? '')

// Visual check only (src/main/smoke.ts loads the page with ?smoke=1): let it drive the store.
if (new URLSearchParams(location.search).has('smoke')) Object.assign(window, { __tailStore: useStore, __tailConflict: useConflict, __tailRebase: useRebase, __tailPr: usePr, __tailPredict: usePredict, __tailDrop: useDrop, __tailFind: useFind, __tailAccount: useAccount, __tailKeys: useShortcuts })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
